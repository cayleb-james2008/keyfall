import { Texture } from 'pixi.js';
import { bevelRectPath, makeCanvas } from './proceduralPainters';

export function buildLnBodyTexture(main: string, accent: string, scale: number): Texture {
  const w = 96;
  const h = 64;
  const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
  ctx.scale(scale, scale);

  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.12, accent);
  g.addColorStop(0.18, main);
  g.addColorStop(0.38, `${accent}AA`);
  g.addColorStop(0.47, '#FFFFFF');
  g.addColorStop(0.53, '#FFFFFF');
  g.addColorStop(0.62, `${accent}AA`);
  g.addColorStop(0.82, main);
  g.addColorStop(0.88, accent);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Razor-sharp inner outer-edge rails for unmistakable LN lane alignment.
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.fillRect(11, 0, 2, h);
  ctx.fillRect(w - 13, 0, 2, h);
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

  bevelRectPath(ctx, 10, 4, w - 20, h - 8, 3);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(244,244,242,0.95)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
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
    const bevel = 3.5;

    // Symmetric machined housing identical across all 4 lanes (D, F, J, K).
    bevelRectPath(ctx, pad, pad, bw, bh, bevel);
    ctx.fillStyle = active ? `${stroke}52` : 'rgba(4,5,7,0.9)';
    ctx.fill();

    // Precision inner top specular lip.
    ctx.fillStyle = active ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.16)';
    ctx.fillRect(pad + bevel + 2, pad + 2, bw - (bevel + 2) * 2, active ? 2.5 : 1.5);

    // Exact center horizontal strike hairline + inward calibration ticks.
    const cy = h / 2;
    ctx.fillStyle = active ? '#FFFFFF' : 'rgba(244,244,242,0.34)';
    ctx.fillRect(pad + 5, cy - (active ? 1.5 : 0.75), bw - 10, active ? 3 : 1.5);
    ctx.fillStyle = active ? '#FFFFFF' : stroke;
    ctx.fillRect(pad + 5, cy - 5, 2, 10);
    ctx.fillRect(w - pad - 7, cy - 5, 2, 10);

    // Uniform symmetric outer bevel rim.
    bevelRectPath(ctx, pad + 1, pad + 1, bw - 2, bh - 2, bevel);
    ctx.strokeStyle = active ? '#FFFFFF' : stroke;
    ctx.lineWidth = active ? 2.8 : 2.2;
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
  ctx.fillStyle = active ? `${stroke}48` : 'rgba(4,5,7,0.78)';
  ctx.fill();

  ctx.strokeStyle = active ? '#FFFFFF' : 'rgba(244,244,242,0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 10), cx + Math.sin(a) * (r - 10));
    ctx.lineTo(cx + Math.cos(a) * (r - 2), cx + Math.sin(a) * (r - 2));
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.strokeStyle = active ? '#FFFFFF' : stroke;
  ctx.lineWidth = active ? 5 : 3.2;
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

export function buildCircleTexture(kind: 'fill' | 'overlay' | 'approach', scale: number): Texture {
  const s = kind === 'approach' ? 224 : 192;
  const cx = s / 2;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);

  if (kind === 'fill') {
    const r = 84;
    const g = ctx.createRadialGradient(cx, cx, r * 0.12, cx, cx, r);
    g.addColorStop(0, 'rgba(42,46,56,0.72)');
    g.addColorStop(0.54, 'rgba(92,98,112,0.76)');
    g.addColorStop(0.78, 'rgba(218,224,232,0.88)');
    g.addColorStop(0.95, 'rgba(255,255,255,0.96)');
    g.addColorStop(1, 'rgba(255,255,255,0.15)');
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  } else if (kind === 'overlay') {
    const r = 84;
    ctx.beginPath();
    ctx.arc(cx, cx, r + 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.82)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#F4F4F2';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r - 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 11), cx + Math.sin(a) * (r - 11));
      ctx.lineTo(cx + Math.cos(a) * (r - 3), cx + Math.sin(a) * (r - 3));
      ctx.stroke();
    }
  } else {
    const r = 100;
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 9;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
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
  g.addColorStop(0.62, `${glow}22`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.arc(cx, cx, 40, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cx, 16, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 12, cx + Math.sin(a) * 12);
    ctx.lineTo(cx + Math.cos(a) * 20, cx + Math.sin(a) * 20);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cx, 4.5, 0, Math.PI * 2);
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
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(ox - 10, 17);
    ctx.lineTo(ox + 6, 32);
    ctx.lineTo(ox - 10, 47);
    ctx.stroke();
  };
  drawChevron(26, 7.5, 'rgba(0,0,0,0.75)');
  drawChevron(40, 7.5, 'rgba(0,0,0,0.75)');
  drawChevron(26, 3.8, '#F4F4F2');
  drawChevron(40, 3.8, '#F4F4F2');
  return Texture.from(c);
}
