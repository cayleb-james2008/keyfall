import type { AccomplishmentTier } from '../core/accomplishment';

const EMBER_COUNT = 44;

export interface OutroPool {
  x: Float32Array;
  y: Float32Array;
  speed: Float32Array;
  size: Float32Array;
  phase: Float32Array;
  kind: Float32Array;
}

export function createOutroPool(): OutroPool {
  const x = new Float32Array(EMBER_COUNT);
  const y = new Float32Array(EMBER_COUNT);
  const speed = new Float32Array(EMBER_COUNT);
  const size = new Float32Array(EMBER_COUNT);
  const phase = new Float32Array(EMBER_COUNT);
  const kind = new Float32Array(EMBER_COUNT);
  for (let i = 0; i < EMBER_COUNT; i++) {
    x[i] = ((i * 73 + 17) % 100) / 100;
    y[i] = ((i * 41 + 29) % 100) / 100;
    speed[i] = 0.14 + (((i * 61) % 100) / 100) * 0.34;
    size[i] = 3 + (((i * 37) % 100) / 100) * 8;
    phase[i] = ((i * 53) % 100) / 100 * Math.PI * 2;
    kind[i] = i % 3;
  }
  return { x, y, speed, size, phase, kind };
}

interface TierPalette {
  primary: string;
  secondary: string;
  glowRgb: string;
  shaftAlpha: number;
  ringCount: number;
}

const PALETTES: Record<AccomplishmentTier, TierPalette> = {
  'all-perfect': { primary: '#E4DCCB', secondary: '#D6C390', glowRgb: '214,195,144', shaftAlpha: 0.14, ringCount: 3 },
  'full-combo-s': { primary: '#D6C390', secondary: '#7F9DF2', glowRgb: '214,195,144', shaftAlpha: 0.12, ringCount: 3 },
  'full-combo': { primary: '#7F9DF2', secondary: '#C7D7FE', glowRgb: '127,157,242', shaftAlpha: 0.11, ringCount: 2 },
  'clear-high': { primary: '#86EFAC', secondary: '#34D399', glowRgb: '52,211,153', shaftAlpha: 0.09, ringCount: 2 },
  'clear-pass': { primary: '#E8C57B', secondary: '#D97706', glowRgb: '232,197,123', shaftAlpha: 0.08, ringCount: 2 },
  failed: { primary: '#E11D48', secondary: '#881337', glowRgb: '225,29,72', shaftAlpha: 0.07, ringCount: 1 },
};

