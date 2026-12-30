import { describe, expect, it } from 'vitest';
import { ManiaEngine } from '../../src/core/maniaEngine';
import { TimingStatsAccumulator, computeTimingStats } from '../../src/core/scoring';
import { DEFAULT_MODS, type ManiaNote, type ParsedBeatmap } from '../../src/types/beatmap';
import type { HitEvent } from '../../src/types/replay';

function make5kBeatmap(): ParsedBeatmap {
  const maniaNotes: ManiaNote[] = [];
  let t = 500;
  for (let i = 0; i < 5000; i++) {
    const isLn = i % 10 === 0;
    maniaNotes.push({
      id: i,
      lane: i % 4,
      timeMs: t,
      endTimeMs: isLn ? t + 120 : null,
      hitSound: { normal: true, whistle: false, finish: false, clap: false },
      sampleSet: 1,
      volume: 80,
    });
    t += 40;
  }
  return {
    formatVersion: 14,
    mode: 'mania',
    audioFilename: 'perf.mp3',
    previewTimeMs: 0,
    title: 'Perf 5000',
    titleUnicode: 'Perf 5000',
    artist: 'Keyfall',
    artistUnicode: 'Keyfall',
    creator: 'Test',
    version: '4K Stress',
    source: '',
    tags: [],
    beatmapId: 999999,
    hp: 5,
    cs: 4,
    od: 7,
    ar: 8,
    sliderMultiplier: 1.4,
    sliderTickRate: 1,
    timingPoints: [],
    maniaNotes,
    stdObjects: [],
    lengthMs: t + 500,
    bpm: 180,
    comboColors: [],
  };
}

describe('200 FPS engine & Welford timing stats', () => {
  it('matches computeTimingStats exactly across edge cases and jittered hits', () => {
    const acc = new TimingStatsAccumulator();
    expect(acc.getUnstableRate()).toBe(0);
    expect(acc.getMeanErrorMs()).toBe(0);

    const events: HitEvent[] = [
      { noteId: 0, lane: 0, targetTimeMs: 100, hitTimeMs: 100, errorMs: 0, judgment: 'MAX' },
      { noteId: 1, lane: 1, targetTimeMs: 200, hitTimeMs: 212.5, errorMs: 12.5, judgment: '300' },
      { noteId: 2, lane: 2, targetTimeMs: 300, hitTimeMs: 291.75, errorMs: -8.25, judgment: '300' },
      { noteId: 3, lane: 3, targetTimeMs: 400, hitTimeMs: 550, errorMs: 150, judgment: 'MISS' },
      { noteId: 4, lane: 0, targetTimeMs: 500, hitTimeMs: 523.4, errorMs: 23.4, judgment: '200' },
      { noteId: 5, lane: 1, targetTimeMs: 600, hitTimeMs: 571.1, errorMs: -28.9, judgment: '100' },
    ];
    for (const ev of events) {
      if (ev.judgment !== 'MISS') acc.push(ev.errorMs);
    }

    const expected = computeTimingStats(events);
    expect(acc.getUnstableRate()).toBe(expected.unstableRate);
    expect(acc.getMeanErrorMs()).toBe(expected.meanErrorMs);

    // Larger pseudo-random stream parity
    acc.reset();
    const big: HitEvent[] = [];
    let seed = 1337;
    for (let i = 0; i < 4000; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const err = ((seed / 0xffffffff) - 0.5) * 90;
      const judgment = i % 17 === 0 ? 'MISS' : '300';
      big.push({ noteId: i, lane: i % 4, targetTimeMs: i * 50, hitTimeMs: i * 50 + err, errorMs: err, judgment });
      if (judgment !== 'MISS') acc.push(err);
    }
    const bigExpected = computeTimingStats(big);
    expect(acc.getUnstableRate()).toBe(bigExpected.unstableRate);
    expect(acc.getMeanErrorMs()).toBe(bigExpected.meanErrorMs);
  });

  it('runs 2,000 consecutive 200 FPS ticks on a 5,000-note chart under 0.25ms/tick', () => {
    const engine = new ManiaEngine(make5kBeatmap(), { ...DEFAULT_MODS, auto: true });
    // Warm up JIT slightly before measuring
    for (let i = 0; i < 20; i++) {
      engine.update(i * 5);
      engine.getFastSnapshot();
    }

    const t0 = performance.now();
    const ticks = 2000;
    let lastSnap = engine.getFastSnapshot();
    for (let i = 0; i < ticks; i++) {
      const nowMs = 500 + i * 5;
      engine.update(nowMs);
      lastSnap = engine.getFastSnapshot();
    }
    const elapsedMs = performance.now() - t0;
    const meanMs = elapsedMs / ticks;

    expect(lastSnap.combo).toBeGreaterThan(200);
    expect(engine.getRenderStartIndex()).toBeGreaterThan(100);
    expect(meanMs).toBeLessThan(0.25);
    // Log observed timing for benchmark reporting
    console.info(`[perf200fps] 2000 ticks x 5ms (5000 notes, auto): total=${elapsedMs.toFixed(2)}ms mean=${meanMs.toFixed(4)}ms/tick combo=${lastSnap.combo} renderStart=${engine.getRenderStartIndex()}`);
  });
});
