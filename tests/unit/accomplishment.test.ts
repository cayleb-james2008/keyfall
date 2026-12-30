import { describe, expect, it } from 'vitest';
import {
  buildPreviewOutroResult,
  classifyAccomplishment,
  type AccomplishmentTier,
} from '../../src/core/accomplishment';
import { HitsoundEngine } from '../../src/audio/hitsoundEngine';
import {
  getUnlockedTabletIds,
  LORE_TABLETS,
} from '../../src/lore/sovereignLore';

const ALL_TIERS: AccomplishmentTier[] = [
  'all-perfect',
  'full-combo-s',
  'full-combo',
  'clear-high',
  'clear-pass',
  'failed',
];

const ZERO_J = { MAX: 0, '300': 0, '200': 0, '100': 0, '50': 0, MISS: 0 };

describe('classifyAccomplishment', () => {
  it('classifies all-perfect in 4K (MAX only) and std (MAX + 300 only)', () => {
    const k4 = classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 100, grade: 'SS',
      judgments: { ...ZERO_J, MAX: 120 },
    });
    expect(k4.tier).toBe('all-perfect');
    expect(k4.headline).toBe('HYMN PERFECTED');
    expect(k4.stamp).toBe('AP');
    expect(k4.isAce).toBe(true);
    expect(k4.durationMs).toBe(2350);

    const k4With300 = classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 99.5, grade: 'SS',
      judgments: { ...ZERO_J, MAX: 118, '300': 2 },
    });
    expect(k4With300.tier).toBe('full-combo-s');

    const stdAp = classifyAccomplishment({
      mode: 'std', passed: true, failed: false, accuracy: 100, grade: 'SS',
      judgments: { ...ZERO_J, MAX: 80, '300': 40 },
    });
    expect(stdAp.tier).toBe('all-perfect');
    expect(stdAp.headline).toBe('HYMN PERFECTED');
  });

  it('classifies all six Sanctum decree tiers cleanly', () => {
    const pfc = classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 98.1, grade: 'S',
      judgments: { ...ZERO_J, MAX: 100, '300': 15, '200': 5 },
    });
    expect(pfc.tier).toBe('full-combo-s');
    expect(pfc.headline).toBe('UNBROKEN VOW');

    const fc = classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 94.0, grade: 'A',
      judgments: { ...ZERO_J, MAX: 70, '300': 30, '200': 15, '100': 5 },
    });
    expect(fc.tier).toBe('full-combo');
    expect(fc.headline).toBe('CHAIN HELD');

    const high = classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 92.0, grade: 'A',
      judgments: { ...ZERO_J, MAX: 80, '300': 25, '200': 10, MISS: 5 },
    });
    expect(high.tier).toBe('clear-high');
    expect(high.headline).toBe('CHORD ANSWERED');

    const pass = classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 78.5, grade: 'C',
      judgments: { ...ZERO_J, MAX: 40, '300': 30, '200': 20, '100': 15, MISS: 15 },
    });
    expect(pass.tier).toBe('clear-pass');
    expect(pass.headline).toBe('STILL BREATHING');

    const fail = classifyAccomplishment({
      mode: 'mania', passed: false, failed: true, accuracy: 100, grade: 'D',
      judgments: { ...ZERO_J, MAX: 50 },
    });
    expect(fail.tier).toBe('failed');
    expect(fail.headline).toBe('SILENCE CLAIMED');
    expect(fail.isAce).toBe(false);
    expect(fail.durationMs).toBe(1750);
  });

  it('round-trips buildPreviewOutroResult for all 6 tiers', () => {
    for (const tier of ALL_TIERS) {
      const result = buildPreviewOutroResult(tier, 'Test Song', 'Hard');
      expect(result.songTitle).toBe('Test Song');
      expect(result.difficultyName).toBe('Hard');
      expect(result.hitEvents.length).toBeGreaterThan(0);
      expect(classifyAccomplishment(result).tier).toBe(tier);
    }
  });

  it('plays outro stinger safely in node environment without throwing', () => {
    const hs = new HitsoundEngine();
    hs.setVolume(0.8);
    for (const tier of ALL_TIERS) {
      expect(() => hs.playOutroStinger(tier)).not.toThrow();
    }
  });
});

describe('sovereignLore tablets', () => {
  it('defines 8 relic tablets with progressive unlocks', () => {
    expect(LORE_TABLETS.length).toBe(8);
    expect(getUnlockedTabletIds({ totalCleared: 0, hasFcOrS: false, hasSs: false, era: 1 }).size).toBe(4);
    expect(getUnlockedTabletIds({ totalCleared: 1, hasFcOrS: false, hasSs: false, era: 1 }).size).toBe(5);
    expect(getUnlockedTabletIds({ totalCleared: 1, hasFcOrS: true, hasSs: false, era: 1 }).size).toBe(6);
    expect(getUnlockedTabletIds({ totalCleared: 1, hasFcOrS: true, hasSs: true, era: 1 }).size).toBe(7);
    expect(getUnlockedTabletIds({ totalCleared: 1, hasFcOrS: true, hasSs: true, era: 2 }).size).toBe(8);
  });
});
