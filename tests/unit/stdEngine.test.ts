import { describe, expect, it } from 'vitest';
import { computeDifficultyStats } from '../../src/core/difficultyStats';
import { buildSliderPath, pointAtProgress } from '../../src/core/sliderPath';
import { StdEngine } from '../../src/core/stdEngine';
import { DEFAULT_MODS, type ParsedBeatmap } from '../../src/types/beatmap';

function makeStdMap(): ParsedBeatmap {
  const path = buildSliderPath('P', [{ x: 100, y: 100 }, { x: 180, y: 60 }, { x: 260, y: 100 }], 180);
  return {
    formatVersion: 14,
    mode: 'std',
    audioFilename: 'audio.ogg',
    previewTimeMs: 0,
    title: 'Std Unit Test',
    titleUnicode: 'Std Unit Test',
    artist: 'Tester',
    artistUnicode: 'Tester',
    creator: 'Keyfall',
    version: 'Normal',
    source: '',
    tags: [],
    beatmapId: 2,
    hp: 5,
    cs: 4,
    od: 7,
    ar: 8,
    sliderMultiplier: 1.4,
    sliderTickRate: 1,
    timingPoints: [],
    maniaNotes: [],
    stdObjects: [
      {
        kind: 'circle',
        id: 0,
        x: 200,
        y: 180,
        timeMs: 500,
        newCombo: true,
        comboIndex: 0,
        comboNumber: 1,
        hitSound: { normal: true, whistle: false, finish: false, clap: false },
      },
      {
        kind: 'slider',
        id: 1,
        x: 100,
        y: 100,
        timeMs: 1000,
        endTimeMs: 1800,
        newCombo: false,
        comboIndex: 0,
        comboNumber: 2,
        curveType: 'P',
        controlPoints: [{ x: 100, y: 100 }, { x: 180, y: 60 }, { x: 260, y: 100 }],
        sampledPath: path.points,
        pathLengths: path.lengths,
        totalLength: path.totalLength,
        slides: 1,
        pixelLength: 180,
        durationMs: 800,
        tickTimesMs: [1400],
        hitSound: { normal: true, whistle: false, finish: false, clap: false },
      },
      {
        kind: 'spinner',
        id: 2,
        x: 256,
        y: 192,
        timeMs: 2200,
        endTimeMs: 3200,
        newCombo: true,
        comboIndex: 1,
        comboNumber: 1,
        hitSound: { normal: true, whistle: false, finish: false, clap: false },
      },
    ],
    lengthMs: 3200,
    bpm: 120,
    comboColors: ['#38BDF8', '#F59E0B'],
  };
}

describe('StdEngine, SliderPath & DifficultyStats', () => {
  it('samples Bezier and Perfect 3-point arcs accurately', () => {
    const arc = buildSliderPath('P', [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }], 150);
    expect(arc.points.length).toBeGreaterThan(8);
    const mid = pointAtProgress(arc, 0.5);
    expect(mid.y).toBeGreaterThan(20);

    const bez = buildSliderPath('B', [{ x: 0, y: 0 }, { x: 40, y: 80 }, { x: 80, y: 80 }, { x: 120, y: 0 }], 160);
    expect(bez.points.length).toBeGreaterThan(8);
    expect(bez.totalLength).toBeGreaterThan(100);
  });

  it('plays circle, slider, and spinner smoothly in Auto mode', () => {
    const map = makeStdMap();
    const engine = new StdEngine(map, { ...DEFAULT_MODS, auto: true });

    for (let t = 0; t <= 3600; t += 20) {
      engine.update(t);
    }

    const snap = engine.getSnapshot();
    expect(snap.judgments['300']).toBe(3);
    expect(snap.accuracy).toBe(100);
    expect(snap.grade).toBe('SS');
    expect(snap.maxCombo).toBe(3);
  });

  it('computes 40-bin NPS histogram and object counts', () => {
    const stats = computeDifficultyStats(makeStdMap());
    expect(stats.bins).toHaveLength(40);
    expect(stats.objectCount).toBe(3);
    expect(stats.riceCount).toBe(1);
    expect(stats.sliderCount).toBe(1);
    expect(stats.spinnerCount).toBe(1);
    expect(stats.peakNps).toBeGreaterThan(0);
  });

  it('reports score 0 and SS grade when zero std objects are judged', () => {
    const engine = new StdEngine(makeStdMap(), { ...DEFAULT_MODS });
    const snap = engine.getSnapshot();
    expect(snap.score).toBe(0);
    expect(snap.accuracy).toBe(100);
    expect(snap.grade).toBe('SS');
  });
});
