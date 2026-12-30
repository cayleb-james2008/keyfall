import { describe, expect, it, vi } from 'vitest';
import { computeDifficultyStats } from '../../src/core/difficultyStats';
import { buildSliderPath, pointAtProgress } from '../../src/core/sliderPath';
import { DEFAULT_STD_KEYBINDS, StdEngine } from '../../src/core/stdEngine';
import { DEFAULT_MODS, type ParsedBeatmap, type Vec2 } from '../../src/types/beatmap';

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

  it('plays circle, slider ticks, and spinner smoothly in Auto mode', () => {
    const onSliderTick = vi.fn();
    const onSpinnerComplete = vi.fn();
    const engine = new StdEngine(makeStdMap(), { ...DEFAULT_MODS, auto: true }, {
      callbacks: { onSliderTick, onSpinnerComplete },
    });

    for (let t = 0; t <= 3600; t += 20) {
      engine.update(t);
    }

    const snap = engine.getSnapshot();
    expect(snap.judgments['300']).toBe(3);
    expect(snap.accuracy).toBe(100);
    expect(snap.grade).toBe('SS');
    expect(snap.maxCombo).toBe(4); // circle + slider tick + slider end + spinner
    expect(snap.score).toBe(1000000);
    expect(onSliderTick).toHaveBeenCalledTimes(1);
    expect(onSpinnerComplete).toHaveBeenCalledTimes(1);
  });

  it('uses KeyW/KeyE defaults, tracks press counts/KPS, and supports mouse + custom keybinds', () => {
    expect(DEFAULT_STD_KEYBINDS).toEqual(['KeyW', 'KeyE']);
    const onJudgment = vi.fn();
    const engine = new StdEngine(makeStdMap(), { ...DEFAULT_MODS }, { callbacks: { onJudgment } });

    engine.handlePointerMove(200, 180, 500);
    expect(engine.handleClickDown('KeyW', 500)).toBe('300');
    let snap = engine.getSnapshot();
    expect(snap.lanePressed).toEqual([true, false, false, false]);
    expect(snap.lanePressCounts).toEqual([1, 0, 0, 0]);
    expect(snap.kps).toBe(1);

    const judged = onJudgment.mock.calls[0]?.[0] as { x?: number; y?: number };
    expect(judged.x).toBe(200);
    expect(judged.y).toBe(180);

    engine.handleClickDown('KeyE', 600);
    snap = engine.getSnapshot();
    expect(snap.lanePressed).toEqual([true, true, false, false]);
    expect(snap.lanePressCounts).toEqual([1, 1, 0, 0]);
    expect(snap.kps).toBe(2);

    engine.handleClickUp('KeyW', 620);
    engine.handleClickUp('KeyE', 640);
    engine.handleClickDown('mouse-0', 700);
    snap = engine.getSnapshot();
    expect(snap.lanePressed[0]).toBe(true);
    expect(snap.lanePressCounts[0]).toBe(2);
    expect(snap.kps).toBe(3);

    const custom = new StdEngine(makeStdMap(), { ...DEFAULT_MODS }, { stdKeybinds: ['KeyZ', 'KeyX'] });
    custom.handleClickDown('KeyZ', 100);
    expect(custom.getSnapshot().lanePressed).toEqual([true, false, false, false]);
    expect(custom.getSnapshot().lanePressCounts).toEqual([1, 0, 0, 0]);
  });

  it('judges tracked slider ticks, exposes isTrackingSlider(), and breaks combo when missed', () => {
    const map = makeStdMap();
    const tickHits: Vec2[] = [];
    const trackedEngine = new StdEngine(map, { ...DEFAULT_MODS }, {
      callbacks: { onSliderTick: (pos) => tickHits.push(pos) },
    });

    trackedEngine.handlePointerMove(100, 100, 1000);
    expect(trackedEngine.handleClickDown('KeyW', 1000)).toBe('300');
    const slider = map.stdObjects[1];
    if (slider.kind !== 'slider') throw new Error('expected slider');

    for (let t = 1020; t <= 1820; t += 20) {
      const ball = trackedEngine.getSliderBallPosition(slider, Math.min(t, slider.endTimeMs));
      trackedEngine.handlePointerMove(ball.x, ball.y, t);
      trackedEngine.update(t);
      if (t === 1400) expect(trackedEngine.isTrackingSlider()).toBe(true);
    }
    expect(tickHits).toHaveLength(1);
    expect(trackedEngine.getSnapshot().combo).toBe(2); // 1 tick + 1 slider end
    expect(trackedEngine.getSnapshot().judgments['300']).toBe(1);

    const onComboBreak = vi.fn();
    const missedTickEngine = new StdEngine(map, { ...DEFAULT_MODS }, { callbacks: { onComboBreak } });
    missedTickEngine.handlePointerMove(200, 180, 500);
    missedTickEngine.handleClickDown('KeyW', 500);
    missedTickEngine.handleClickUp('KeyW', 520);
    missedTickEngine.handlePointerMove(100, 100, 1000);
    missedTickEngine.handleClickDown('KeyE', 1000);
    missedTickEngine.handleClickUp('KeyE', 1040);
    missedTickEngine.handlePointerMove(480, 350, 1400);
    missedTickEngine.update(1400);
    expect(missedTickEngine.isTrackingSlider()).toBe(false);
    expect(onComboBreak).toHaveBeenCalledTimes(1);
    expect(missedTickEngine.getSnapshot().combo).toBe(0);
  });

  it('exposes live spinner state and fires onSpinnerComplete once upon reaching required rotation', () => {
    const onSpinnerComplete = vi.fn();
    const engine = new StdEngine(makeStdMap(), { ...DEFAULT_MODS }, { callbacks: { onSpinnerComplete } });

    expect(engine.getActiveSpinnerState()).toBeNull();
    engine.handlePointerMove(256 + 90, 192, 2200);
    engine.handleClickDown('KeyW', 2200);

    let peakRpm = 0;
    let peakProgress = 0;
    for (let t = 2200; t <= 3180; t += 20) {
      const ang = (t - 2200) * 0.03;
      engine.handlePointerMove(256 + Math.cos(ang) * 90, 192 + Math.sin(ang) * 90, t);
      engine.update(t);
      const st = engine.getActiveSpinnerState();
      if (st) {
        peakRpm = Math.max(peakRpm, st.rpm);
        peakProgress = Math.max(peakProgress, st.progress);
      }
    }
    expect(peakRpm).toBeGreaterThan(100);
    expect(peakProgress).toBe(1);
    expect(onSpinnerComplete).toHaveBeenCalledTimes(1);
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
