import { describe, expect, it } from 'vitest';
import { DuelEngine } from '../../src/core/duelEngine';
import type { ParsedBeatmap } from '../../src/types/beatmap';

function makeBeatmap(noteCount = 80): ParsedBeatmap {
  const maniaNotes = Array.from({ length: noteCount }, (_, i) => ({
    id: i + 1,
    lane: i % 4,
    timeMs: 500 + i * 250,
    endTimeMs: null,
    hitSound: { normal: true, whistle: false, finish: false, clap: false },
    sampleSet: 1,
    volume: 80,
  }));
  return {
    formatVersion: 14, mode: 'mania', audioFilename: 'audio.ogg', previewTimeMs: 0,
    title: 'Test Duel', titleUnicode: 'Test Duel', artist: 'Tester', artistUnicode: 'Tester',
    creator: 'Keyfall', version: '4K Hard', source: '', tags: [], beatmapId: 1,
    hp: 6, cs: 4, od: 7, ar: 8, sliderMultiplier: 1.4, sliderTickRate: 1,
    timingPoints: [], maniaNotes, stdObjects: [], lengthMs: 25000, bpm: 120, comboColors: [],
  };
}

describe('DuelEngine (1v1 Tug-of-War Rival Duel)', () => {
  it('starts at 50/50 dominance and advances deterministic Rival AI hits & combos', () => {
    const engine = new DuelEngine(2, makeBeatmap(80));
    expect(engine.getDuelState().dominance).toBe(50);

    engine.update(5000, 0.016);
    const s = engine.getDuelState();
    expect(s.rivalHitIndex).toBeGreaterThan(10);
    expect(s.rivalScore).toBeGreaterThan(0);
    expect(s.dominance).toBeLessThan(50);
    expect(s.rivalAccuracy).toBeGreaterThan(50);
  });

  it('triggers Clash Window at 10s with 2x player push multiplier and Gold Note bonus', () => {
    const normal = new DuelEngine(1, makeBeatmap(100));
    const normalPush = normal.applyPlayerHit({ judgment: 'MAX', isGold: false });

    const gold = new DuelEngine(1, makeBeatmap(100));
    const goldPush = gold.applyPlayerHit({ judgment: 'MAX', isGold: true });
    expect(goldPush).toBeGreaterThan(normalPush * 2.8);

    const clashEngine = new DuelEngine(1, makeBeatmap(100));
    const ev = clashEngine.update(10_500, 0.016);
    expect(ev.clashStarted).toBe(true);
    expect(clashEngine.getDuelState().clashActive).toBe(true);

    const clashPush = clashEngine.applyPlayerHit({ judgment: 'MAX', isGold: false });
    expect(clashPush).toBeCloseTo(normalPush * 2, 2);
  });

  it('pushes left on player MISS and triggers KO when dominance hits 100', () => {
    const engine = new DuelEngine(1, makeBeatmap(60));
    const afterMiss = engine.applyPlayerHit({ judgment: 'MISS' });
    expect(afterMiss).toBeLessThan(0);
    expect(engine.getDuelState().dominance).toBeLessThan(50);

    for (let i = 0; i < 40 && !engine.getDuelState().rivalBroken; i++) {
      engine.applyPlayerHit({ judgment: 'MAX', isGold: true, chainBonus: 2.0, rivalDmgMult: 1.5, feverMult: 1.6 });
    }
    const final = engine.getDuelState();
    expect(final.dominance).toBe(100);
    expect(final.rivalBroken).toBe(true);
    expect(engine.isDuelWon()).toBe(true);
  });

  it('scales Era Rival push strength from Era 1 through Era 5', () => {
    const e1 = new DuelEngine(1, makeBeatmap(80));
    const e5 = new DuelEngine(5, makeBeatmap(80));
    for (let t = 500; t <= 6000; t += 250) {
      e1.update(t, 0.016);
      e5.update(t, 0.016);
    }
    expect(e5.getDuelState().dominance).toBeLessThan(e1.getDuelState().dominance);
  });
});
