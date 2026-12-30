import { Texture } from 'pixi.js';
import type { KeyStyle, LnStyle } from '../types/skin';
import { paintKeyStyleReceptor } from './keyStylePainters';
import { bevelRectPath, makeCanvas } from './proceduralPainters';

function paintLnBody(ctx: CanvasRenderingContext2D, lnStyle: LnStyle, main: string, accent: string, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, w, 0);
  if (lnStyle === 'rail') {
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.24, `${accent}55`); g.addColorStop(0.5, 'rgba(10,12,18,0.48)');
    g.addColorStop(0.76, `${accent}55`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = main; ctx.fillRect(w * 0.22, 0, 5, h); ctx.fillRect(w * 0.78 - 5, 0, 5, h);
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(w * 0.22 + 1.5, 0, 1.5, h); ctx.fillRect(w * 0.78 - 3, 0, 1.5, h);
    return;
  }
  if (lnStyle === 'braid') {
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.2, `${accent}90`); g.addColorStop(0.5, `${main}AA`);
    g.addColorStop(0.8, `${accent}90`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (const [sign, col, lw] of [[1, 'rgba(255,255,255,0.78)', 3], [-1, main, 2.6]] as const) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
      for (let y = 0; y <= h; y += 4) {
        const x = w * 0.5 + sign * Math.sin((y / h) * Math.PI * 2) * (w * 0.2);
        if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return;
  }
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.14, `${accent}AA`); g.addColorStop(0.22, main);
  g.addColorStop(0.47, '#FFFFFF'); g.addColorStop(0.53, '#FFFFFF'); g.addColorStop(0.78, main);
  g.addColorStop(0.86, `${accent}AA`); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(244,242,237,0.58)'; ctx.fillRect(14, 0, 1.5, h); ctx.fillRect(w - 15.5, 0, 1.5, h);
}

export function buildLnBodyTexture(main: string, accent: string, scale: number, lnStyle: LnStyle = 'beam'): Texture {
  const w = 96;
  const h = 64;
  const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
  ctx.scale(scale, scale);
  paintLnBody(ctx, lnStyle, main, accent, w, h);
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

export function buildReceptorTexture(
  styleOrIsBar: KeyStyle | boolean,
  stroke: string,
  active: boolean,
  scale: number,
): Texture {
  if (typeof styleOrIsBar === 'string') {
    const s = 128;
    const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
    ctx.scale(scale, scale);
    paintKeyStyleReceptor(ctx, styleOrIsBar, stroke, active, s);
    return Texture.from(c);
  }

  // Backwards-compatible fallback when callers pass boolean.
  const s = 128;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);
  paintKeyStyleReceptor(ctx, styleOrIsBar ? 'faceted-gem' : 'glass-orb', stroke, active, s);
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
