import type { BuilderMeta, BuilderNote, BuilderRating, LaneIndex, SnapDivisor } from './builderTypes';

export const MANIA_COL_X: readonly [number, number, number, number] = [64, 192, 320, 448];

const MIN_FULL_YIELD_MS = 25_000;
const MIN_JACK_GAP_MS = 110;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const cleanHeader = (v: string | undefined, fb: string): string => (v ?? '').replace(/[\r\n]+/g, ' ').trim() || fb;

export function snapTimeToGrid(timeMs: number, bpm: number, snapDivisor: SnapDivisor, offsetMs = 0): number {
  const stepMs = 60_000 / Math.max(30, bpm || 120) / snapDivisor;
  return Math.max(0, Math.round(Math.round((timeMs - offsetMs) / stepMs) * stepMs + offsetMs));
}

export function exportNotesToOsu(notes: readonly BuilderNote[], meta: BuilderMeta): string {
  const bpm = clamp(meta.bpm || 120, 30, 400);
  const beatLengthMs = Number((60_000 / bpm).toFixed(6));
  const offsetMs = Math.max(0, Math.round(meta.offsetMs ?? 0));
  const title = cleanHeader(meta.title, 'Untitled'), artist = cleanHeader(meta.artist, 'Unknown');
  const version = cleanHeader(meta.version, 'Custom 4K'), audio = cleanHeader(meta.audioFilename, 'audio.ogg');

  const sorted = notes
    .map((n) => {
      const t = Math.max(0, Math.round(n.timeMs));
      const end = n.endTimeMs !== null && Math.round(n.endTimeMs) > t ? Math.round(n.endTimeMs) : null;
      return { lane: clamp(Math.round(n.lane), 0, 3) as LaneIndex, t, end };
    })
    .sort((a, b) => a.t - b.t || a.lane - b.lane);

  const seen = new Set<string>(), hitLines: string[] = [];
  for (const o of sorted) {
    const k = `${o.lane}:${o.t}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const x = MANIA_COL_X[o.lane];
    hitLines.push(o.end !== null ? `${x},192,${o.t},128,0,${o.end}:0:0:0:0:` : `${x},192,${o.t},1,0,0:0:0:0:`);
  }

  return [
    'osu file format v14', '',
    '[General]', `AudioFilename: ${audio}`, 'AudioLeadIn: 0', `PreviewTime: ${offsetMs}`, 'Mode: 3', '',
    '[Metadata]', `Title:${title}`, `TitleUnicode:${title}`, `Artist:${artist}`, `ArtistUnicode:${artist}`,
    'Creator:Keyfall Builder', `Version:${version}`, 'Source:Keyfall', 'Tags:keyfall custom 4k', 'BeatmapID:0', '',
    '[Difficulty]', `HPDrainRate:${clamp(meta.hp ?? 6, 1, 10)}`, 'CircleSize:4',
    `OverallDifficulty:${clamp(meta.od ?? 7, 1, 10)}`, 'ApproachRate:8', 'SliderMultiplier:1.4', 'SliderTickRate:1', '',
    '[TimingPoints]', `${offsetMs},${beatLengthMs},4,2,0,80,1,0`, '',
    '[HitObjects]', ...hitLines, '',
  ].join('\n');
}

function normalizedEntropy(counts: Iterable<number>, maxBins: number): number {
  let total = 0;
  const vals: number[] = [];
  for (const c of counts) if (c > 0) { vals.push(c); total += c; }
  if (total <= 0 || maxBins <= 1) return 0;
  let ent = 0;
  for (const c of vals) { const p = c / total; ent -= p * Math.log2(p); }
  return clamp(ent / Math.log2(maxBins), 0, 1);
}

export function computeLocalRating(notes: readonly BuilderNote[], durationMs?: number, bpm?: number, offsetMs = 0): BuilderRating {
  const objs = notes
    .map((n) => {
      const t = Math.max(0, Math.round(n.timeMs));
      const end = n.endTimeMs !== null && Math.round(n.endTimeMs) > t ? Math.round(n.endTimeMs) : t;
      return { lane: clamp(Math.round(n.lane), 0, 3), t, end };
    })
    .sort((a, b) => a.t - b.t || a.lane - b.lane);

  const lnCount = objs.reduce((acc, o) => acc + (o.end > o.t ? 1 : 0), 0);
  if (objs.length < 4) {
    return {
      valid: false, mode: 'mania', stars: 0, effectiveStars: 0, objectCount: objs.length, lnCount,
      durationMs: Math.round(durationMs || 0), laneEntropy: 0, intervalDiversity: 0, chordBalance: 0,
      coverageRatio: 0, jackSpamRatio: 1, integrityScore: 0.05, baseYieldPerMin: 0,
      flags: ['Chart needs at least 4 valid notes.'], issues: [], beatErrMs: 0, flamCount: 0, maxConcurrentLns: 0, gatesPassed: false, source: 'local',
    };
  }

  const firstT = objs[0].t, lastT = objs.reduce((mx, o) => Math.max(mx, o.end), firstT);
  const activeSpanMs = Math.max(1, lastT - firstT);
  const totalDurMs = Math.round(durationMs && durationMs > 0 ? durationMs : Math.max(activeSpanMs, 10_000));
  const laneCounts = [0, 0, 0, 0], lastLaneT: Array<number | undefined> = [undefined, undefined, undefined, undefined];
  const byTime = new Map<number, number>();
  let jackHits = 0;

  for (const o of objs) {
    laneCounts[o.lane] += 1;
    if (lastLaneT[o.lane] !== undefined && o.t - lastLaneT[o.lane]! < MIN_JACK_GAP_MS) jackHits += 1;
    lastLaneT[o.lane] = o.t;
    byTime.set(o.t, (byTime.get(o.t) ?? 0) + 1);
  }

  const laneEntropy = normalizedEntropy(laneCounts, 4), jackSpamRatio = jackHits / Math.max(1, objs.length - 1);
  let quadCount = 0, chordCount = 0;
  for (const c of byTime.values()) { if (c >= 4) quadCount += 1; if (c >= 2) chordCount += 1; }
  const nTimes = Math.max(1, byTime.size), quadFrac = quadCount / nTimes, chordFrac = chordCount / nTimes;
  let chordBalance = 1.0;
  if (quadFrac > 0.25) chordBalance -= Math.min(0.75, (quadFrac - 0.25) * 1.1);
  if (chordFrac > 0.65) chordBalance -= Math.min(0.55, (chordFrac - 0.65) * 1.4);
  chordBalance = Math.max(0.1, chordBalance);

  const timesSorted = Array.from(byTime.keys()).sort((a, b) => a - b);
  let intervalDiversity = 0, maxGapMs = activeSpanMs;
  if (timesSorted.length >= 3) {
    const bins = new Map<number, number>();
    maxGapMs = 0;
    for (let i = 1; i < timesSorted.length; i++) {
      const dt = Math.max(1, timesSorted[i] - timesSorted[i - 1]);
      if (dt > maxGapMs) maxGapMs = dt;
      const b = Math.min(40, Math.round(dt / 25));
      bins.set(b, (bins.get(b) ?? 0) + 1);
    }
    intervalDiversity = clamp(normalizedEntropy(bins.values(), 6) * 1.15, 0, 1);
  }

  const gapThreshold = Math.max(12_000, totalDurMs * 0.35);
  const gapPenalty = maxGapMs > gapThreshold ? Math.max(0.22, 1 - maxGapMs / Math.max(1, totalDurMs)) : 1;
  const coverageRatio = clamp(
    Math.min(1, activeSpanMs / Math.max(1, totalDurMs * 0.78)) * Math.min(1, activeSpanMs / MIN_FULL_YIELD_MS) * gapPenalty,
    0, 1
  );

  const flags: string[] = [];
  if (laneEntropy < 0.55) flags.push('Low lane variety (use all 4 lanes DFJK)');
  if (jackSpamRatio > 0.18) flags.push('Uniform jack spam detected (<110ms repeats)');
  if (quadFrac > 0.25 || chordFrac > 0.65) flags.push('Excessive chord/wall density detected');
  if (activeSpanMs < MIN_FULL_YIELD_MS) flags.push('Chart too short for full yield (<25s)');
  if (maxGapMs > gapThreshold) flags.push('Large empty gap in chart middle');
  if (intervalDiversity < 0.25) flags.push('Monotonous uniform note spacing');

  let flamCount = 0;
  for (let i = 1; i < timesSorted.length; i++) if (timesSorted[i] - timesSorted[i - 1] < 75) flamCount += 1;
  const lnSpans = objs.filter((o) => o.end > o.t);
  let maxConcurrentLns = 0;
  for (const s of lnSpans) {
    const c = lnSpans.reduce((acc, o) => acc + (o.t <= s.t && s.t < o.end ? 1 : 0), 0);
    if (c > maxConcurrentLns) maxConcurrentLns = c;
  }
  let beatErrMs = 0;
  if (bpm && bpm > 0) {
    const stepMs = 60_000 / clamp(bpm, 30, 400) / 4;
    const errs = objs.map((o) => Math.abs((o.t - offsetMs) - Math.round((o.t - offsetMs) / stepMs) * stepMs)).sort((a, b) => a - b);
    beatErrMs = round2(errs[Math.floor(errs.length * 0.5)] ?? 0);
  }
  if (flamCount > 0) flags.push(`Micro-flams detected (<75ms): ${flamCount}`);
  if (beatErrMs > 12) flags.push(`Off-beat grid drift: ${beatErrMs.toFixed(1)}ms median`);
  if (maxConcurrentLns > 2) flags.push(`Excessive concurrent LNs (${maxConcurrentLns} > 2)`);
  const gatesPassed = flamCount === 0 && beatErrMs <= 12 && maxConcurrentLns <= 2;

  let integrity =
    (0.22 + 0.78 * laneEntropy) * (0.2 + 0.8 * chordBalance) * (0.25 + 0.75 * coverageRatio) *
    (0.35 + 0.65 * intervalDiversity) * Math.max(0.08, 1 - jackSpamRatio * 1.45);
  if (beatErrMs > 14) integrity *= 0.86;
  if (flamCount > 0) integrity *= 0.88;
  if (jackSpamRatio > 0.3 || (activeSpanMs < 10_000 && chordFrac > 0.5)) integrity = Math.min(integrity, 0.22);
  else if (quadFrac > 0.5) integrity = Math.min(integrity, 0.24);
  integrity = round3(clamp(integrity, 0.05, 1.0));

  let peakNps = 0;
  for (let i = 0, j = 0; i < objs.length; i++) {
    while (objs[i].t - objs[j].t > 1000) j += 1;
    if (i - j + 1 > peakNps) peakNps = i - j + 1;
  }
  const density = (objs.length / Math.max(1, activeSpanMs / 1000)) * 0.65 + peakNps * 0.35;
  const rawStars = round2(clamp(0.25 + Math.pow(Math.max(0, density), 0.78) * 0.36 + (lnCount / objs.length) * 0.25 + chordFrac * 0.2, 0.2, 9.5));
  const effectiveStars = round2(Math.min(rawStars, 9.5) * integrity);
  const baseYieldPerMin = round2(18.0 * (1.0 + Math.pow(effectiveStars, 1.65)) * integrity);

  return {
    valid: true, mode: 'mania', stars: rawStars, effectiveStars, objectCount: objs.length, lnCount,
    durationMs: totalDurMs, laneEntropy: round3(laneEntropy), intervalDiversity: round3(intervalDiversity),
    chordBalance: round3(chordBalance), coverageRatio: round3(coverageRatio), jackSpamRatio: round3(jackSpamRatio),
    integrityScore: integrity, baseYieldPerMin, flags, issues: [], beatErrMs, flamCount, maxConcurrentLns, gatesPassed, source: 'local',
  };
}

export function polishBuilderNotes(notes: readonly BuilderNote[], bpm: number, snapDivisor: SnapDivisor, offsetMs = 0): BuilderNote[] {
  const safeSnap: SnapDivisor = snapDivisor >= 4 ? snapDivisor : 4;
  const snapped = notes.map((n) => {
    const t = snapTimeToGrid(n.timeMs, bpm, safeSnap, offsetMs);
    const e = n.endTimeMs !== null && n.endTimeMs > n.timeMs ? snapTimeToGrid(n.endTimeMs, bpm, safeSnap, offsetMs) : null;
    return { ...n, timeMs: t, endTimeMs: e !== null && e - t >= 220 ? e : null };
  }).sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);

  const out: BuilderNote[] = [];
  const laneFree = [-10_000, -10_000, -10_000, -10_000];
  let activeEnds: number[] = [];
  let lastAcceptedT = -10_000;
  for (const n of snapped) {
    if (n.timeMs > lastAcceptedT && n.timeMs - lastAcceptedT < 75) continue;
    activeEnds = activeEnds.filter((e) => e > n.timeMs);
    if (n.timeMs - laneFree[n.lane] < 140) continue;
    const end = n.endTimeMs !== null && activeEnds.length < 2 ? n.endTimeMs : null;
    if (end !== null) activeEnds.push(end);
    laneFree[n.lane] = end ?? n.timeMs;
    lastAcceptedT = n.timeMs;
    out.push({ ...n, endTimeMs: end });
  }
  return out;
}

export function generateStarterPattern(bpm: number, durationMs: number): BuilderNote[] {
  const beatMs = 60_000 / clamp(bpm || 128, 60, 240);
  const safeDur = Math.max(30_000, durationMs || 45_000);
  const startMs = Math.round(beatMs * 2);
  const endLimitMs = Math.min(safeDur - Math.round(beatMs), startMs + Math.min(90_000, Math.max(30_000, Math.round(safeDur * 0.8))));
  const lanePhrase: readonly LaneIndex[] = [0, 2, 1, 3, 2, 0, 3, 1, 1, 3, 0, 2];
  const stepBeats = [1, 0.5, 0.5, 1, 0.75, 0.75, 0.5, 1.5, 1, 0.5, 1, 1.5];
  const laneFreeAt = [0, 0, 0, 0];
  const out: BuilderNote[] = [];

  for (let t = startMs, step = 0; t < endLimitMs - 200; step += 1) {
    const tMs = Math.round(t);
    let lane = lanePhrase[step % lanePhrase.length];
    if (tMs < laneFreeAt[lane]) {
      const alt = ([0, 1, 2, 3] as LaneIndex[]).find((l) => tMs >= laneFreeAt[l]);
      if (alt === undefined) { t += beatMs * 0.5; continue; }
      lane = alt;
    }
    const isHold = step % 7 === 6 && tMs + beatMs * 1.5 < endLimitMs;
    const endTimeMs = isHold ? Math.round(tMs + beatMs * 1.25) : null;
    out.push({ id: `starter-${step}-${lane}`, lane, timeMs: tMs, endTimeMs });
    laneFreeAt[lane] = (endTimeMs ?? tMs) + 150;
    if (!isHold && step % 6 === 0) {
      const p = ((lane + 2) % 4) as LaneIndex;
      if (tMs >= laneFreeAt[p]) { out.push({ id: `starter-${step}-j-${p}`, lane: p, timeMs: tMs, endTimeMs: null }); laneFreeAt[p] = tMs + 150; }
    }
    t += beatMs * stepBeats[step % stepBeats.length];
  }
  return out.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
}
