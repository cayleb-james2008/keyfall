import { Assets, BlurFilter, ColorMatrixFilter, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { SongVisualSpec } from '../types/beatmap';
import { clamp, hexToNumber, KF_GROUND, KF_INK, KF_VERMILION } from './colorUtils';
import { makeCanvas } from './proceduralPainters';
import { SongVisualsLayer } from './songVisuals';

const EQ_BANDS = 32;

function buildVignetteTexture(): Texture {
  const [c, ctx] = makeCanvas(256, 256);
  const rad = ctx.createRadialGradient(128, 128, 28, 128, 128, 140);
  rad.addColorStop(0, 'rgba(5,5,7,0.06)');
  rad.addColorStop(0.5, 'rgba(5,5,7,0.44)');
  rad.addColorStop(0.84, 'rgba(5,5,7,0.88)');
  rad.addColorStop(1, 'rgba(5,5,7,1)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

function loadBlurredCoverTexture(url: string): Promise<Texture | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = 448;
        const h = 252;
        const bleed = 28;
        const [c, ctx] = makeCanvas(w, h);
        const sc = Math.max((w + bleed * 2) / Math.max(1, img.naturalWidth), (h + bleed * 2) / Math.max(1, img.naturalHeight));
        const dw = img.naturalWidth * sc;
        const dh = img.naturalHeight * sc;
        ctx.fillStyle = '#050507';
        ctx.fillRect(0, 0, w, h);
        ctx.filter = 'blur(16px) saturate(0.76) brightness(0.82)';
        ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        ctx.filter = 'none';
        resolve(Texture.from(c));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export class StageBackdrop {
  public readonly container = new Container();
  private readonly groundGfx = new Graphics();
  private readonly dimOverlay = new Graphics();
  private readonly vignetteSprite: Sprite;
  private readonly vignetteTex: Texture;
  private readonly eqGfx = new Graphics();
  private readonly visualsLayer = new SongVisualsLayer();
  private readonly fallbackDesat = new ColorMatrixFilter();
  private readonly fallbackBlur = new BlurFilter({ strength: 10, quality: 2 });

  private sprite: Sprite | null = null;
  private coverTex: Texture | null = null;
  private ownedCoverTex: Texture | null = null;
  private coverPreblurred = false;
  private currentUrl: string | undefined;
  private disposed = false;
  private width = 1280;
  private height = 720;
  private stageBgHex = '#050507';
  private dim = 0.78;
  private reduceMotion = false;
  private showEqualizer = true;
  private accentColor = KF_VERMILION;

  // Highway bounds used to flank stereo audio-reactive hairline filaments.
  private pfX = 424;
  private pfY = 0;
  private pfW = 432;
  private pfH = 720;
  private leftGap = 16;
  private rightGap = 16;
  private maxFilamentPx = 40;

  // Pre-allocated audio smoothing buffers (zero GC per frame).
  private smoothBass = 0;
  private smoothMid = 0;
  private readonly eqLevels = new Float32Array(EQ_BANDS);
  private readonly eqEnvelope = new Float32Array(EQ_BANDS);

  constructor(stageBgHex: string, dim: number, coverUrl?: string, reduceMotion = false) {
    this.stageBgHex = stageBgHex;
    this.dim = dim;
    this.reduceMotion = reduceMotion;
    this.fallbackDesat.saturate(-0.68, false);
    this.fallbackDesat.brightness(0.78, true);

    for (let i = 0; i < EQ_BANDS; i++) {
      const u = (i / (EQ_BANDS - 1)) * 2 - 1;
      // Smooth acoustic bell curve strongest around lower-mid highway center.
      this.eqEnvelope[i] = Math.exp(-u * u * 2.1);
    }

    this.vignetteTex = buildVignetteTexture();
    this.vignetteSprite = new Sprite(this.vignetteTex);
    this.vignetteSprite.alpha = 0.94;

    this.container.addChild(this.groundGfx, this.dimOverlay, this.visualsLayer.container, this.vignetteSprite, this.eqGfx);
    if (coverUrl) void this.setCoverUrl(coverUrl);
  }
  setVisuals(spec?: SongVisualSpec): void { this.visualsLayer.setSpec(spec); }
  setReduceMotion(value: boolean): void {
    this.reduceMotion = value; this.visualsLayer.setReduceMotion(value);
    if (value) { this.smoothBass = 0; this.smoothMid = 0; this.eqLevels.fill(0); this.eqGfx.clear(); }
  }

  setShowEqualizer(value: boolean): void {
    this.showEqualizer = value;
    if (!value) this.eqGfx.clear();
  }

  setAccent(hex: string): void {
    this.accentColor = hexToNumber(hex, KF_VERMILION);
  }

  setPlayfieldRect(x: number, y: number, w: number, h: number, leftGap = 16, rightGap = 16, maxFilamentPx = 40): void {
    this.pfX = x;
    this.pfY = y;
    this.pfW = w;
    this.pfH = h;
    this.leftGap = leftGap;
    this.rightGap = rightGap;
    this.maxFilamentPx = clamp(maxFilamentPx, 12, 48);
  }

  async setCoverUrl(url?: string): Promise<void> {
    if (url === this.currentUrl) return;
    this.currentUrl = url;
    this.releaseOwnedCover();
    this.coverTex = null;
    this.coverPreblurred = false;
    if (!url) {
      if (this.sprite) this.sprite.visible = false;
      return;
    }

    const blurred = await loadBlurredCoverTexture(url);
    if (this.disposed || url !== this.currentUrl) {
      blurred?.destroy(true);
      return;
    }
    if (blurred) {
      this.ownedCoverTex = blurred;
      this.coverTex = blurred;
      this.coverPreblurred = true;
      this.syncTexture(null);
      return;
    }

    try {
      const tex = await Assets.load<Texture>(url);
      if (this.disposed || !tex || url !== this.currentUrl) return;
      this.coverTex = tex;
      this.coverPreblurred = false;
      this.syncTexture(null);
    } catch {
      // Anechoic #050507 arena remains active when cover art fails to load.
    }
  }

  private releaseOwnedCover(): void {
    if (this.ownedCoverTex) {
      if (this.sprite && this.sprite.texture === this.ownedCoverTex) {
        this.sprite.visible = false;
      }
      this.ownedCoverTex.destroy(true);
      this.ownedCoverTex = null;
    }
  }

  syncTexture(skinBackdrop: Texture | null): void {
    const tex = skinBackdrop ?? this.coverTex;
    if (!tex) {
      if (this.sprite) this.sprite.visible = false;
      return;
    }
    const needsFallbackBlur = skinBackdrop === null && !this.coverPreblurred;
    if (!this.sprite) {
      this.sprite = new Sprite(tex);
      this.sprite.anchor.set(0.5);
      this.container.addChildAt(this.sprite, 1);
    } else if (this.sprite.texture !== tex) {
      this.sprite.texture = tex;
    }
    this.sprite.filters = needsFallbackBlur ? [this.fallbackDesat, this.fallbackBlur] : null;
    this.sprite.visible = true;
    this.sprite.alpha = 1;
    this.fitSprite();
  }

  private fitSprite(): void {
    if (!this.sprite) return;
    const sc = Math.max(
      this.width / Math.max(1, this.sprite.texture.width),
      this.height / Math.max(1, this.sprite.texture.height),
    ) * 1.04;
    this.sprite.scale.set(sc);
    this.sprite.position.set(this.width / 2, this.height / 2);
  }

  update(bassEnergy = 0, songTimeMs = 0, dtSeconds = 0.016, midEnergy?: number): void {
    const g = this.eqGfx;
    g.clear();
    if (this.reduceMotion || !this.showEqualizer) return;

    const dt = clamp(dtSeconds, 0.001, 0.05);
    const bass = clamp(bassEnergy, 0, 1);
    const transient = clamp(bass - this.smoothBass, 0, 1);
    const mid = midEnergy !== undefined ? clamp(midEnergy, 0, 1) : clamp(bass * 0.55 + transient * 1.6, 0, 1);

    this.smoothBass += (bass - this.smoothBass) * (bass > this.smoothBass ? 0.42 : 0.12);
    this.smoothMid += (mid - this.smoothMid) * (mid > this.smoothMid ? 0.38 : 0.14);
    this.visualsLayer.update(this.smoothBass, this.smoothMid, songTimeMs, dt);

    const leftBase = Math.floor(this.pfX) - this.leftGap;
    const rightBase = Math.ceil(this.pfX + this.pfW) + this.rightGap;
    const topY = Math.max(96, this.pfY + this.pfH * 0.16);
    const botY = Math.min(this.height - 96, this.pfY + this.pfH * 0.82);
    const span = botY - topY;
    if (span < 80) return;

    const maxLen = Math.min(this.maxFilamentPx, Math.max(12, Math.min(leftBase - 24, this.width - rightBase - 24)));
    if (maxLen < 12) return;

    const tSec = songTimeMs * 0.001;
    const step = span / (EQ_BANDS - 1);
    const decay = clamp(dt * 12, 0.08, 0.35);

    for (let i = 0; i < EQ_BANDS; i++) {
      const frac = i / (EQ_BANDS - 1);
      // Lower half tracks warm bass fundamental; upper half tracks harmonic mid shimmer.
      const bandMix = frac < 0.5 ? this.smoothBass : this.smoothMid;
      const harmonic = 0.5 + 0.5 * Math.sin(tSec * (2.6 + frac * 3.8) + i * 0.62);
      const ripple = 0.5 + 0.5 * Math.cos(tSec * 1.9 - i * 0.41);
      const idleFloor = 0.05 + 0.03 * harmonic;
      const target = clamp((idleFloor + bandMix * (0.5 + 0.5 * harmonic * ripple)) * this.eqEnvelope[i], 0.03, 1);
      this.eqLevels[i] += (target - this.eqLevels[i]) * (target > this.eqLevels[i] ? 0.44 : decay);

      const amp = this.eqLevels[i];
      const y = Math.round(topY + i * step) + 0.5;
      const len = 3 + amp * maxLen;
      const alpha = 0.07 + amp * 0.28;
      const isPeak = amp > 0.52 && (i % 3 === 0);
      const col = isPeak ? this.accentColor : KF_INK;

      if (leftBase > 28) {
        g.moveTo(leftBase, y).lineTo(leftBase - len, y).stroke({ width: 1, color: col, alpha });
      }
      if (rightBase < this.width - 28) {
        g.moveTo(rightBase, y).lineTo(rightBase + len, y).stroke({ width: 1, color: col, alpha });
      }
    }
  }

  resize(width: number, height: number, stageBgHex: string, dim: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.stageBgHex = stageBgHex;
    this.dim = clamp(dim, 0, 1);

    this.groundGfx.clear();
    this.groundGfx.rect(0, 0, this.width, this.height).fill({ color: KF_GROUND, alpha: 1 });
    this.visualsLayer.resize(this.width, this.height);

    this.dimOverlay.clear();
    const tint = hexToNumber(this.stageBgHex, KF_GROUND);
    this.dimOverlay.rect(0, 0, this.width, this.height).fill({ color: tint, alpha: clamp(0.22 + this.dim * 0.72, 0.22, 0.98) });

    this.vignetteSprite.position.set(0, 0);
    this.vignetteSprite.width = this.width;
    this.vignetteSprite.height = this.height;

    if (this.sprite) {
      this.sprite.alpha = 1;
      this.fitSprite();
    }
  }

  destroy(): void {
    this.disposed = true;
    this.releaseOwnedCover();
    this.visualsLayer.destroy(); this.vignetteTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
