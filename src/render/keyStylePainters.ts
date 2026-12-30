import type { KeyStyle } from '../types/skin';

export function isDiamondKeyStyle(style: KeyStyle): boolean {
  return style === 'faceted-gem' || style === 'chevron-kite' || style === 'hollow-prism';
}

export function defaultKeyStyleForShape(shape: 'bar' | 'orb' | 'arrow' | 'diamond'): KeyStyle {
  return shape === 'orb' ? 'glass-orb' : 'faceted-gem';
}

function diamondPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

export function paintKeyStyleNote(
  ctx: CanvasRenderingContext2D,
  style: KeyStyle,
  main: string,
  accent: string,
  s: number,
): void {
  const cx = s / 2;
  const r = s * 0.41;

  if (style === 'faceted-gem') {
    diamondPath(ctx, cx, cx, r + 2, r + 2);
    ctx.fillStyle = 'rgba(5,5,7,0.88)';
    ctx.fill();
    const facets: [number, number, number, number, string][] = [
      [cx, cx - r, cx + r, cx, '#FFFFFF'],
      [cx + r, cx, cx, cx + r, main],
      [cx, cx + r, cx - r, cx, accent],
      [cx - r, cx, cx, cx - r, main],
    ];
    for (const [x1, y1, x2, y2, fill] of facets) {
      ctx.beginPath(); ctx.moveTo(cx, cx); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
    }
    const g = ctx.createLinearGradient(cx - r * 0.5, cx - r * 0.5, cx + r * 0.5, cx + r * 0.5);
    g.addColorStop(0, 'rgba(255,255,255,0.92)'); g.addColorStop(0.45, `${main}E8`); g.addColorStop(1, `${accent}F2`);
    diamondPath(ctx, cx, cx, r * 0.58, r * 0.58);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1.6; ctx.stroke();
    diamondPath(ctx, cx, cx, r, r);
    ctx.strokeStyle = 'rgba(244,242,237,0.96)'; ctx.lineWidth = 3.2; ctx.lineJoin = 'round'; ctx.stroke();
    return;
  }

  if (style === 'chevron-kite') {
    const drawKite = (sc: number) => {
      ctx.beginPath();
      ctx.moveTo(cx, cx - r * 0.88 * sc);
      ctx.lineTo(cx + r * 1.06 * sc, cx + r * 0.06 * sc);
      ctx.lineTo(cx, cx + r * 1.04 * sc);
      ctx.lineTo(cx - r * 1.06 * sc, cx + r * 0.06 * sc);
      ctx.closePath();
    };
    drawKite(1.04); ctx.fillStyle = 'rgba(5,5,7,0.9)'; ctx.fill();
    const g = ctx.createLinearGradient(cx, cx - r, cx, cx + r);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.32, main); g.addColorStop(1, accent);
    drawKite(0.98); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(244,242,237,0.96)'; ctx.lineWidth = 3.4; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.54, cx - r * 0.06); ctx.lineTo(cx, cx + r * 0.48); ctx.lineTo(cx + r * 0.54, cx - r * 0.06);
    ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    return;
  }

  if (style === 'hollow-prism') {
    diamondPath(ctx, cx, cx, r, r);
    ctx.fillStyle = 'rgba(5,5,7,0.52)'; ctx.fill();
    ctx.strokeStyle = `${accent}AA`; ctx.lineWidth = 10; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = main; ctx.lineWidth = 5.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 1.8; ctx.stroke();
    diamondPath(ctx, cx, cx, r * 0.28, r * 0.28);
    ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.strokeStyle = main; ctx.lineWidth = 2; ctx.stroke();
    return;
  }

  if (style === 'vinyl-disc') {
    ctx.beginPath(); ctx.arc(cx, cx, r + 1, 0, Math.PI * 2); ctx.fillStyle = 'rgba(5,5,7,0.94)'; ctx.fill();
    const g = ctx.createRadialGradient(cx, cx, r * 0.22, cx, cx, r);
    g.addColorStop(0, accent); g.addColorStop(0.45, '#17171D'); g.addColorStop(0.75, '#0C0C10'); g.addColorStop(1, '#26262F');
    ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(cx, cx, r * (0.56 + i * 0.12), 0, Math.PI * 2);
      ctx.strokeStyle = i === 1 ? 'rgba(255,255,255,0.28)' : `${main}55`; ctx.lineWidth = 1.4; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cx, r - 1.5, 0, Math.PI * 2); ctx.strokeStyle = main; ctx.lineWidth = 4.2; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cx, r * 0.36, 0, Math.PI * 2); ctx.fillStyle = main; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cx, r * 0.1, 0, Math.PI * 2); ctx.fillStyle = '#050507'; ctx.fill();
    return;
  }

  if (style === 'neon-ring') {
    ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(5,5,7,0.44)'; ctx.fill();
    ctx.strokeStyle = `${accent}B0`; ctx.lineWidth = 12; ctx.stroke();
    ctx.strokeStyle = main; ctx.lineWidth = 6.5; ctx.stroke();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cx, r * 0.22, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    return;
  }

  // Default circle style: glass-orb
  const rad = ctx.createRadialGradient(cx - r * 0.24, cx - r * 0.26, r * 0.08, cx, cx, r);
  rad.addColorStop(0, '#FFFFFF'); rad.addColorStop(0.36, main); rad.addColorStop(0.82, accent); rad.addColorStop(1, '#050507');
  ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2); ctx.fillStyle = rad; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cx, r * 0.66, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.42)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cx, r - 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(244,242,237,0.94)'; ctx.lineWidth = 3.8; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(cx - r * 0.25, cx - r * 0.27, r * 0.24, r * 0.11, -0.55, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.fill();
}

export function paintKeyStyleReceptor(
  ctx: CanvasRenderingContext2D,
  style: KeyStyle,
  stroke: string,
  active: boolean,
  s: number,
): void {
  const cx = s / 2;
  const r = 48;

  if (isDiamondKeyStyle(style)) {
    const ry = style === 'chevron-kite' ? r * 0.94 : r;
    const rx = style === 'chevron-kite' ? r * 1.04 : r;
    diamondPath(ctx, cx, cx, rx, ry);
    ctx.fillStyle = active ? `${stroke}52` : 'rgba(7,7,10,0.82)'; ctx.fill();
    diamondPath(ctx, cx, cx, rx - 8, ry - 8);
    ctx.strokeStyle = active ? 'rgba(255,255,255,0.58)' : 'rgba(244,242,237,0.18)'; ctx.lineWidth = 1.6; ctx.stroke();
    diamondPath(ctx, cx, cx, rx, ry);
    ctx.strokeStyle = active ? '#FFFFFF' : stroke; ctx.lineWidth = active ? 4.8 : 3; ctx.lineJoin = 'round'; ctx.stroke();
    return;
  }

  ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.fillStyle = active ? `${stroke}52` : 'rgba(7,7,10,0.8)'; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cx, r - 7, 0, Math.PI * 2);
  ctx.strokeStyle = active ? 'rgba(255,255,255,0.48)' : 'rgba(244,242,237,0.16)';
  ctx.lineWidth = style === 'vinyl-disc' ? 2.4 : 1.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.strokeStyle = active ? '#FFFFFF' : stroke; ctx.lineWidth = active ? 4.8 : 3; ctx.stroke();
}
