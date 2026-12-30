import type { StageFrameContext } from './sceneTypes';

const BAND_COUNT = 52;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface SpectrumCurtainRenderer {
  render(
    ctx: CanvasRenderingContext2D,
    frame: StageFrameContext,
    horizonY: number,
    centerX: number,
    highwayHalfW: number,
    maniaWeight: number,
  ): void;
}

/**
 * Whisper-fine hair-thin stereo acoustic frequency curtain driven by live Web Audio FFT.
 * Mirrors symmetrically along the lower horizon with electric vermilion (#FF3D2E)
 * transient highlights and enhanced kinetic pulse in osu! Standard mode. Zero rAF GC.
 */
export function createSpectrumCurtain(): SpectrumCurtainRenderer {
  const levels = new Float32Array(BAND_COUNT);
  const prevLevels = new Float32Array(BAND_COUNT);
  const transients = new Float32Array(BAND_COUNT);
  const peaks = new Float32Array(BAND_COUNT);
  const peakVel = new Float32Array(BAND_COUNT);
  const binIndex = new Uint8Array(BAND_COUNT);

  for (let i = 0; i < BAND_COUNT; i++) {
    const u = i / (BAND_COUNT - 1);
    binIndex[i] = Math.min(92, Math.max(1, Math.round(1 + Math.pow(u, 1.65) * 80)));
  }

  function render(
    ctx: CanvasRenderingContext2D,
    frame: StageFrameContext,
    horizonY: number,
    centerX: number,
    highwayHalfW: number,
    maniaWeight: number,
  ): void {
    const { width, height, dt, elapsedSec, audio, beatPulse, beatPhase, localDensity, reduceMotion } = frame;
    const stdBoost = 1 - maniaWeight;
    const maxAmp = clamp(height * (0.12 + stdBoost * 0.068), 48, 178);
    const wingSpan = Math.max(width - centerX, centerX) * 0.96;
    const attack = reduceMotion ? 1 : 1 - Math.exp(-dt * 26);
    const release = reduceMotion ? 1 : 1 - Math.exp(-dt * 9.5);
    const transDecay = reduceMotion ? 0 : Math.exp(-dt * 6.5);

    const bins = audio.bins;
    const live = audio.playing && bins.length >= 96;
    for (let i = 0; i < BAND_COUNT; i++) {
      const u = i / (BAND_COUNT - 1);
      let raw: number;
      if (live) {
        const b = binIndex[i];
        const avg = (bins[b - 1] * 0.25 + bins[b] * 0.5 + bins[b + 1] * 0.25) / 255;
        const tilt = 0.85 + u * 0.52;
        raw = clamp(Math.pow(avg * tilt, 1.08) * (1 + stdBoost * 0.2), 0, 1);
      } else {
        const speed = 2.6 + stdBoost * 1.4;
        const phase = reduceMotion ? 0.8 : elapsedSec * speed;
        const wave1 = Math.sin(u * 10.5 - phase) * 0.5 + 0.5;
        const wave2 = Math.sin(u * 22.0 + phase * 1.55) * 0.5 + 0.5;
        const pulseWave = Math.exp(-Math.pow((u - beatPhase) / 0.14, 2)) * (0.28 + stdBoost * 0.36);
        const env = (0.18 + localDensity * 0.38 + beatPulse * (0.26 + stdBoost * 0.24)) * (1 - u * 0.42);
        raw = clamp(env * (0.4 + 0.36 * wave1 + 0.24 * wave2) + pulseWave, 0.03, 0.96);
      }

      const prev = levels[i];
      prevLevels[i] = prev;
      const next = prev + (raw - prev) * (raw > prev ? attack : release);
      levels[i] = next;

      const flux = next - prev;
      const hitThreshold = live ? 0.07 : 0.065;
      let heat = transients[i] * transDecay;
      if (!reduceMotion && (flux > hitThreshold || (next > 0.62 && beatPulse > 0.58))) {
        heat = Math.max(heat, clamp(flux * 7.2 + next * 0.58, 0.45, 1));
      } else if (reduceMotion && next > 0.45) {
        heat = 0.45;
      }
      transients[i] = heat < 0.01 ? 0 : heat;

      if (next >= peaks[i]) {
        peaks[i] = next;
        peakVel[i] = 0;
      } else if (!reduceMotion) {
        peakVel[i] += dt * 0.56;
        peaks[i] = Math.max(next, peaks[i] - peakVel[i] * dt);
      }
    }

    // 1. Whisper horizon datum hairline
    ctx.strokeStyle = `rgba(244, 242, 237, ${(0.09 + stdBoost * 0.05).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 0.5);
    ctx.lineTo(width, horizonY + 0.5);
    ctx.stroke();

    // 2. Subtle translucent stereo ribbon body under spline in Std mode
    if (stdBoost > 0.05) {
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.11 * stdBoost).toFixed(3)})`;
      for (let dir = -1; dir <= 1; dir += 2) {
        ctx.beginPath();
        ctx.moveTo(centerX, horizonY);
        for (let i = 0; i < BAND_COUNT; i++) {
          const u = i / (BAND_COUNT - 1);
          const offset = (i + 0.5) * (wingSpan / BAND_COUNT);
          const edgeFade = smoothstep(1.0, 0.68, u);
          ctx.lineTo(centerX + dir * offset, horizonY - levels[i] * maxAmp * edgeFade);
        }
        ctx.lineTo(centerX + dir * wingSpan, horizonY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3. Hair-thin mirrored vertical filaments + vermilion transient highlights
    ctx.lineWidth = 1 + stdBoost * 0.35;
    for (let i = 0; i < BAND_COUNT; i++) {
      const u = i / (BAND_COUNT - 1);
      const offset = (i + 0.5) * (wingSpan / BAND_COUNT);
      const edgeFade = smoothstep(1.0, 0.68, u);
      const centerMask =
        maniaWeight > 0.01
          ? 1 - maniaWeight * 0.68 * (1 - smoothstep(highwayHalfW * 0.72, highwayHalfW * 1.12, offset))
          : 1;
      const gain = edgeFade * centerMask;
      if (gain < 0.02) continue;

      const amp = levels[i] * maxAmp * gain;
      const refl = amp * (0.28 + stdBoost * 0.14);
      const heat = transients[i];
      const peakY = horizonY - peaks[i] * maxAmp * gain - 2.5;
      const xl = centerX - offset;
      const xr = centerX + offset;

      const baseAlpha = (0.18 + levels[i] * (0.34 + stdBoost * 0.22)) * gain;
      ctx.strokeStyle =
        heat > 0.2
          ? `rgba(255, 61, 46, ${(Math.min(0.95, baseAlpha + heat * 0.52)).toFixed(3)})`
          : i < 20
            ? `rgba(56, 189, 248, ${(Math.min(0.9, baseAlpha * 1.15)).toFixed(3)})`
            : `rgba(244, 242, 237, ${(Math.min(0.85, baseAlpha)).toFixed(3)})`;

      ctx.beginPath();
      if (xl > 0) { ctx.moveTo(xl, horizonY - amp); ctx.lineTo(xl, horizonY + refl); }
      if (xr < width) { ctx.moveTo(xr, horizonY - amp); ctx.lineTo(xr, horizonY + refl); }
      ctx.stroke();

      if (heat > 0.14 || peaks[i] > 0.28) {
        const tickAlpha = clamp((heat * 0.9 + 0.22) * gain, 0, 0.95);
        ctx.fillStyle = heat > 0.14
          ? `rgba(255, 61, 46, ${tickAlpha.toFixed(3)})`
          : `rgba(244, 242, 237, ${(tickAlpha * 0.5).toFixed(3)})`;
        if (xl > 0) ctx.fillRect(xl - 1.2, peakY, 2.4, 2);
        if (xr < width) ctx.fillRect(xr - 1.2, peakY, 2.4, 2);
      }
    }

    // 4. Continuous hair-thin upper stereo spline ribbon (left & right wings)
    ctx.strokeStyle = `rgba(244, 242, 237, ${(0.28 + stdBoost * 0.20).toFixed(3)})`;
    ctx.lineWidth = 1.15 + stdBoost * 0.35;
    for (let dir = -1; dir <= 1; dir += 2) {
      ctx.beginPath();
      for (let i = 0; i < BAND_COUNT; i++) {
        const u = i / (BAND_COUNT - 1);
        const offset = (i + 0.5) * (wingSpan / BAND_COUNT);
        const edgeFade = smoothstep(1.0, 0.68, u);
        const centerMask =
          maniaWeight > 0.01
            ? 1 - maniaWeight * 0.68 * (1 - smoothstep(highwayHalfW * 0.72, highwayHalfW * 1.12, offset))
            : 1;
        const x = centerX + dir * offset;
        const y = horizonY - levels[i] * maxAmp * edgeFade * centerMask;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  return { render };
}
