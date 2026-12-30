import { describe, expect, it } from 'vitest';
import {
  buildPreviewOutroResult,
  classifyAccomplishment,
  type AccomplishmentTier,
} from '../../src/core/accomplishment';
import { HitsoundEngine } from '../../src/audio/hitsoundEngine';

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
  });

  it('classifies full-combo-s, full-combo, clear-high, clear-pass, and failed', () => {
    expect(classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 98.1, grade: 'S',
      judgments: { ...ZERO_J, MAX: 100, '300': 15, '200': 5 },
    }).tier).toBe('full-combo-s');

    expect(classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 94.0, grade: 'A',
      judgments: { ...ZERO_J, MAX: 70, '300': 30, '200': 15, '100': 5 },
    }).tier).toBe('full-combo');

    expect(classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 92.0, grade: 'A',
      judgments: { ...ZERO_J, MAX: 80, '300': 25, '200': 10, MISS: 5 },
    }).tier).toBe('clear-high');

    expect(classifyAccomplishment({
      mode: 'mania', passed: true, failed: false, accuracy: 78.5, grade: 'C',
      judgments: { ...ZERO_J, MAX: 40, '300': 30, '200': 20, '100': 15, MISS: 15 },
    }).tier).toBe('clear-pass');

    const fail = classifyAccomplishment({
      mode: 'mania', passed: false, failed: true, accuracy: 100, grade: 'D',
      judgments: { ...ZERO_J, MAX: 50 },
    });
    expect(fail.tier).toBe('failed');
    expect(fail.headline).toBe('TRACK LOST');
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
