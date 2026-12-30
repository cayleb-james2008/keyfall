import type { NoteShape } from '../types/skin';

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas for skin textures');
  return [c, ctx];
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function paintNoteShape(
  shape: NoteShape,
  main: string,
  accent: string,
  lane: number,
  dpr: number,
): HTMLCanvasElement {
  const scale = Math.min(2, Math.max(1, dpr));
  if (shape === 'bar') {
    const [c, ctx] = makeCanvas(Math.round(160 * scale), Math.round(52 * scale));
    ctx.scale(scale, scale);
    const pad = 6;
    const grad = ctx.createLinearGradient(0, pad, 0, 52 - pad);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.28, main);
    grad.addColorStop(1, accent);
    roundRectPath(ctx, pad, pad, 160 - pad * 2, 52 - pad * 2, 12);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 3;
    ctx.stroke();
    roundRectPath(ctx, pad + 10, pad + 6, 160 - pad * 2 - 20, 11, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();
    return c;
  }

  const s = 128;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);
  const cx = s / 2;
  const r = s * 0.42;

  if (shape === 'orb') {
    const rad = ctx.createRadialGradient(cx - r * 0.28, cx - r * 0.28, r * 0.08, cx, cx, r);
    rad.addColorStop(0, '#FFFFFF');
    rad.addColorStop(0.45, main);
    rad.addColorStop(0.88, accent);
    rad.addColorStop(1, '#090C12');
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = rad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.26, cx - r * 0.3, r * 0.28, r * 0.14, -0.55, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fill();
    return c;
  }

  if (shape === 'arrow') {
    const angles = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
    ctx.save();
    ctx.translate(cx, cx);
    ctx.rotate(angles[lane] ?? 0);
    const g = ctx.createLinearGradient(-s * 0.38, 0, s * 0.4, 0);
    g.addColorStop(0, accent);
    g.addColorStop(0.65, main);
    g.addColorStop(1, '#FFFFFF');
    ctx.beginPath();
    ctx.moveTo(s * 0.42, 0);
    ctx.lineTo(-s * 0.04, -s * 0.4);
    ctx.lineTo(-s * 0.16, -s * 0.26);
    ctx.lineTo(s * 0.02, -s * 0.11);
    ctx.lineTo(-s * 0.4, -s * 0.11);
    ctx.lineTo(-s * 0.4, s * 0.11);
    ctx.lineTo(s * 0.02, s * 0.11);
    ctx.lineTo(-s * 0.16, s * 0.26);
    ctx.lineTo(-s * 0.04, s * 0.4);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
    return c;
  }

  // diamond
  const g = ctx.createLinearGradient(cx - r, cx - r, cx + r, cx + r);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.45, main);
  g.addColorStop(1, accent);
  ctx.beginPath();
  ctx.moveTo(cx, cx - r);
  ctx.lineTo(cx + r, cx);
  ctx.lineTo(cx, cx + r);
  ctx.lineTo(cx - r, cx);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 5;
  ctx.stroke();
  return c;
}
