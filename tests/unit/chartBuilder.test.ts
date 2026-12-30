import { describe, expect, it } from 'vitest';
import { parseOsu } from '../../src/core/osuParser';
import type { BuilderNote, LaneIndex } from '../../src/builder/builderTypes';
import {
  computeLocalRating,
  exportNotesToOsu,
  generateStarterPattern,
  snapTimeToGrid,
} from '../../src/builder/osuBuilderExport';

describe('Keyfall 4K Chart Builder', () => {
  it('exports tap notes and Long Notes cleanly and round-trips through parseOsu', () => {
    const notes: BuilderNote[] = [
      { id: 'n1', lane: 0, timeMs: 1000, endTimeMs: null },
      { id: 'n2', lane: 1, timeMs: 1500, endTimeMs: 2250 },
      { id: 'n3', lane: 2, timeMs: 2500, endTimeMs: null },
      { id: 'n4', lane: 3, timeMs: 3000, endTimeMs: 3600 },
    ];
    const osuText = exportNotesToOsu(notes, {
      title: 'Neon Horizon', artist: 'Keyfall Audio', version: 'Custom 4K', bpm: 120, offsetMs: 0, od: 8, hp: 6,
    });

    expect(osuText).toContain('osu file format v14');
    expect(osuText).toContain('Mode: 3');
    expect(osuText).toContain('64,192,1000,1,0,0:0:0:0:');
    expect(osuText).toContain('192,192,1500,128,0,2250:0:0:0:0:');
    expect(osuText).toContain('320,192,2500,1,0,0:0:0:0:');
    expect(osuText).toContain('448,192,3000,128,0,3600:0:0:0:0:');

    const parsed = parseOsu(osuText);
    expect(parsed.mode).toBe('mania');
    expect(parsed.cs).toBe(4);
    expect(parsed.bpm).toBe(120);
    expect(parsed.title).toBe('Neon Horizon');
    expect(parsed.artist).toBe('Keyfall Audio');
    expect(parsed.version).toBe('Custom 4K');
    expect(parsed.maniaNotes).toHaveLength(4);
    expect(parsed.maniaNotes.map((n) => n.lane)).toEqual([0, 1, 2, 3]);
    expect(parsed.maniaNotes.map((n) => n.timeMs)).toEqual([1000, 1500, 2500, 3000]);
    expect(parsed.maniaNotes.map((n) => n.endTimeMs)).toEqual([null, 2250, null, 3600]);
  });

  it('crushes 1-lane jack spam, short quad walls, and empty-middle exploits while rewarding musical patterns', () => {
    const jackSpam: BuilderNote[] = Array.from({ length: 180 }, (_, i) => ({
      id: `j-${i}`, lane: 0 as LaneIndex, timeMs: 1000 + i * 70, endTimeMs: null,
    }));
    const rJacks = computeLocalRating(jackSpam, 90_000);

    const quadWall: BuilderNote[] = [];
    for (let i = 0; i < 25; i++) {
      for (const lane of [0, 1, 2, 3] as LaneIndex[]) {
        quadWall.push({ id: `q-${i}-${lane}`, lane, timeMs: 1000 + i * 120, endTimeMs: null });
      }
    }
    const rQuad = computeLocalRating(quadWall, 90_000);

    const emptyMid: BuilderNote[] = [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `e1-${i}`, lane: (i % 4) as LaneIndex, timeMs: 1000 + i * 250, endTimeMs: null })),
      ...Array.from({ length: 12 }, (_, i) => ({ id: `e2-${i}`, lane: (i % 4) as LaneIndex, timeMs: 82_000 + i * 250, endTimeMs: null })),
    ];
    const rEmpty = computeLocalRating(emptyMid, 90_000);

    const honest: BuilderNote[] = [];
    const laneSeq: LaneIndex[] = [0, 2, 1, 3, 2, 0, 3, 1];
    const stepSeq = [469, 469, 234, 235, 703, 469, 352];
    for (let t = 1000, step = 0; t < 86_000; step += 1) {
      const lane = laneSeq[step % laneSeq.length];
      honest.push({ id: `h-${step}`, lane, timeMs: t, endTimeMs: null });
      if (step % 9 === 0) honest.push({ id: `hj-${step}`, lane: ((lane + 2) % 4) as LaneIndex, timeMs: t, endTimeMs: null });
      t += stepSeq[step % stepSeq.length];
    }
    const rHonest = computeLocalRating(honest, 90_000);

    for (const exploit of [rJacks, rQuad, rEmpty]) {
      expect(exploit.integrityScore).toBeLessThan(0.35);
      expect(exploit.baseYieldPerMin).toBeLessThan(rHonest.baseYieldPerMin);
      expect(exploit.flags.length).toBeGreaterThanOrEqual(1);
    }
    expect(rHonest.valid).toBe(true);
    expect(rHonest.integrityScore).toBeGreaterThanOrEqual(0.65);
    expect(rHonest.baseYieldPerMin).toBeGreaterThan(rJacks.baseYieldPerMin * 2);
    expect(rHonest.baseYieldPerMin).toBeGreaterThan(rQuad.baseYieldPerMin * 2);
  });

  it('generates a balanced starter pattern with LNs that passes anti-cheese rating and parseOsu', () => {
    const starter = generateStarterPattern(128, 48_000);
    expect(starter.length).toBeGreaterThan(40);
    expect(starter.some((n) => n.endTimeMs !== null)).toBe(true);

    const rating = computeLocalRating(starter, 48_000);
    expect(rating.valid).toBe(true);
    expect(rating.integrityScore).toBeGreaterThanOrEqual(0.65);
    expect(rating.flags).toHaveLength(0);
    expect(rating.baseYieldPerMin).toBeGreaterThan(20);

    const parsed = parseOsu(
      exportNotesToOsu(starter, { title: 'Starter', artist: 'Keyfall', version: 'Custom 4K', bpm: 128 })
    );
    expect(parsed.maniaNotes).toHaveLength(starter.length);
  });

  it('rejects charts with fewer than 4 notes and snaps times accurately to beat divisors', () => {
    const tiny = computeLocalRating([{ id: 'a', lane: 0, timeMs: 500, endTimeMs: null }], 30_000);
    expect(tiny.valid).toBe(false);
    expect(tiny.baseYieldPerMin).toBe(0);

    expect(snapTimeToGrid(1010, 120, 1)).toBe(1000);
    expect(snapTimeToGrid(1240, 120, 2)).toBe(1250);
    expect(snapTimeToGrid(1130, 120, 4)).toBe(1125);
    expect(snapTimeToGrid(1060, 120, 8)).toBe(1063);
  });
});
