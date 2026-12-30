import type { HitsoundPackId, NoteShape, SkinColors, SkinConfig } from '../types/skin';

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface OKLCH {
  l: number;
  c: number;
  h: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number): number {
  const c = clamp01(v);
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(clamp01(s) * 255);
}

function rgbToHex({ r, g, b }: RGB): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

export function relativeLuminance({ r, g, b }: RGB): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function rgbToOklch(rgb: RGB): OKLCH {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const C = Math.hypot(a, bb);
  const H = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
  return { l: L, c: C, h: H };
}

export function oklchToRgb({ l, c, h }: OKLCH): RGB {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const bb = c * Math.sin(rad);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * bb;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * bb;
  const s_ = l - 0.0894841775 * a - 1.291485548 * bb;
  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;
  return {
    r: linearToSrgb(+4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    g: linearToSrgb(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    b: linearToSrgb(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  };
}

export function oklchToHex(color: OKLCH): string {
  return rgbToHex(oklchToRgb(color));
}

function ensureReadableOnDark(color: OKLCH, bg: RGB, minRatio = 4.8, minL = 0.72): OKLCH {
  let out = { l: Math.max(minL, Math.min(0.96, color.l)), c: Math.min(0.24, color.c), h: color.h };
  for (let i = 0; i < 12; i++) {
    if (contrastRatio(oklchToRgb(out), bg) >= minRatio) break;
    out = { ...out, l: Math.min(0.97, out.l + 0.04), c: Math.max(0.02, out.c * 0.92) };
  }
  return out;
}

function kMeansColors(pixels: RGB[], k = 6): RGB[] {
  if (pixels.length === 0) return [{ r: 56, g: 189, b: 248 }, { r: 248, g: 250, b: 252 }];
  const step = Math.max(1, Math.floor(pixels.length / k));
  const centroids: RGB[] = [];
  for (let i = 0; i < k; i++) centroids.push({ ...pixels[(i * step) % pixels.length] });
  const counts = new Array<number>(k).fill(0);
  const sums = centroids.map(() => ({ r: 0, g: 0, b: 0 }));
  for (let iter = 0; iter < 8; iter++) {
    counts.fill(0);
    sums.forEach((s) => { s.r = 0; s.g = 0; s.b = 0; });
    for (const p of pixels) {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < k; i++) {
        const c = centroids[i];
        const d = (p.r - c.r) ** 2 + (p.g - c.g) ** 2 + (p.b - c.b) ** 2;
        if (d < bestDist) { bestDist = d; best = i; }
      }
      counts[best]++;
      sums[best].r += p.r;
      sums[best].g += p.g;
      sums[best].b += p.b;
    }
    for (let i = 0; i < k; i++) {
      if (counts[i] > 0) {
        centroids[i] = { r: sums[i].r / counts[i], g: sums[i].g / counts[i], b: sums[i].b / counts[i] };
      }
    }
  }
  return centroids
    .map((rgb, i) => ({ rgb, count: counts[i] }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((x) => x.rgb);
}

function loadImage(src: string | File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const isFile = typeof src !== 'string';
    const url = isFile ? URL.createObjectURL(src) : src;
    img.onload = () => {
      if (isFile) URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      if (isFile) URL.revokeObjectURL(url);
      reject(new Error('Failed to decode reference image'));
    };
    img.src = url;
  });
}

function buildBlurredBackdrop(img: HTMLImageElement, tintHex: string): string {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.filter = 'blur(12px) saturate(1.15)';
  ctx.drawImage(img, -16, -16, c.width + 32, c.height + 32);
  ctx.filter = 'none';
  ctx.fillStyle = `${tintHex}C8`;
  ctx.fillRect(0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

export function extractColorsFromPixels(pixels: RGB[]): SkinColors {
  const clusters = kMeansColors(pixels, 7);
  const ranked = clusters
    .map((rgb) => ({ rgb, lch: rgbToOklch(rgb) }))
    .sort((a, b) => b.lch.c * (1 - Math.abs(b.lch.l - 0.6)) - a.lch.c * (1 - Math.abs(a.lch.l - 0.6)));

  const primaryRaw = ranked[0]?.lch ?? { l: 0.75, c: 0.16, h: 220 };
  const secondaryRaw =
    ranked.find((x) => {
      const dh = Math.abs(x.lch.h - primaryRaw.h);
      return Math.min(dh, 360 - dh) > 35 && x.lch.c > 0.04;
    })?.lch ?? { l: 0.88, c: Math.min(0.08, primaryRaw.c * 0.4), h: (primaryRaw.h + 165) % 360 };

  const stageBgLch: OKLCH = { l: 0.13, c: Math.min(0.035, primaryRaw.c * 0.25), h: primaryRaw.h };
  const stageBgRgb = oklchToRgb(stageBgLch);
  const stageBg = rgbToHex(stageBgRgb);

  const outerLch = ensureReadableOnDark({ ...primaryRaw, c: Math.max(0.11, primaryRaw.c) }, stageBgRgb, 5.2, 0.74);
  const innerLch = ensureReadableOnDark(
    { l: Math.max(0.86, secondaryRaw.l), c: Math.min(0.09, secondaryRaw.c), h: secondaryRaw.h },
    stageBgRgb,
    8.0,
    0.86,
  );
  const accentLch = ensureReadableOnDark(
    { l: 0.78, c: Math.max(0.14, primaryRaw.c), h: (primaryRaw.h + 32) % 360 },
    stageBgRgb,
    5.5,
    0.76,
  );

  const outerHex = oklchToHex(outerLch);
  const innerHex = oklchToHex(innerLch);
  const accentHex = oklchToHex(accentLch);
  const outerDeep = oklchToHex({ l: Math.max(0.45, outerLch.l - 0.18), c: outerLch.c, h: outerLch.h });
  const innerDeep = oklchToHex({ l: Math.max(0.62, innerLch.l - 0.16), c: Math.max(0.04, innerLch.c), h: innerLch.h });

  return {
    lanes: [outerHex, innerHex, innerHex, outerHex],
    laneAccents: [outerDeep, innerDeep, innerDeep, outerDeep],
    receptorRim: oklchToHex({ l: 0.62, c: outerLch.c * 0.35, h: outerLch.h }),
    receptorActive: oklchToHex({ l: 0.9, c: outerLch.c * 0.65, h: outerLch.h }),
    stageBg,
    stageBorder: oklchToHex({ l: 0.28, c: outerLch.c * 0.35, h: outerLch.h }),
    comboText: oklchToHex({ l: 0.95, c: 0.02, h: primaryRaw.h }),
    accent: accentHex,
    cursor: oklchToHex({ l: 0.96, c: 0.03, h: primaryRaw.h }),
    cursorTrail: outerHex,
    approachRing: accentHex,
    sliderBorder: oklchToHex({ l: 0.91, c: 0.03, h: primaryRaw.h }),
    sliderTrack: oklchToHex({ l: 0.19, c: Math.min(0.04, outerLch.c * 0.3), h: primaryRaw.h }),
    comboPalette: [
      outerHex,
      accentHex,
      oklchToHex(ensureReadableOnDark({ l: 0.78, c: 0.14, h: (primaryRaw.h + 120) % 360 }, stageBgRgb, 5.2, 0.75)),
      innerHex,
    ],
  };
}

export async function extractPaletteFromImages(
  inputs: ReadonlyArray<File | string>,
): Promise<{ colors: SkinColors; stageBackdrop: string; referenceImageUrl: string }> {
  if (inputs.length === 0) throw new Error('At least one reference image is required.');
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 72;
  sampleCanvas.height = 72;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const pixels: RGB[] = [];
  let firstImg: HTMLImageElement | null = null;
  for (const input of inputs.slice(0, 4)) {
    const img = await loadImage(input);
    if (!firstImg) firstImg = img;
    ctx.clearRect(0, 0, 72, 72);
    ctx.drawImage(img, 0, 0, 72, 72);
    const data = ctx.getImageData(0, 0, 72, 72).data;
    for (let i = 0; i < data.length; i += 8) {
      if (data[i + 3] < 180) continue;
      pixels.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
    }
  }
  const colors = extractColorsFromPixels(pixels);
  const stageBackdrop = firstImg ? buildBlurredBackdrop(firstImg, colors.stageBg) : '';
  const refCanvas = document.createElement('canvas');
  refCanvas.width = 160;
  refCanvas.height = 100;
  const rctx = refCanvas.getContext('2d');
  if (rctx && firstImg) rctx.drawImage(firstImg, 0, 0, 160, 100);
  const referenceImageUrl = rctx && firstImg ? refCanvas.toDataURL('image/jpeg', 0.82) : '';
  return { colors, stageBackdrop, referenceImageUrl };
}

export async function buildCustomSkinFromReference(opts: {
  inputs: ReadonlyArray<File | string>;
  name: string;
  shape: NoteShape;
  hitsoundPack: HitsoundPackId;
  glowIntensity?: number;
}): Promise<SkinConfig> {
  const { colors, stageBackdrop, referenceImageUrl } = await extractPaletteFromImages(opts.inputs);
  const slug = opts.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
  return {
    id: `custom-${slug}-${Date.now().toString(36)}`,
    name: opts.name.trim() || 'Reference Skin',
    description: 'Generated locally from reference image palette using perceptual OKLCH contrast locking.',
    author: 'Reference Forge',
    builtIn: false,
    shape: opts.shape,
    hitsoundPack: opts.hitsoundPack,
    colors,
    assets: stageBackdrop ? { stageBackdrop } : {},
    glowIntensity: opts.glowIntensity ?? 0.72,
    noteHeightRatio: opts.shape === 'bar' ? 0.58 : 1.0,
    laneWidthPx: 108,
    referenceImageUrl,
    createdAt: Date.now(),
  };
}
