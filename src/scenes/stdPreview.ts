import type { PreviewBeatmapData, PreviewStdPoint, StageFrameContext } from './sceneTypes';
import {
  buildFallbackStdPoints,
  clamp,
  ensureSortedByTime,
  lowerBoundByTime,
  smoothstep,
} from './stagePatterns';

const APPROACH_MS = 1620;
const PAST_MS = 780;
const TRAIL_LEN = 34;

export interface StdPreviewRenderer {
  setData(data: PreviewBeatmapData | null): void;
  resize(ctx: CanvasRenderingContext2D, width: number, height: number): void;
  render(ctx: CanvasRenderingContext2D, frame: StageFrameContext): void;
}

/**
 * Kinetic osu! Standard flow-aim constellation confined cleanly inside the center
 * aperture (clear of left editorial hero and right song wheel). Features translucent
 * tinted nodes, bright shrinking approach rings, expanding hit ripples, acoustic
 * wavefront rings, and a zero-GC gliding flow-cursor comet trail.
 */
export function createStdPreview(): StdPreviewRenderer {
  let points: readonly PreviewStdPoint[] = buildFallbackStdPoints(null);
  let pfW = 320;
  let pfH = 380;
  let ox = 800;
  let oy = 180;
  let cx = 960;
  let cy = 370;
  let scaleX = 0.625;
  let scaleY = 1.0;
  let baseR = 23;
  let centerGlow: CanvasGradient | null = null;

  const trailX = new Float32Array(TRAIL_LEN);
  const trailY = new Float32Array(TRAIL_LEN);
  let trailHead = 0;
  let trailCount = 0;
  let prevClockMs = -1;

  const toScreenX = (x: number) => ox + x * scaleX;
  const toScreenY = (y: number) => oy + y * scaleY;

  function setData(data: PreviewBeatmapData | null): void {
    const real = data?.stdPoints;
    points = real && real.length > 0 ? ensureSortedByTime(real) : buildFallbackStdPoints(data);
    trailCount = 0;
    trailHead = 0;
    prevClockMs = -1;
  }

  function resize(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    // Strictly confine inside open center corridor: clear of left hero (<42%) & right wheel (>67%)
    const leftSafe = w * 0.435;
    const rightSafe = w * 0.65;
    const availW = Math.max(200, rightSafe - leftSafe);
    baseR = clamp(h * 0.025, 16, 26);
    const padX = baseR * 2.0;
    pfW = Math.max(140, availW - padX * 2);
    pfH = clamp(h * 0.52, 240, 540);
    cx = (leftSafe + rightSafe) * 0.5;
    cy = h * 0.465;
    ox = cx - pfW * 0.5;
    oy = cy - pfH * 0.5;
    scaleX = pfW / 512;
    scaleY = pfH / 384;
    trailCount = 0;

    centerGlow = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.max(pfW, pfH) * 0.72);
    centerGlow.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
    centerGlow.addColorStop(0.48, 'rgba(255, 61, 46, 0.08)');
    centerGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
  }

  function render(ctx: CanvasRenderingContext2D, frame: StageFrameContext): void {
    const { clockMs, elapsedSec, beatPhase, beatPulse, audio, reduceMotion } = frame;
    const jumped = prevClockMs < 0 || clockMs < prevClockMs - 30 || clockMs - prevClockMs > 380;
    if (jumped || reduceMotion) trailCount = 0;
    prevClockMs = clockMs;

    // 1. Center-confined ambient aura & dual expanding BPM acoustic wavefronts
    const auraR = Math.max(pfW, pfH) * 0.72;
    if (centerGlow) {
      ctx.save();
      ctx.globalAlpha *= 0.65 + beatPulse * 0.42 + audio.bass * 0.45;
      ctx.fillStyle = centerGlow;
      ctx.fillRect(cx - auraR, cy - auraR, auraR * 2, auraR * 2);
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(244, 242, 237, 0.09)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - baseR + 0.5, oy - baseR + 0.5, pfW + baseR * 2 - 1, pfH + baseR * 2 - 1);

    for (let w = 0; w < 2; w++) {
      const ph = (beatPhase + w * 0.5) % 1;
      const waveR = baseR * 1.4 + ph * Math.min(pfW * 0.56, pfH * 0.52);
      const waveA = (1 - ph) * (1 - ph) * (0.16 + beatPulse * 0.10 + audio.bass * 0.12);
      if (waveA > 0.008) {
        ctx.strokeStyle = w === 0
          ? `rgba(56, 189, 248, ${waveA.toFixed(3)})`
          : `rgba(255, 61, 46, ${(waveA * 0.85).toFixed(3)})`;
        ctx.lineWidth = 2.2 - ph * 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const startIdx = lowerBoundByTime(points, clockMs - PAST_MS);
    const maxTimeMs = clockMs + APPROACH_MS;
    let endIdx = startIdx;
    while (endIdx < points.length && points[endIdx].timeMs <= maxTimeMs) endIdx++;

    // 2. Luminous curved flow-aim Bézier spline arcs
    for (let i = Math.max(0, startIdx - 1); i < endIdx - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (b.timeMs - a.timeMs > 2600) continue;
      const ax = toScreenX(a.x); const ay = toScreenY(a.y);
      const bx = toScreenX(b.x); const by = toScreenY(b.y);
      const dx = bx - ax; const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) continue;

      const bend = clamp(dist * 0.16, 8, 38) * ((i & 1) === 0 ? 1 : -1);
      const mx = (ax + bx) * 0.5 - (dy / dist) * bend;
      const my = (ay + by) * 0.5 + (dx / dist) * bend;
      const isCurrent = a.timeMs <= clockMs && b.timeMs >= clockMs;
      const isPast = b.timeMs < clockMs;
      const prox = isCurrent
        ? 1
        : isPast
          ? clamp(1 - (clockMs - b.timeMs) / PAST_MS, 0, 1) * 0.5
          : smoothstep(APPROACH_MS, 0, a.timeMs - clockMs) * 0.85;
      if (prox < 0.02) continue;

      // Soft outer glow stroke on active / upcoming spline
      ctx.strokeStyle = isCurrent
        ? `rgba(255, 61, 46, ${(0.24 * prox).toFixed(3)})`
        : `rgba(56, 189, 248, ${(0.14 * prox).toFixed(3)})`;
      ctx.lineWidth = isCurrent ? 7 : 4.2;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();

      // Crisp inner thread
      ctx.strokeStyle = isCurrent
        ? `rgba(255, 86, 70, ${(0.88 * prox).toFixed(3)})`
        : a.isSlider
          ? `rgba(244, 242, 237, ${(0.46 * prox).toFixed(3)})`
          : `rgba(125, 211, 252, ${(0.56 * prox).toFixed(3)})`;
      ctx.lineWidth = isCurrent ? 2.2 : 1.35;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();
    }

    // 3. Expanding impact shockwave ripples for struck circles
    for (let i = startIdx; i < endIdx; i++) {
      const p = points[i];
      const dtMs = p.timeMs - clockMs;
      if (dtMs > 0 || dtMs < -PAST_MS) continue;
      const prog = -dtMs / PAST_MS;
      const ease = 1 - (1 - prog) * (1 - prog);
      const alpha = (1 - prog) * (1 - prog);
      if (alpha < 0.015) continue;
      const sx = toScreenX(p.x); const sy = toScreenY(p.y);
      const rOut = baseR * (1 + ease * 2.55);

      ctx.fillStyle = p.isSlider
        ? `rgba(255, 61, 46, ${(alpha * 0.24).toFixed(3)})`
        : `rgba(56, 189, 248, ${(alpha * 0.22).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, baseR * (1 + ease * 1.15), 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = p.isSlider
        ? `rgba(255, 61, 46, ${(alpha * 0.88).toFixed(3)})`
        : `rgba(56, 189, 248, ${(alpha * 0.86).toFixed(3)})`;
      ctx.lineWidth = 2.8 - prog * 1.8;
      ctx.beginPath(); ctx.arc(sx, sy, rOut, 0, Math.PI * 2); ctx.stroke();
    }

    // 4. Approaching circles with richer translucent tinted fill & crisp shrinking approach rings
    for (let i = endIdx - 1; i >= startIdx; i--) {
      const p = points[i];
      const dtMs = p.timeMs - clockMs;
      if (dtMs < 0 || dtMs > APPROACH_MS) continue;
      const u = dtMs / APPROACH_MS;
      const alpha = smoothstep(1, 0.72, u);
      if (alpha < 0.015) continue;
      const sx = toScreenX(p.x); const sy = toScreenY(p.y);
      const hot = p.isSlider || u < 0.24;

      // Translucent outer bloom halo
      ctx.fillStyle = hot
        ? `rgba(255, 61, 46, ${(0.18 * (1 - u * 0.55) * alpha).toFixed(3)})`
        : `rgba(56, 189, 248, ${(0.15 * (1 - u * 0.55) * alpha).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, baseR * 1.52, 0, Math.PI * 2); ctx.fill();

      // Translucent tinted glass disc core
      ctx.fillStyle = hot
        ? `rgba(255, 61, 46, ${(0.30 * alpha).toFixed(3)})`
        : `rgba(56, 189, 248, ${(0.25 * alpha).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, baseR, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = p.isSlider
        ? `rgba(255, 92, 76, ${(0.95 * alpha).toFixed(3)})`
        : `rgba(244, 242, 237, ${(0.94 * alpha).toFixed(3)})`;
      ctx.lineWidth = 2.1;
      ctx.beginPath(); ctx.arc(sx, sy, baseR, 0, Math.PI * 2); ctx.stroke();

      if (p.isSlider) {
        ctx.strokeStyle = `rgba(244, 242, 237, ${(0.52 * alpha).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath(); ctx.arc(sx, sy, baseR * 0.56, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = `rgba(244, 242, 237, ${(0.92 * alpha).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, 3.0, 0, Math.PI * 2); ctx.fill();

      // Bright shrinking approach ring + soft halo
      const approachR = baseR * (1 + u * 1.85);
      const ringA = (0.28 + (1 - u) * 0.70) * alpha;
      ctx.strokeStyle = p.isSlider
        ? `rgba(255, 61, 46, ${(ringA * 0.30).toFixed(3)})`
        : `rgba(56, 189, 248, ${(ringA * 0.28).toFixed(3)})`;
      ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.arc(sx, sy, approachR, 0, Math.PI * 2); ctx.stroke();

      ctx.strokeStyle = p.isSlider
        ? `rgba(255, 86, 70, ${ringA.toFixed(3)})`
        : `rgba(125, 211, 252, ${ringA.toFixed(3)})`;
      ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.arc(sx, sy, approachR, 0, Math.PI * 2); ctx.stroke();
    }

    // 5. Kinetic flow-cursor comet gliding along active spline (or gentle orbit in breaks)
    const nextIdx = lowerBoundByTime(points, clockMs);
    let curX = cx + Math.cos(elapsedSec * 2.1) * pfW * 0.24;
    let curY = cy + Math.sin(elapsedSec * 1.65) * pfH * 0.22;
    if (nextIdx > 0 && nextIdx < points.length) {
      const a = points[nextIdx - 1];
      const b = points[nextIdx];
      const span = b.timeMs - a.timeMs;
      if (span > 1 && span < 2800) {
        const t = smoothstep(0, 1, (clockMs - a.timeMs) / span);
        const ax = toScreenX(a.x); const ay = toScreenY(a.y);
        const bx = toScreenX(b.x); const by = toScreenY(b.y);
        const dx = bx - ax; const dy = by - ay;
        const dist = Math.hypot(dx, dy) || 1;
        const bend = clamp(dist * 0.16, 8, 38) * (((nextIdx - 1) & 1) === 0 ? 1 : -1);
        const mx = (ax + bx) * 0.5 - (dy / dist) * bend;
        const my = (ay + by) * 0.5 + (dx / dist) * bend;
        const inv = 1 - t;
        curX = inv * inv * ax + 2 * inv * t * mx + t * t * bx;
        curY = inv * inv * ay + 2 * inv * t * my + t * t * by;
      }
    }

    if (!reduceMotion) {
      trailX[trailHead] = curX;
      trailY[trailHead] = curY;
      trailHead = (trailHead + 1) % TRAIL_LEN;
      if (trailCount < TRAIL_LEN) trailCount++;
    }

    for (let k = 1; k < trailCount; k++) {
      const i0 = (trailHead - k + TRAIL_LEN) % TRAIL_LEN;
      const i1 = (trailHead - k - 1 + TRAIL_LEN) % TRAIL_LEN;
      const frac = 1 - k / trailCount;
      ctx.strokeStyle = `rgba(56, 189, 248, ${(frac * frac * 0.34).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, frac * 12);
      ctx.beginPath(); ctx.moveTo(trailX[i0], trailY[i0]); ctx.lineTo(trailX[i1], trailY[i1]); ctx.stroke();

      ctx.strokeStyle = frac > 0.65
        ? `rgba(255, 86, 70, ${(frac * 0.85).toFixed(3)})`
        : `rgba(186, 230, 253, ${(frac * frac * 0.78).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, frac * 4.2);
      ctx.beginPath(); ctx.moveTo(trailX[i0], trailY[i0]); ctx.lineTo(trailX[i1], trailY[i1]); ctx.stroke();
    }

    // Glowing comet cursor head
    ctx.fillStyle = 'rgba(255, 61, 46, 0.28)';
    ctx.beginPath(); ctx.arc(curX, curY, 17, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FF3D2E';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(curX, curY, 8.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#F4F2ED';
    ctx.beginPath(); ctx.arc(curX, curY, 3.2, 0, Math.PI * 2); ctx.fill();
  }

  return { setData, resize, render };
}
