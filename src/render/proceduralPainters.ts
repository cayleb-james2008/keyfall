import type { KeyStyle, NoteShape } from '../types/skin';
import { defaultKeyStyleForShape, paintKeyStyleNote } from './keyStylePainters';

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
  _lane: number,
  dpr: number,
  keyStyle?: KeyStyle,
): HTMLCanvasElement {
  const scale = Math.min(2, Math.max(1, dpr));
  const resolvedStyle = keyStyle ?? defaultKeyStyleForShape(shape);
  const s = 128;
  const [c, ctx] = makeCanvas(Math.round(s * scale), Math.round(s * scale));
  ctx.scale(scale, scale);
  paintKeyStyleNote(ctx, resolvedStyle, main, accent, s);
  return c;
}
