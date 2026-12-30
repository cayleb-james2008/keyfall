import type { StageBounds } from './sceneTypes';
import { TAU, clamp, lerp } from './sceneMath';
import { stampGlow } from './sceneSprites';

const COIL_RINGS = 11;
const COIL_RING_SEGS = 48;
const COIL_TICKS_LABELS = ['BASS', 'MID', 'HIGH', 'FLOW'] as const;
const MONO_FONT = '10px "Share Tech Mono", ui-monospace, monospace';

// Pre-computed ring opacity tables avoid per-frame template string allocations
const MOUTH_STYLES = Array.from({ length: 11 }, (_, i) => `rgba(225,244,255,${(0.2 + i * 0.076).toFixed(2)})`);
const GULP_STYLES = Array.from({ length: 11 }, (_, i) => `rgba(96,214,244,${(0.2 + i * 0.072).toFixed(2)})`);
const RING_STYLES = Array.from({ length: 11 }, (_, i) => `rgba(148,186,218,${(0.14 + i * 0.07).toFixed(2)})`);

export function createCoreOrbSprite(size = 96): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const half = size * 0.5;
  const r = half * 0.94;
  const grad = gCtx.createRadialGradient(
    half - r * 0.34,
    half - r * 0.34,
    r * 0.06,
    half,
    half,
    r,
  );
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.28, '#cbd7ff');
  grad.addColorStop(0.68, '#4e58a8');
  grad.addColorStop(0.92, '#1c2454');
  grad.addColorStop(1, 'rgba(128,176,255,0.55)');
  gCtx.fillStyle = grad;
  gCtx.beginPath();
  gCtx.arc(half, half, r, 0, TAU);
  gCtx.fill();
  return c;
}

export interface CoilDrawParams {
  coreX: number;
  cy: number;
  coreR: number;
  coilX0: number;
  coilX1: number;
  t: number;
  bpm: number;
  pulse: number;
  bass: number;
  mid: number;
  reduceMotion: boolean;
  bounds: StageBounds;
  hairSeed: Float32Array;
  fiberAngle: Float32Array;
  fiberTwist: Float32Array;
  fiberSeed: Float32Array;
  sparkSprite: HTMLCanvasElement | null;
  orbSprite: HTMLCanvasElement | null;
  coreHaloSprite: HTMLCanvasElement | null;
}

