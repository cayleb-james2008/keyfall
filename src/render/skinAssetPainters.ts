import { Texture } from 'pixi.js';
import { bevelRectPath, makeCanvas } from './proceduralPainters';

export function buildLnBodyTexture(main: string, accent: string, scale: number): Texture {
  const w = 96;
  const h = 64;
  const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
  ctx.scale(scale, scale);

  // Glowing core-beam LN tail with luminous center filament and soft outer edge.
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.14, `${accent}AA`);
  g.addColorStop(0.22, main);
  g.addColorStop(0.38, `${main}CC`);
  g.addColorStop(0.47, '#FFFFFF');
  g.addColorStop(0.53, '#FFFFFF');
  g.addColorStop(0.62, `${main}CC`);
  g.addColorStop(0.78, main);
  g.addColorStop(0.86, `${accent}AA`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(244,242,237,0.58)';
  ctx.fillRect(14, 0, 1.5, h);
  ctx.fillRect(w - 15.5, 0, 1.5, h);
  return Texture.from(c);
}

export function buildLnCapTexture(main: string, accent: string, scale: number): Texture {
  const w = 136;
  const h = 32;
  const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
  ctx.scale(scale, scale);

  const g = ctx.createLinearGradient(0, 3, 0, h - 3);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.35, main);
  g.addColorStop(1, accent);

  bevelRectPath(ctx, 10, 4, w - 20, h - 8, 3.5);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(244,242,237,0.92)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(18, 6.5, w - 36, 2);
  return Texture.from(c);
}

export function buildReceptorTexture(isBar: boolean, stroke: string, active: boolean, scale: number): Texture {
  if (isBar) {
    const w = 160;
    const h = 44;
    const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
    ctx.scale(scale, scale);

    const pad = 4;
    const bw = w - pad * 2;
    const bh = h - pad * 2;
    const bevel = 4;

    // Symmetric metallic receptor housing identical across all 4 lanes.
    bevelRectPath(ctx, pad, pad, bw, bh, bevel);
    const bed = ctx.createLinearGradient(0, pad, 0, pad + bh);
    if (active) {
      bed.addColorStop(0, `${stroke}78`);
      bed.addColorStop(0.5, `${stroke}42`);
      bed.addColorStop(1, `${stroke}68`);
    } else {
      bed.addColorStop(0, 'rgba(20,20,26,0.92)');
      bed.addColorStop(0.5, 'rgba(7,7,10,0.94)');
      bed.addColorStop(1, 'rgba(14,14,20,0.92)');
    }
    ctx.fillStyle = bed;
    ctx.fill();

    // Machined metallic top inner sheen.
    ctx.fillStyle = active ? 'rgba(255,255,255,0.84)' : 'rgba(244,242,237,0.18)';
    ctx.fillRect(pad + bevel + 2, pad + 2, bw - (bevel + 2) * 2, active ? 2.5 : 1.5);

    // Subtle centered horizontal strike line.
    const cy = h / 2;
    ctx.fillStyle = active ? '#FFFFFF' : 'rgba(244,242,237,0.28)';
    ctx.fillRect(pad + 6, cy - (active ? 1.5 : 0.75), bw - 12, active ? 3 : 1.5);

    // Symmetric beveled metallic rim.
    bevelRectPath(ctx, pad + 1, pad + 1, bw - 2, bh - 2, bevel);
    ctx.strokeStyle = active ? '#FFFFFF' : stroke;
    ctx.lineWidth = active ? 2.8 : 2;
    ctx.stroke();
    return Texture.from(c);
  }

  const s = 128;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);
  const cx = s / 2;
  const r = 48;

  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.fillStyle = active ? `${stroke}52` : 'rgba(7,7,10,0.8)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cx, r - 6, 0, Math.PI * 2);
  ctx.strokeStyle = active ? 'rgba(255,255,255,0.45)' : 'rgba(244,242,237,0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.strokeStyle = active ? '#FFFFFF' : stroke;
  ctx.lineWidth = active ? 4.8 : 3;
  ctx.stroke();
  return Texture.from(c);
}

export function buildKeyBeamTexture(scale: number): Texture {
  const w = 64;
  const h = 256;
  const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
  ctx.scale(scale, scale);

  const vGrad = ctx.createLinearGradient(0, h, 0, 0);
  vGrad.addColorStop(0, 'rgba(255,255,255,0.92)');
  vGrad.addColorStop(0.12, 'rgba(255,255,255,0.52)');
  vGrad.addColorStop(0.42, 'rgba(255,255,255,0.16)');
  vGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  const core = ctx.createLinearGradient(0, h, 0, h * 0.25);
  core.addColorStop(0, 'rgba(255,255,255,0.65)');
  core.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(w * 0.24, h * 0.25, w * 0.52, h * 0.75);
  return Texture.from(c);
}

export function buildCircleTexture(kind: 'core' | 'fill' | 'overlay' | 'approach', scale: number): Texture {
  const s = kind === 'approach' ? 224 : 192;
  const cx = s / 2;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);

  if (kind === 'core') {
    // Deep translucent smoked-glass interior (#0D0E14) so white combo numerals stay razor-sharp.
    const r = 84;
    const g = ctx.createRadialGradient(cx, cx, r * 0.08, cx, cx, r);
    g.addColorStop(0, 'rgba(13,14,20,0.88)');
    g.addColorStop(0.76, 'rgba(13,14,20,0.84)');
    g.addColorStop(0.96, 'rgba(10,11,16,0.78)');
    g.addColorStop(1, 'rgba(10,11,16,0)');
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  } else if (kind === 'fill') {
    // Subtle combo-tinted inner rim glow (~0.24-0.38 alpha near edge, near-transparent core).
    const r = 84;
    const g = ctx.createRadialGradient(cx, cx, r * 0.12, cx, cx, r);
    g.addColorStop(0, 'rgba(255,255,255,0.03)');
    g.addColorStop(0.52, 'rgba(255,255,255,0.1)');
    g.addColorStop(0.78, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.94, 'rgba(255,255,255,0.38)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  } else if (kind === 'overlay') {
    const r = 84;
    ctx.beginPath();
    ctx.arc(cx, cx, r + 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(5,5,7,0.82)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#F4F2ED';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r - 8, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    // Tapered glowing approach ring (soft halo + crisp bright edge).
    const r = 100;
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#F4F2ED';
    ctx.lineWidth = 3.2;
    ctx.stroke();
  }
  return Texture.from(c);
}

export function buildCursorTexture(color: string, glow: string, scale: number): Texture {
  const s = 96;
  const cx = s / 2;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);

  const g = ctx.createRadialGradient(cx, cx, 3, cx, cx, 40);
  g.addColorStop(0, `${color}E6`);
  g.addColorStop(0.28, `${glow}88`);
  g.addColorStop(0.62, `${glow}24`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.arc(cx, cx, 40, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cx, 16, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cx, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  return Texture.from(c);
}

export function buildReverseArrowTexture(scale: number): Texture {
  const s = 64;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);

  const drawChevron = (ox: number, lw: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(ox - 10, 17);
    ctx.lineTo(ox + 6, 32);
    ctx.lineTo(ox - 10, 47);
    ctx.stroke();
  };
  drawChevron(26, 7.5, 'rgba(5,5,7,0.78)');
  drawChevron(40, 7.5, 'rgba(5,5,7,0.78)');
  drawChevron(26, 3.8, '#F4F2ED');
  drawChevron(40, 3.8, '#F4F2ED');
  return Texture.from(c);
}
