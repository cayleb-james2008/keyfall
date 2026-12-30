import type { PreviewBeatmapData, PreviewManiaNote, StageFrameContext } from './sceneTypes';
import {
  buildFallbackManiaNotes,
  clamp,
  ensureSortedByTime,
  lowerBoundByTime,
  smoothstep,
} from './stagePatterns';

const PERSP_K = 3.25;
const P_MIN = 1 / (1 + PERSP_K);
const INV_P_SPAN = 1 / (1 - P_MIN);
const LOOKAHEAD_MS = 2100;
const PAST_FADE_MS = 38;
const MAX_LN_LOOKBACK_MS = 4500;

export interface HighwayPreviewRenderer {
  setData(data: PreviewBeatmapData | null): void;
  resize(ctx: CanvasRenderingContext2D, width: number, height: number): void;
  render(ctx: CanvasRenderingContext2D, frame: StageFrameContext): void;
  getStrikeY(): number;
  getCenterX(): number;
  getStrikeHalfW(): number;
}

/**
 * 3D perspective 4-lane receding acoustic highway rendered on pure #050507.
 * Streams real parsed 4K Mania notes (or beat-locked fallback) with zero rAF GC
 * and crisp strike-line dissolution (zero note bleed below the receptor bar).
 */
export function createHighwayPreview(): HighwayPreviewRenderer {
  let notes: readonly PreviewManiaNote[] = buildFallbackManiaNotes(null);
  let vx = 690;
  let yHorizon = 175;
  let yStrike = 605;
  let yBottom = 730;
  let bottomHalfW = 256;
  let deckGrad: CanvasGradient | null = null;
  let railGrad: CanvasGradient | null = null;
  let divGrad: CanvasGradient | null = null;
  let strikeAura: CanvasGradient | null = null;
  let beamVermilion: CanvasGradient | null = null;
  let beamCyan: CanvasGradient | null = null;

  const laneFlare = new Float32Array(4);
  const laneHot = new Float32Array(4);
  let prevClockMs = -1;

  const projectP = (u: number) => 1 / (1 + Math.max(-0.012, u) * PERSP_K);
  const projectY = (u: number) => yHorizon + (yStrike - yHorizon) * ((projectP(u) - P_MIN) * INV_P_SPAN);

  function setData(data: PreviewBeatmapData | null): void {
    const real = data?.maniaNotes;
    notes = real && real.length > 0 ? ensureSortedByTime(real) : buildFallbackManiaNotes(data);
    laneFlare.fill(0);
    laneHot.fill(0);
    prevClockMs = -1;
  }

  function resize(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    vx = w < 1400 ? w * 0.555 : w * 0.54;
    yHorizon = h * 0.24;
    yStrike = h * 0.84;
    yBottom = h + 10;
    bottomHalfW = clamp(w * 0.195, 184, 355);

    deckGrad = ctx.createLinearGradient(0, yHorizon, 0, yBottom);
    deckGrad.addColorStop(0, 'rgba(14, 15, 22, 0)');
    deckGrad.addColorStop(0.28, 'rgba(15, 16, 24, 0.42)');
    deckGrad.addColorStop(0.84, 'rgba(18, 19, 28, 0.84)');
    deckGrad.addColorStop(1, 'rgba(5, 5, 7, 0.96)');

    railGrad = ctx.createLinearGradient(0, yHorizon, 0, yBottom);
    railGrad.addColorStop(0, 'rgba(244, 242, 237, 0)');
    railGrad.addColorStop(0.2, 'rgba(244, 242, 237, 0.12)');
    railGrad.addColorStop(0.84, 'rgba(244, 242, 237, 0.40)');
    railGrad.addColorStop(1, 'rgba(244, 242, 237, 0.05)');

    divGrad = ctx.createLinearGradient(0, yHorizon, 0, yBottom);
    divGrad.addColorStop(0, 'rgba(244, 242, 237, 0)');
    divGrad.addColorStop(0.28, 'rgba(244, 242, 237, 0.06)');
    divGrad.addColorStop(0.84, 'rgba(244, 242, 237, 0.16)');
    divGrad.addColorStop(1, 'rgba(244, 242, 237, 0.02)');

    strikeAura = ctx.createRadialGradient(vx, yStrike, 14, vx, yStrike - 28, bottomHalfW * 1.55);
    strikeAura.addColorStop(0, 'rgba(255, 61, 46, 0.19)');
    strikeAura.addColorStop(0.45, 'rgba(56, 189, 248, 0.08)');
    strikeAura.addColorStop(1, 'rgba(5, 5, 7, 0)');

    const beamTopY = yHorizon + (yStrike - yHorizon) * 0.30;
    beamVermilion = ctx.createLinearGradient(0, yStrike, 0, beamTopY);
    beamVermilion.addColorStop(0, 'rgba(255, 61, 46, 0.40)');
    beamVermilion.addColorStop(0.45, 'rgba(255, 61, 46, 0.13)');
    beamVermilion.addColorStop(1, 'rgba(255, 61, 46, 0)');

    beamCyan = ctx.createLinearGradient(0, yStrike, 0, beamTopY);
    beamCyan.addColorStop(0, 'rgba(56, 189, 248, 0.36)');
    beamCyan.addColorStop(0.45, 'rgba(56, 189, 248, 0.11)');
    beamCyan.addColorStop(1, 'rgba(56, 189, 248, 0)');
  }

  function render(ctx: CanvasRenderingContext2D, frame: StageFrameContext): void {
    const { clockMs, dt, bpm, beatPulse, audio, reduceMotion } = frame;
    const jumped = prevClockMs < 0 || clockMs < prevClockMs - 30 || clockMs - prevClockMs > 420;
    const decay = reduceMotion ? 0 : Math.exp(-dt * 9.2);
    for (let l = 0; l < 4; l++) {
      laneFlare[l] = jumped || reduceMotion ? 0 : laneFlare[l] * decay;
      if (laneFlare[l] < 0.008) laneFlare[l] = 0;
    }

    const startIdx = lowerBoundByTime(notes, clockMs - MAX_LN_LOOKBACK_MS);
    const maxTimeMs = clockMs + LOOKAHEAD_MS;
    let endIdx = startIdx;
    while (endIdx < notes.length && notes[endIdx].timeMs <= maxTimeMs) endIdx++;

    for (let i = startIdx; i < endIdx; i++) {
      const n = notes[i];
      const lane = n.lane & 3;
      const endMs = n.endTimeMs ?? 0;
      const holdingLn = endMs > n.timeMs && n.timeMs <= clockMs && endMs >= clockMs;
      const crossed =
        (!jumped && n.timeMs > prevClockMs && n.timeMs <= clockMs) ||
        Math.abs(n.timeMs - clockMs) < (reduceMotion ? 85 : 22);
      if (crossed || holdingLn) {
        laneFlare[lane] = holdingLn ? Math.max(laneFlare[lane], 0.9) : 1;
        laneHot[lane] = lane === 1 || lane === 2 || beatPulse > 0.65 ? 1 : 0;
      }
    }
    prevClockMs = clockMs;

    if (strikeAura) {
      ctx.save();
      ctx.globalAlpha *= 0.65 + beatPulse * 0.28 + audio.bass * 0.35;
      ctx.fillStyle = strikeAura;
      ctx.fillRect(vx - bottomHalfW * 1.6, yStrike - bottomHalfW * 1.3, bottomHalfW * 3.2, bottomHalfW * 1.9);
      ctx.restore();
    }

    const hwTop = bottomHalfW * P_MIN;
    const hwBot = bottomHalfW * (1 + Math.max(0, (yBottom - yStrike) / (yStrike - yHorizon)) * 0.38);
    if (deckGrad) {
      ctx.fillStyle = deckGrad;
      ctx.beginPath();
      ctx.moveTo(vx - hwTop, yHorizon); ctx.lineTo(vx + hwTop, yHorizon);
      ctx.lineTo(vx + hwBot, yBottom); ctx.lineTo(vx - hwBot, yBottom);
      ctx.closePath(); ctx.fill();
    }

    // Receding BPM measure & subdivision beat bars (dissolve cleanly at yStrike)
    const beatMs = 60000 / clamp(bpm || 128, 60, 260);
    const firstBeat = Math.floor(clockMs / beatMs);
    const maxBeat = Math.ceil((clockMs + LOOKAHEAD_MS) / beatMs);
    ctx.lineWidth = 1;
    for (let b = firstBeat; b <= maxBeat; b++) {
      const dtMs = b * beatMs - clockMs;
      if (dtMs < -24 || dtMs > LOOKAHEAD_MS) continue;
      const u = dtMs / LOOKAHEAD_MS;
      const p = projectP(u);
      const y = projectY(u);
      const hw = bottomHalfW * p;
      const pastFade = dtMs < 0 ? clamp(1 + dtMs / 24, 0, 1) : 1;
      const fade = smoothstep(1, 0.2, u) * pastFade;
      const isMeasure = ((b % 4) + 4) % 4 === 0;
      const alpha = (isMeasure ? 0.32 : 0.12) * fade;
      if (alpha < 0.008) continue;
      const wing = isMeasure ? 10 * p : 0;
      ctx.strokeStyle = `rgba(244, 242, 237, ${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(vx - hw - wing, y); ctx.lineTo(vx + hw + wing, y); ctx.stroke();
    }

    if (divGrad) {
      ctx.strokeStyle = divGrad; ctx.lineWidth = 1; ctx.beginPath();
      for (let d = 1; d <= 3; d++) {
        const f = -1 + d * 0.5;
        ctx.moveTo(vx + hwTop * f, yHorizon); ctx.lineTo(vx + hwBot * f, yBottom);
      }
      ctx.stroke();
    }
    if (railGrad) {
      ctx.strokeStyle = railGrad; ctx.lineWidth = 1.4; ctx.beginPath();
      ctx.moveTo(vx - hwTop, yHorizon); ctx.lineTo(vx - hwBot, yBottom);
      ctx.moveTo(vx + hwTop, yHorizon); ctx.lineTo(vx + hwBot, yBottom);
      ctx.stroke();
    }

    // Active strike light-columns
    const beamP = projectP(0.42);
    const beamY = projectY(0.42);
    for (let l = 0; l < 4; l++) {
      const fl = laneFlare[l];
      if (fl <= 0.01) continue;
      const f0 = -1 + l * 0.5;
      const f1 = f0 + 0.5;
      ctx.save(); ctx.globalAlpha *= fl;
      ctx.fillStyle = laneHot[l] > 0.5 ? beamVermilion! : beamCyan!;
      ctx.beginPath();
      ctx.moveTo(vx + bottomHalfW * beamP * f0, beamY); ctx.lineTo(vx + bottomHalfW * beamP * f1, beamY);
      ctx.lineTo(vx + bottomHalfW * f1, yStrike); ctx.lineTo(vx + bottomHalfW * f0, yStrike);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }

    // Long Note ribbons (clamped strictly at yStrike, rendered far-to-near)
    for (let i = endIdx - 1; i >= startIdx; i--) {
      const n = notes[i];
      const endMs = n.endTimeMs ?? 0;
      if (endMs <= n.timeMs || endMs < clockMs) continue;
      const headU = clamp((n.timeMs - clockMs) / LOOKAHEAD_MS, 0, 1);
      const tailU = clamp((endMs - clockMs) / LOOKAHEAD_MS, 0, 1);
      if (tailU <= headU + 0.002) continue;
      const lane = n.lane & 3;
      const isOuter = lane === 0 || lane === 3;
      const pH = projectP(headU); const pT = projectP(tailU);
      const yH = projectY(headU); const yT = projectY(tailU);
      const f0 = -1 + lane * 0.5 + 0.1; const f1 = -1 + (lane + 1) * 0.5 - 0.1;
      const alpha = smoothstep(1, 0.72, headU) * 0.9;
      ctx.fillStyle = isOuter ? `rgba(56, 189, 248, ${(0.28 * alpha).toFixed(3)})` : `rgba(244, 242, 237, ${(0.22 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(vx + bottomHalfW * pT * f0, yT); ctx.lineTo(vx + bottomHalfW * pT * f1, yT);
      ctx.lineTo(vx + bottomHalfW * pH * f1, yH); ctx.lineTo(vx + bottomHalfW * pH * f0, yH);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = isOuter ? `rgba(125, 211, 252, ${(0.72 * alpha).toFixed(3)})` : `rgba(255, 61, 46, ${(0.68 * alpha).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 2.0 * pH);
      ctx.beginPath(); ctx.moveTo(vx + bottomHalfW * pT * ((f0 + f1) * 0.5), yT); ctx.lineTo(vx + bottomHalfW * pH * ((f0 + f1) * 0.5), yH); ctx.stroke();
    }

    // 4K Tap Notes & LN Heads (dissolve cleanly to 0 right at yStrike — zero past-strike bleed!)
    for (let i = endIdx - 1; i >= startIdx; i--) {
      const n = notes[i];
      const dtMs = n.timeMs - clockMs;
      if (dtMs <= -PAST_FADE_MS || dtMs > LOOKAHEAD_MS) continue;
      const u = dtMs / LOOKAHEAD_MS;
      const p = projectP(u);
      const y = Math.min(yStrike + 6, projectY(u));
      const hw = bottomHalfW * p; const laneW = hw * 0.5;
      const lane = n.lane & 3; const pad = laneW * 0.085;
      const x0 = vx - hw + lane * laneW + pad; const nw = laneW - pad * 2;
      const strikeDissolve = dtMs < 0 ? clamp(1 + dtMs / PAST_FADE_MS, 0, 1) : 1;
      const fadePast = strikeDissolve * strikeDissolve;
      const nh = Math.max(2.2, 15.0 * p * p * (0.45 + 0.55 * strikeDissolve));
      const alpha = smoothstep(1, 0.72, u) * fadePast;
      if (alpha < 0.015) continue;

      const isOuter = lane === 0 || lane === 3;
      ctx.fillStyle = isOuter ? `rgba(56, 189, 248, ${(0.94 * alpha).toFixed(3)})` : `rgba(244, 242, 237, ${(0.95 * alpha).toFixed(3)})`;
      ctx.fillRect(x0, y - nh * 0.5, nw, nh);
      ctx.fillStyle = isOuter ? `rgba(224, 242, 254, ${(0.96 * alpha).toFixed(3)})` : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      ctx.fillRect(x0, y - nh * 0.5, nw, Math.max(1.1, nh * 0.25));
      if (!isOuter && (n.endTimeMs || (i > 0 && Math.abs(notes[i - 1].timeMs - n.timeMs) < 5))) {
        const pipW = Math.max(2.5, nw * 0.16);
        ctx.fillStyle = `rgba(255, 61, 46, ${(0.95 * alpha).toFixed(3)})`;
        ctx.fillRect(x0 + (nw - pipW) * 0.5, y - nh * 0.2, pipW, Math.max(1.6, nh * 0.44));
      }
    }

    // Foreground Strike-Line Receptor Bar & Flares
    ctx.strokeStyle = 'rgba(244, 242, 237, 0.24)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(vx - bottomHalfW * 1.18, yStrike); ctx.lineTo(vx + bottomHalfW * 1.18, yStrike); ctx.stroke();

    const laneWStrike = bottomHalfW * 0.5;
    for (let l = 0; l < 4; l++) {
      const fl = laneFlare[l];
      const rx = vx - bottomHalfW + l * laneWStrike + laneWStrike * 0.07;
      const rw = laneWStrike * 0.86; const ry = yStrike - 6;
      const hot = laneHot[l] > 0.5;
      ctx.fillStyle = fl > 0.02
        ? (hot ? `rgba(255, 61, 46, ${(0.24 + fl * 0.56).toFixed(3)})` : `rgba(56, 189, 248, ${(0.22 + fl * 0.54).toFixed(3)})`)
        : 'rgba(10, 10, 14, 0.80)';
      ctx.fillRect(rx, ry, rw, 12);
      ctx.strokeStyle = fl > 0.02
        ? (hot ? `rgba(255, 118, 102, ${(0.52 + fl * 0.48).toFixed(3)})` : `rgba(125, 211, 252, ${(0.52 + fl * 0.48).toFixed(3)})`)
        : 'rgba(244, 242, 237, 0.34)';
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, 11);
      if (fl > 0.04) {
        const span = rw * (0.62 + fl * 0.65);
        ctx.fillStyle = hot ? `rgba(255, 61, 46, ${(fl * 0.96).toFixed(3)})` : `rgba(56, 189, 248, ${(fl * 0.96).toFixed(3)})`;
        ctx.fillRect(rx + (rw - span) * 0.5, yStrike - 1, span, 2.2);
      }
    }
  }

  return { setData, resize, render, getStrikeY: () => yStrike, getCenterX: () => vx, getStrikeHalfW: () => bottomHalfW };
}
