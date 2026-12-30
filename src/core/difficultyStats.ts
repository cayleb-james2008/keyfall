import type { DifficultyStats, ParsedBeatmap } from '../types/beatmap';

const BIN_COUNT = 40;

export function computeDifficultyStats(beatmap: ParsedBeatmap): DifficultyStats {
  const bins = new Array<number>(BIN_COUNT).fill(0);
  const lengthMs = Math.max(1000, beatmap.lengthMs || 1000);
  const binDurSec = lengthMs / BIN_COUNT / 1000;

  let riceCount = 0;
  let lnCount = 0;
  let sliderCount = 0;
  let spinnerCount = 0;
  let objectCount = 0;

  if (beatmap.mode === 'mania') {
    objectCount = beatmap.maniaNotes.length;
    for (const n of beatmap.maniaNotes) {
      if (n.endTimeMs !== null && n.endTimeMs > n.timeMs) lnCount += 1;
      else riceCount += 1;
      const idx = Math.max(0, Math.min(BIN_COUNT - 1, Math.floor((n.timeMs / lengthMs) * BIN_COUNT)));
      bins[idx] += 1;
    }
  } else {
    objectCount = beatmap.stdObjects.length;
    for (const o of beatmap.stdObjects) {
      if (o.kind === 'circle') riceCount += 1;
      else if (o.kind === 'slider') sliderCount += 1;
      else spinnerCount += 1;
      const idx = Math.max(0, Math.min(BIN_COUNT - 1, Math.floor((o.timeMs / lengthMs) * BIN_COUNT)));
      bins[idx] += 1;
    }
  }

  const npsBins = bins.map((count) => Math.round((count / binDurSec) * 100) / 100);
  const peakNps = npsBins.reduce((a, b) => Math.max(a, b), 0);
  const avgNps = Math.round((objectCount / (lengthMs / 1000)) * 100) / 100;
  const lnPercent = objectCount > 0 ? Math.round((lnCount / objectCount) * 1000) / 10 : 0;

  return {
    bins: npsBins,
    peakNps,
    avgNps,
    objectCount,
    riceCount,
    lnCount,
    lnPercent,
    sliderCount,
    spinnerCount,
    lengthMs,
  };
}