export function drawSynapseCoreAndCoil(
  ctx: CanvasRenderingContext2D,
  p: CoilDrawParams,
): void {
  const { coreX, cy, coreR, coilX0, coilX1, t, bpm, pulse, bass, mid, reduceMotion, bounds } = p;
  const dynR = coreR * (1 + pulse * 0.14 + bass * 0.12);
  const hairCount = p.hairSeed.length;

  // Rich indigo/cyan luminous aura radiating behind central harmonic orb
  stampGlow(ctx, p.coreHaloSprite, '#5a6cff', coreX, cy, dynR * (3.1 + pulse * 0.6 + bass * 0.5));

  // Radial corona around central harmonic core (drawn in additive mode by caller)
  for (let i = 0; i < hairCount; i++) {
    const baseAng = (i / hairCount) * TAU;
    const seed = p.hairSeed[i];
    const bend = reduceMotion ? 0 : Math.sin(t * 1.5 + seed * 31) * 0.08;
    const ang = baseAng + bend;
    const inner = dynR * (1.12 + 0.08 * seed);
    const outer = dynR * (1.72 + 0.82 * seed + pulse * 0.42 + bass * 0.4);
    const hotTip = i % 7 === 0 && pulse > 0.45;
    ctx.strokeStyle = hotTip
      ? 'rgba(255,106,43,0.64)'
      : i % 2 === 0
        ? 'rgba(130,152,255,0.44)'
        : 'rgba(84,200,238,0.28)';
    ctx.lineWidth = i % 3 === 0 ? 1.25 : 0.75;
    ctx.beginPath();
    ctx.moveTo(coreX + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
    ctx.lineTo(coreX + Math.cos(ang + bend * 0.7) * outer, cy + Math.sin(ang + bend * 0.7) * outer);
    ctx.stroke();
  }

  // 3D perspective electromagnetic coil tunnel (Kairos coil.js)
  const tilt = 0.29;
  const coilSpan = Math.max(80, coilX1 - coilX0);
  const gulpPos = reduceMotion ? 0.45 : ((t * (bpm / 120) * 0.75) % 1.35) - 0.15;
  const rStart = coreR * 1.48;
  const rEnd = clamp(Math.min(bounds.height * 0.22, coilSpan * 0.44), coreR * 1.8, 128);

  // Central braided harmonic energy beam piercing through the coil axis
  for (let strand = 0; strand < 2; strand++) {
    ctx.strokeStyle = strand === 0 ? 'rgba(56,189,248,0.75)' : 'rgba(55,184,124,0.58)';
    ctx.lineWidth = strand === 0 ? 2.0 : 1.3;
    ctx.beginPath();
    for (let s = 0; s <= 40; s++) {
      const q = s / 40;
      const bx = coreX + dynR * 0.9 + q * (coilX1 - coreX - dynR * 0.5);
      const env = Math.sin(q * Math.PI);
      const osc = Math.sin(q * 24 - t * 6.2 + strand * 2.4) * (4 + pulse * 8 + mid * 10) * env;
      if (s === 0) ctx.moveTo(bx, cy + osc);
      else ctx.lineTo(bx, cy + osc);
    }
    ctx.stroke();
  }

  // Longitudinal luminous fibers weaving across the coil tunnel
  const fiberCount = p.fiberAngle.length;
  for (let f = 0; f < fiberCount; f++) {
    const a0 = p.fiberAngle[f];
    const tw = p.fiberTwist[f];
    const sd = p.fiberSeed[f];
    ctx.strokeStyle = f % 4 === 0 ? 'rgba(130,210,242,0.32)' : 'rgba(92,162,218,0.14)';
    ctx.lineWidth = f % 4 === 0 ? 1.2 : 0.75;
    ctx.beginPath();
    for (let s = 0; s <= 24; s++) {
      const q = s / 24;
      const gulp = Math.exp(-Math.pow((q - gulpPos) / 0.14, 2));
      const rad = lerp(rStart, rEnd, Math.pow(q, 0.72)) * (1 + gulp * (0.1 + pulse * 0.12));
      const ang = a0 + tw * q + (reduceMotion ? 0 : 0.08 * Math.sin(t * 0.7 + sd * 20 + q * 5));
      const px = lerp(coilX0, coilX1, q) - tilt * Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    if (f % 3 === 0) {
      const q = reduceMotion ? (0.3 + sd * 0.5) % 1 : (t * 0.42 + sd * 3.7) % 1;
      const rad = lerp(rStart, rEnd, Math.pow(q, 0.72));
      const ang = a0 + tw * q;
      const px = lerp(coilX0, coilX1, q) - tilt * Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      stampGlow(ctx, p.sparkSprite, '#9ce8ff', px, py, 7.5);
    }
  }

  // Concentric 3D tilted electromagnetic rings swelling with rhythmic gulp wave
  for (let i = 0; i < COIL_RINGS; i++) {
    const q = i / (COIL_RINGS - 1);
    const gulp = Math.exp(-Math.pow((q - gulpPos) / 0.13, 2));
    const rad = lerp(rStart, rEnd, Math.pow(q, 0.72)) * (1 + gulp * (0.1 + pulse * 0.13));
    const rx = lerp(coilX0, coilX1, q);
    const isMouth = i === COIL_RINGS - 1;

    for (let half = 0; half < 2; half++) {
      const front = half === 1;
      const level = clamp(
        Math.round(((front ? 0.48 : 0.12) + gulp * (front ? 0.45 : 0.14) + (isMouth && front ? 0.25 : 0)) * 10),
        0,
        10,
      );
      ctx.strokeStyle =
        isMouth && front ? MOUTH_STYLES[level] : gulp > 0.45 && front ? GULP_STYLES[level] : RING_STYLES[level];
      ctx.lineWidth = isMouth ? 2.0 : 1.1 + gulp * 1.1;
      ctx.beginPath();
      const sStart = front ? -COIL_RING_SEGS / 4 : COIL_RING_SEGS / 4;
      const sEnd = front ? COIL_RING_SEGS / 4 : (COIL_RING_SEGS * 3) / 4;
      for (let s = sStart; s <= sEnd; s++) {
        const ang = (s / COIL_RING_SEGS) * TAU;
        const px = rx - tilt * Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        if (s === sStart) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    if (isMouth) {
      ctx.strokeStyle = 'rgba(210,234,248,0.44)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 56; k++) {
        const ang = (k / 56) * TAU;
        const cA = Math.cos(ang);
        const sA = Math.sin(ang);
        ctx.moveTo(rx - tilt * cA * (rad + 3), cy + sA * (rad + 3));
        ctx.lineTo(rx - tilt * cA * (rad + 8), cy + sA * (rad + 8));
      }
      ctx.stroke();
    }
  }

  // Draw crisp specular central orb in normal composite mode over the corona
  ctx.globalCompositeOperation = 'source-over';
  if (p.orbSprite) {
    ctx.drawImage(p.orbSprite, coreX - dynR, cy - dynR, dynR * 2, dynR * 2);
  } else {
    ctx.fillStyle = '#cbd7ff';
    ctx.beginPath();
    ctx.arc(coreX, cy, dynR, 0, TAU);
    ctx.fill();
  }

  // Bottom coil calibration scale labels
  const tickY = cy + rEnd + 24;
  if (tickY < bounds.bottom - 6) {
    ctx.font = MONO_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i < COIL_TICKS_LABELS.length; i++) {
      const tx = lerp(coilX0 + 8, coilX1 - 8, i / (COIL_TICKS_LABELS.length - 1));
      ctx.fillStyle = 'rgba(210,224,238,0.62)';
      ctx.fillRect(tx, tickY - 8, 1, 5);
      ctx.fillStyle = 'rgba(212,222,232,0.80)';
      ctx.fillText(COIL_TICKS_LABELS[i], tx, tickY);
    }
  }
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const s = 1 - t;
  return s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3;
}

export function drawSynapseFilaments(
  ctx: CanvasRenderingContext2D,
  waveRight: number,
  laneY: Float32Array,
  nodeX: Float32Array,
  nodeY: Float32Array,
  coreX: number,
  cy: number,
  t: number,
  flowSpeed: number,
  pulse: number,
  reduceMotion: boolean,
  sparkSprite: HTMLCanvasElement | null,
  warmSparkSprite: HTMLCanvasElement | null,
  nodeSprite: HTMLCanvasElement | null,
  callouts: { x: number; y: number; visible: boolean }[],
): void {
  for (let l = 0; l < 4; l++) {
    const y0 = laneY[l];
    for (let n = 0; n < 4; n++) {
      const x3 = nodeX[n];
      const y3 = nodeY[n];
      const primary = l === n || Math.abs(l - n) === 1;
      const sway = reduceMotion ? 0 : Math.sin(t * 0.9 + l * 1.9 + n * 1.1) * 9;
      const x1 = lerp(waveRight, x3, 0.44);
      const y1 = y0 + sway;
      const x2 = lerp(waveRight, x3, 0.62);
      const y2 = y3 - sway * 0.7;

      ctx.strokeStyle = primary ? 'rgba(72,216,204,0.32)' : 'rgba(56,164,190,0.12)';
      ctx.lineWidth = primary ? 1.35 : 0.8;
      ctx.beginPath();
      ctx.moveTo(waveRight, y0);
      ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3);
      ctx.stroke();

      if (primary) {
        const bt = reduceMotion ? (0.25 + l * 0.16 + n * 0.11) % 1 : (t * flowSpeed + l * 0.23 + n * 0.37) % 1;
        stampGlow(ctx, sparkSprite, '#9ce8ff', cubicAt(waveRight, x1, x2, x3, bt), cubicAt(y0, y1, y2, y3, bt), 8 + pulse * 3);
      }
    }
  }

  for (let n = 0; n < 4; n++) {
    const x0 = nodeX[n];
    const y0 = nodeY[n];
    for (let k = -1; k <= 1; k++) {
      const spread = k * 14;
      const x1 = lerp(x0, coreX, 0.45);
      const y1 = y0 + spread + (reduceMotion ? 0 : Math.cos(t * 0.8 + n + k) * 5);
      const x2 = lerp(x0, coreX, 0.78);
      const y2 = lerp(y0, cy, 0.82) + spread * 0.45;
      ctx.strokeStyle = k === 0 ? 'rgba(210,236,248,0.46)' : 'rgba(92,190,224,0.16)';
      ctx.lineWidth = k === 0 ? 1.8 : 0.9;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(x1, y1, x2, y2, coreX, cy);
      ctx.stroke();

      if (k === 0) {
        const bt = reduceMotion ? 0.55 : (t * (flowSpeed * 1.35) + n * 0.27) % 1;
        stampGlow(ctx, warmSparkSprite, '#ffcf9e', cubicAt(x0, x1, x2, coreX, bt), cubicAt(y0, y1, y2, cy, bt), 9 + pulse * 4);
      }
    }
    stampGlow(ctx, nodeSprite, '#c4f5f0', x0, y0, 15 + pulse * 3.5);
    callouts[n].x = x0;
    callouts[n].y = y0 - 24;
    callouts[n].visible = true;
  }
}