function drawLightShafts(ctx: CanvasRenderingContext2D, cx: number, cy: number, maxR: number, t: number, pal: TierPalette) {
  const rays = 10;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.16);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const spread = 0.08 + (i % 2 === 0 ? 0.05 : 0.02);
    const g = ctx.createRadialGradient(0, 0, maxR * 0.06, 0, 0, maxR);
    g.addColorStop(0, `rgba(${pal.glowRgb},${pal.shaftAlpha * (1 - t * 0.3)})`);
    g.addColorStop(0.55, `rgba(${pal.glowRgb},${pal.shaftAlpha * 0.32 * (1 - t * 0.35)})`);
    g.addColorStop(1, `rgba(${pal.glowRgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, maxR, a - spread, a + spread);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawAstrolabe(ctx: CanvasRenderingContext2D, cx: number, cy: number, md: number, t: number, ease: number, pal: TierPalette, isFail: boolean) {
  ctx.save();
  ctx.translate(cx, cy);
  const radii = [0.27, 0.34, 0.42];
  for (let rIdx = 0; rIdx < pal.ringCount; rIdx++) {
    const r = md * (radii[rIdx] + ease * (0.04 + rIdx * 0.015));
    const dir = rIdx % 2 === 0 ? 1 : -1;
    ctx.save();
    ctx.rotate(dir * t * (0.14 + rIdx * 0.05));
    ctx.strokeStyle = rIdx === 0 ? pal.secondary : pal.primary;
    ctx.globalAlpha = (isFail ? 0.22 : 0.32) - rIdx * 0.06;
    ctx.lineWidth = rIdx === 0 ? 1.15 : 0.85;
    if (rIdx === 1) ctx.setLineDash([4, 9]);
    if (isFail) ctx.setLineDash([12, 18]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Delicate compass ticks on primary ring
    if (rIdx === 0 && !isFail) {
      const ticks = 36;
      for (let i = 0; i < ticks; i++) {
        const a = (i / ticks) * Math.PI * 2;
        const major = i % 9 === 0;
        const inner = r - (major ? 10 : 4);
        const outer = r + (major ? 8 : 3);
        ctx.globalAlpha = major ? 0.62 : 0.22;
        ctx.lineWidth = major ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        ctx.stroke();
      }
      // 4 cardinal engraved diamond markers
      ctx.fillStyle = pal.secondary;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.save();
        ctx.translate(Math.cos(a) * r, Math.sin(a) * r);
        ctx.rotate(a);
        ctx.globalAlpha = 0.72 * (1 - t * 0.2);
        ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(0, 2.8); ctx.lineTo(-5, 0); ctx.lineTo(0, -2.8); ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // Sweeping highlight arc
  if (!isFail) {
    const ar = md * (0.295 + ease * 0.045);
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.48 * (1 - t * 0.35);
    const s = t * 1.1;
    ctx.beginPath(); ctx.arc(0, 0, ar, s, s + 1.05); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, ar, s + Math.PI, s + Math.PI + 0.75); ctx.stroke();
  }
  ctx.restore();
}

function drawEmbers(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, p: OutroPool, pal: TierPalette, isFail: boolean) {
  for (let i = 0; i < EMBER_COUNT; i++) {
    const px = p.x[i] * w + Math.sin(t * 2.4 + p.phase[i]) * 26;
    const travel = ((t * (0.28 + p.speed[i]) + p.y[i]) % 1.12);
    const py = isFail ? (-0.06 + travel) * h : (1.06 - travel) * h;
    const edgeFade = Math.sin(Math.min(1, Math.max(0, travel / 1.12)) * Math.PI);
    const alpha = edgeFade * (0.24 + (p.kind[i] === 0 ? 0.34 : 0.16)) * (1 - t * 0.28);
    if (alpha <= 0.01) continue;

    const r = p.size[i] * (p.kind[i] === 2 ? 1.7 : 1.0);
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, p.kind[i] === 0 ? '#FFFFFF' : pal.secondary);
    g.addColorStop(0.35, `rgba(${pal.glowRgb},${alpha.toFixed(3)})`);
    g.addColorStop(1, `rgba(${pal.glowRgb},0)`);
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);

    if (!isFail && p.kind[i] === 1) {
      // Delicate vertical shimmer thread
      const sg = ctx.createLinearGradient(px, py - r * 2.4, px, py + r * 0.6);
      sg.addColorStop(0, `rgba(${pal.glowRgb},0)`);
      sg.addColorStop(0.7, `rgba(${pal.glowRgb},${(alpha * 0.55).toFixed(3)})`);
      sg.addColorStop(1, `rgba(${pal.glowRgb},0)`);
      ctx.fillStyle = sg;
      ctx.fillRect(px - 0.6, py - r * 2.4, 1.2, r * 3.0);
    }
  }
}

export function drawOutroFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  tier: AccomplishmentTier,
  p: OutroPool,
): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.5, cy = h * 0.5, md = Math.min(w, h);
  const ease = 1 - Math.pow(1 - Math.min(1, t * 1.45), 3);
  const pal = PALETTES[tier];
  const isFail = tier === 'failed';

  drawLightShafts(ctx, cx, cy, Math.max(w, h) * 0.68, t, pal);
  drawAstrolabe(ctx, cx, cy, md, t, ease, pal, isFail);

  if (isFail) {
    // Quiet horizontal crimson horizon veil
    const hg = ctx.createLinearGradient(0, cy - 60, 0, cy + 60);
    hg.addColorStop(0, 'rgba(225,29,72,0)');
    hg.addColorStop(0.5, `rgba(225,29,72,${(0.14 * (1 - t * 0.3)).toFixed(3)})`);
    hg.addColorStop(1, 'rgba(225,29,72,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, cy - 60, w, 120);
  }

  drawEmbers(ctx, w, h, t, p, pal, isFail);

  // Subtle arrival gilt sheen sweep
  if (t < 0.45) {
    const q = t / 0.45;
    const sx = -w * 0.25 + q * w * 1.5;
    const sg = ctx.createLinearGradient(sx - 120, 0, sx + 120, 0);
    sg.addColorStop(0, `rgba(${pal.glowRgb},0)`);
    sg.addColorStop(0.5, `rgba(244,242,237,${((1 - q) * 0.1).toFixed(3)})`);
    sg.addColorStop(1, `rgba(${pal.glowRgb},0)`);
    ctx.fillStyle = sg;
    ctx.fillRect(sx - 120, 0, 240, h);
  }
  ctx.globalAlpha = 1;
}
