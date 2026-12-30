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

export function bevelRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bevel: number,
): void {
  const b = Math.min(bevel, w * 0.25, h * 0.45);
  ctx.beginPath();
  ctx.moveTo(x + b, y);
  ctx.lineTo(x + w - b, y);
  ctx.lineTo(x + w, y + b);
  ctx.lineTo(x + w, y + h - b);
  ctx.lineTo(x + w - b, y + h);
  ctx.lineTo(x + b, y + h);
  ctx.lineTo(x, y + h - b);
  ctx.lineTo(x, y + b);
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
    const w = 160;
    const h = 44;
    const [c, ctx] = makeCanvas(Math.round(w * scale), Math.round(h * scale));
    ctx.scale(scale, scale);

    const pad = 4;
    const bw = w - pad * 2;
    const bh = h - pad * 2;
    const bevel = 3.5;

    // Dark outer contrast hairline so stacked chords stay distinct.
    bevelRectPath(ctx, pad - 1, pad - 1, bw + 2, bh + 2, bevel + 1);
    ctx.fillStyle = 'rgba(0,0,0,0.82)';
    ctx.fill();

    // Precision machined metallic vertical gradient.
    const grad = ctx.createLinearGradient(0, pad, 0, pad + bh);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.14, main);
    grad.addColorStop(0.68, main);
    grad.addColorStop(1, accent);

    bevelRectPath(ctx, pad, pad, bw, bh, bevel);
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp specular top highlight strip.
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(pad + bevel + 2, pad + 2, bw - (bevel + 2) * 2, 3);

    // Subtle internal horizontal depth channel + specular micro-edge.
    const midY = Math.round(pad + bh * 0.56);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(pad + 6, midY, bw - 12, 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.26)';
    ctx.fillRect(pad + 6, midY + 1.5, bw - 12, 1);

    // Precision centered alignment notch for high-speed tracking.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(w / 2 - 8, pad + 6, 16, 2);

    // Razor-sharp bevel rim.
    bevelRectPath(ctx, pad + 0.75, pad + 0.75, bw - 1.5, bh - 1.5, bevel);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    return c;
  }

  const s = 128;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);
  const cx = s / 2;
  const r = s * 0.41;

  if (shape === 'orb') {
    const rad = ctx.createRadialGradient(cx - r * 0.24, cx - r * 0.24, r * 0.08, cx, cx, r);
    rad.addColorStop(0, '#FFFFFF');
    rad.addColorStop(0.38, main);
    rad.addColorStop(0.84, accent);
    rad.addColorStop(1, '#040507');
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = rad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cx, r * 0.64, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cx, r - 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(244,244,242,0.94)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx - r * 0.26, cx - r * 0.28, r * 0.24, r * 0.11, -0.55, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fill();
    return c;
  }

  if (shape === 'arrow') {
    const angles = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
    ctx.save();
    ctx.translate(cx, cx);
    ctx.rotate(angles[lane] ?? 0);

    const g = ctx.createLinearGradient(-s * 0.38, 0, s * 0.42, 0);
    g.addColorStop(0, accent);
    g.addColorStop(0.58, main);
    g.addColorStop(1, '#FFFFFF');

    ctx.beginPath();
    ctx.moveTo(s * 0.42, 0);
    ctx.lineTo(-s * 0.02, -s * 0.38);
    ctx.lineTo(-s * 0.14, -s * 0.26);
    ctx.lineTo(s * 0.04, -s * 0.1);
    ctx.lineTo(-s * 0.4, -s * 0.1);
    ctx.lineTo(-s * 0.4, s * 0.1);
    ctx.lineTo(s * 0.04, s * 0.1);
    ctx.lineTo(-s * 0.14, s * 0.26);
    ctx.lineTo(-s * 0.02, s * 0.38);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();

    // Inner bright centerline spine.
    ctx.strokeStyle = 'rgba(255,255,255,0.62)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, 0);
    ctx.lineTo(s * 0.28, 0);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(244,244,242,0.96)';
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'miter';
    ctx.stroke();
    ctx.restore();
    return c;
  }

  // Faceted precision diamond
  const g = ctx.createLinearGradient(cx - r, cx - r, cx + r, cx + r);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.42, main);
  g.addColorStop(1, accent);
  ctx.beginPath();
  ctx.moveTo(cx, cx - r);
  ctx.lineTo(cx + r, cx);
  ctx.lineTo(cx, cx + r);
  ctx.lineTo(cx - r, cx);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(244,244,242,0.95)';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'miter';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cx - r * 0.56);
  ctx.lineTo(cx + r * 0.56, cx);
  ctx.lineTo(cx, cx + r * 0.56);
  ctx.lineTo(cx - r * 0.56, cx);
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  return c;
}
