import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYBINDS, ManiaEngine, judgeManiaOffset, maniaWindowsForOd } from '../../src/core/maniaEngine';
import { ReplayPlayer, exportReplayJson, importReplayJson } from '../../src/core/replayCodec';
import { computeTimingStats } from '../../src/core/scoring';
import { DEFAULT_MODS, type ParsedBeatmap } from '../../src/types/beatmap';

function makeManiaMap(notes: Array<{ lane: number; timeMs: number; endTimeMs?: number | null }>): ParsedBeatmap {
  return {
    formatVersion: 14,
    mode: 'mania',
    audioFilename: 'audio.ogg',
    previewTimeMs: 0,
    title: 'Unit Test',
    titleUnicode: 'Unit Test',
    artist: 'Tester',
    artistUnicode: 'Tester',
    creator: 'Keyfall',
    version: '4K Test',
    source: '',
    tags: [],
    beatmapId: 1,
    hp: 5,
    cs: 4,
    od: 8,
    ar: 8,
    sliderMultiplier: 1.4,
    sliderTickRate: 1,
    timingPoints: [],
    maniaNotes: notes.map((n, id) => ({
      id,
      lane: n.lane,
      timeMs: n.timeMs,
      endTimeMs: n.endTimeMs ?? null,
      hitSound: { normal: true, whistle: false, finish: false, clap: false },
      sampleSet: 1,
      volume: 100,
    })),
    stdObjects: [],
    lengthMs: 3000,
    bpm: 120,
    comboColors: ['#38BDF8'],
  };
}

describe('ManiaEngine', () => {
  it('uses DFJK default keybinds and OD-scaled judgment windows', () => {
    expect(DEFAULT_KEYBINDS).toEqual(['KeyD', 'KeyF', 'KeyJ', 'KeyK']);
    const w8 = maniaWindowsForOd(8);
    expect(w8.max).toBe(16);
    expect(w8.w300).toBe(40);
    expect(judgeManiaOffset(10, w8)).toBe('MAX');
    expect(judgeManiaOffset(30, w8)).toBe('300');
    expect(judgeManiaOffset(60, w8)).toBe('200');
    expect(judgeManiaOffset(95, w8)).toBe('100');
    expect(judgeManiaOffset(120, w8)).toBe('50');
    expect(judgeManiaOffset(150, w8)).toBe('MISS');
  });

  it('judges rice taps and LN head + hold-drop + tail release accurately', () => {
    const map = makeManiaMap([
      { lane: 0, timeMs: 1000 },
      { lane: 1, timeMs: 1500, endTimeMs: 2000 },
    ]);
    const engine = new ManiaEngine(map, { ...DEFAULT_MODS });

    expect(engine.handleLaneDown(0, 1005)).toBe('MAX');
    engine.handleLaneUp(0, 1050);

    expect(engine.handleLaneDown(1, 1510)).toBe('MAX');
    expect(engine.handleLaneUp(1, 2008)).toBe('MAX');

    const snap = engine.getSnapshot();
    expect(snap.combo).toBe(3);
    expect(snap.judgments.MAX).toBe(3);
    expect(snap.accuracy).toBe(100);
    expect(snap.grade).toBe('SS');
  });

  it('applies Mirror mod and Auto 100% SS deterministically', () => {
    const map = makeManiaMap([
      { lane: 0, timeMs: 500 },
      { lane: 1, timeMs: 750 },
      { lane: 2, timeMs: 1000, endTimeMs: 1400 },
      { lane: 3, timeMs: 1800 },
    ]);

    const mirrored = new ManiaEngine(map, { ...DEFAULT_MODS, mirror: true });
    expect(mirrored.notes.map((n) => n.note.lane)).toEqual([3, 2, 1, 0]);

    const auto = new ManiaEngine(map, { ...DEFAULT_MODS, auto: true });
    auto.update(2500);
    const snap = auto.getSnapshot();
    expect(snap.accuracy).toBe(100);
    expect(snap.grade).toBe('SS');
    expect(snap.score).toBe(1000000);
    expect(snap.unstableRate).toBe(0);
  });

  it('computes unstable rate and round-trips replay JSON deterministically', () => {
    const map = makeManiaMap([
      { lane: 0, timeMs: 500 },
      { lane: 1, timeMs: 1000 },
    ]);
    const engine = new ManiaEngine(map, { ...DEFAULT_MODS });
    engine.handleLaneDown(0, 490); // -10ms
    engine.handleLaneUp(0, 520);
    engine.handleLaneDown(1, 1010); // +10ms
    engine.handleLaneUp(1, 1040);

    const stats = computeTimingStats(engine.buildResult().hitEvents);
    expect(stats.meanErrorMs).toBe(0);
    expect(stats.unstableRate).toBeCloseTo(100, 1); // 10 * stdev([-10, +10]) = 100

    const json = exportReplayJson(engine.buildResult().replay);
    const replayed = importReplayJson(json);
    const player = new ReplayPlayer(replayed);
    const batch = player.drainUntil(1100);
    expect(batch).toHaveLength(4);
    expect(batch[0].type).toBe('keydown');
    expect(batch[0].timeMs).toBe(490);
  });

  it('reports score 0 and SS grade when zero notes are judged', () => {
    const map = makeManiaMap([{ lane: 0, timeMs: 3585 }]);
    const engine = new ManiaEngine(map, { ...DEFAULT_MODS });
    const snap = engine.getSnapshot();
    expect(snap.score).toBe(0);
    expect(snap.accuracy).toBe(100);
    expect(snap.grade).toBe('SS');
  });

  it('hits real chord and LN timestamps around 3585ms in Auto mode', () => {
    const map = makeManiaMap([
      { lane: 0, timeMs: 3585 },
      { lane: 1, timeMs: 3585 },
      { lane: 3, timeMs: 3585 },
      { lane: 2, timeMs: 3805 },
      { lane: 1, timeMs: 4026 },
      { lane: 2, timeMs: 4688, endTimeMs: 4909 },
    ]);
    const engine = new ManiaEngine(map, { ...DEFAULT_MODS, auto: true });
    for (let t = 0; t <= 5530; t += 16) {
      engine.update(t);
    }
    const snap = engine.getSnapshot();
    expect(snap.judgments.MAX).toBe(7); // 5 rice + 1 LN head + 1 LN tail
    expect(snap.judgments.MISS).toBe(0);
    expect(snap.combo).toBe(7);
    expect(snap.accuracy).toBe(100);
    expect(snap.score).toBe(1000000);
    expect(snap.grade).toBe('SS');
  });

  it('holds Auto tap key flash for 55ms and cleanly hits rapid same-lane jacks', () => {
    const map = makeManiaMap([
      { lane: 0, timeMs: 1000 },
      { lane: 1, timeMs: 1200 },
      { lane: 1, timeMs: 1235 },
    ]);
    const engine = new ManiaEngine(map, { ...DEFAULT_MODS, auto: true });

    engine.update(1000);
    expect(engine.getSnapshot().lanePressed[0]).toBe(true);
    engine.update(1040);
    expect(engine.getSnapshot().lanePressed[0]).toBe(true);
    engine.update(1055);
    expect(engine.getSnapshot().lanePressed[0]).toBe(false);

    engine.update(1200);
    expect(engine.getSnapshot().lanePressed[1]).toBe(true);
    engine.update(1235);
    expect(engine.getSnapshot().lanePressed[1]).toBe(true);
    expect(engine.getSnapshot().judgments.MAX).toBe(3);
    engine.update(1290);
    expect(engine.getSnapshot().lanePressed[1]).toBe(false);
  });
});
