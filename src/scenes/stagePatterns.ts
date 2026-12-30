import type { PreviewBeatmapData, PreviewManiaNote, PreviewStdPoint } from './sceneTypes';

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash1(n: number): number {
  let x = Math.imul(n | 0, 374761393);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function lowerBoundByTime<T extends { timeMs: number }>(
  items: readonly T[],
  targetMs: number,
): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].timeMs < targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function ensureSortedByTime<T extends { timeMs: number }>(items: readonly T[]): readonly T[] {
  for (let i = 1; i < items.length; i++) {
    if (items[i].timeMs < items[i - 1].timeMs) {
      return [...items].sort((a, b) => a.timeMs - b.timeMs);
    }
  }
  return items;
}

/** Deterministic beat-locked 4K Mania pattern derived from npsBins + bpm while .osu loads. */
export function buildFallbackManiaNotes(data: PreviewBeatmapData | null): PreviewManiaNote[] {
  const bpm = clamp(data?.bpm || 128, 70, 240);
  const durationMs = clamp(data?.durationMs || 120000, 24000, 360000);
  const bins = data?.npsBins ?? [];
  const peak = Math.max(data?.peakNps || 6, 3);
  const beatMs = 60000 / bpm;
  const stepMs = beatMs * 0.5;
  const notes: PreviewManiaNote[] = [];
  let prevLane = 1;
  let stepIdx = 0;

  for (let t = beatMs; t < durationMs - beatMs; t += stepMs, stepIdx++) {
    const u = t / durationMs;
    const binVal = bins.length > 0 ? bins[Math.min(bins.length - 1, Math.floor(u * bins.length))] : peak * 0.55;
    const density = clamp(binVal / peak, 0.14, 1);
    const isBeat = (stepIdx & 1) === 0;
    const isMeasure = (stepIdx & 7) === 0;
    const r = hash1(stepIdx * 17 + Math.round(bpm * 13));
    if (!isBeat && r > density * 0.82) continue;
    if (isBeat && !isMeasure && r > 0.32 + density * 0.68) continue;

    let lane = Math.floor(hash1(stepIdx * 31 + 7) * 4);
    if (lane === prevLane) lane = (lane + (stepIdx & 1 ? 1 : 3)) & 3;
    prevLane = lane;

    const makeLn = isBeat && density > 0.38 && hash1(stepIdx * 53 + 11) > 0.84;
    const endTimeMs = makeLn ? t + beatMs * (density > 0.7 ? 1 : 1.5) : undefined;
    notes.push({ timeMs: t, lane, endTimeMs });
    if ((isMeasure || density > 0.74) && hash1(stepIdx * 71 + 3) > 0.58) {
      notes.push({ timeMs: t, lane: (lane + 2) & 3 });
    }
  }
  return notes;
}

/** Deterministic musical flow-aim constellation points derived from npsBins + bpm while .osu loads. */
export function buildFallbackStdPoints(data: PreviewBeatmapData | null): PreviewStdPoint[] {
  const bpm = clamp(data?.bpm || 128, 70, 240);
  const durationMs = clamp(data?.durationMs || 120000, 24000, 360000);
  const bins = data?.npsBins ?? [];
  const peak = Math.max(data?.peakNps || 5, 2.5);
  const beatMs = 60000 / bpm;
  const pts: PreviewStdPoint[] = [];
  let angle = 0.4;
  let stepIdx = 0;

  for (let t = beatMs; t < durationMs - beatMs; stepIdx++) {
    const u = t / durationMs;
    const binVal = bins.length > 0 ? bins[Math.min(bins.length - 1, Math.floor(u * bins.length))] : peak * 0.5;
    const density = clamp(binVal / peak, 0.15, 1);
    const radius = 85 + 115 * (0.45 + 0.55 * Math.sin(stepIdx * 0.57));
    angle += density > 0.65 ? 0.92 : 1.48;
    const x = clamp(256 + Math.cos(angle) * radius * 1.15, 56, 456);
    const y = clamp(192 + Math.sin(angle * 1.25) * radius * 0.78, 52, 332);
    pts.push({ timeMs: t, x, y, isSlider: stepIdx % 5 === 3 });
    t += density > 0.68 ? beatMs * 0.5 : beatMs;
  }
  return pts;
}
