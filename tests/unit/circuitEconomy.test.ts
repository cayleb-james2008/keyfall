import Decimal from 'break_eternity.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCircuitStore } from '../../src/incremental/circuitStore';
import { CUTSCENES, getCutsceneScript } from '../../src/incremental/cutscenes';
import {
  computePendingCores, formatHz, formatPulse, isGoldSurgeNote, safeDecimal,
} from '../../src/incremental/economyMath';
import { ERAS, UPGRADES, UPGRADE_MAP, axialDistance, getUpgradeCost } from '../../src/incremental/upgrades';
import { resolveEraTrack } from '../../src/incremental/rivalTracks';
import type { SongSummary } from '../../src/types/beatmap';

describe('Keyfall Hex Skill Tree & Circuit Economy', () => {
  beforeEach(() => { useCircuitStore.getState().resetCircuit(); });

  it('defines 12 unique flush axial hex nodes with exact edge distance 1 and plain copy', () => {
    expect(UPGRADES).toHaveLength(12);
    expect([UPGRADE_MAP.pulse_strike.q, UPGRADE_MAP.pulse_strike.r]).toEqual([0, 0]);
    const coords = new Set<string>();
    const banned = /Preamp Gain|Harmonic Bus|Transient Driver|Anechoic/i;
    for (const node of UPGRADES) {
      const key = `${node.q},${node.r}`;
      expect(coords.has(key)).toBe(false);
      coords.add(key);
      expect(node.iconUrl).toBe(`/icons/circuit/${node.id}.png`);
      expect(node.shortDesc.length).toBeLessThanOrEqual(58);
      expect(`${node.name} ${node.shortDesc}`).not.toMatch(banned);
      for (const parentId of node.parents) {
        expect(UPGRADE_MAP[parentId]).toBeDefined();
        expect(axialDistance(UPGRADE_MAP[parentId], node)).toBe(1);
      }
    }
    expect(coords.size).toBe(12);
    expect(ERAS).toHaveLength(5);
    expect(ERAS.map((e) => e.rivalHp)).toEqual([450, 1400, 3200, 7000, 12000]);
    expect(Object.keys(CUTSCENES)).toHaveLength(5);
    expect(getCutsceneScript(2).rival).toBe('KIRA');
    for (const era of ERAS) expect(`${era.title} ${era.subtitle}`).not.toMatch(banned);
  });

  it('enforces hex fog-of-war and updates GameplayModifiers immediately on purchase', () => {
    const init = useCircuitStore.getState();
    expect(init.isNodeRevealed('pulse_strike')).toBe(true);
    expect(init.isNodeRevealed('gold_notes')).toBe(false);
    expect(init.isNodeRevealed('chain_arc')).toBe(false);
    expect(init.isNodeRevealed('ascend_core')).toBe(false);

    const mods0 = init.getGameplayModifiers();
    expect(mods0.pulsePerHit).toBe(2);
    expect(mods0.goldNoteChance).toBe(0);
    expect(mods0.feverMultCap).toBe(1.0);
    expect(mods0.chainInterval).toBe(0);
    expect(mods0.comboShieldCharges).toBe(0);

    init.addLivePulse(5000);
    expect(useCircuitStore.getState().buyUpgrade('gold_notes')).toBe(false);
    expect(useCircuitStore.getState().isNodeBuyable('pulse_strike')).toBe(true);
    expect(useCircuitStore.getState().buyUpgrade('pulse_strike')).toBe(true);

    const afterCore = useCircuitStore.getState();
    expect(afterCore.getGameplayModifiers().pulsePerHit).toBe(4);
    for (const id of ['gold_notes', 'fever_mode', 'phantom_deck', 'combo_shield', 'hold_siphon', 'chart_mastery'] as const) {
      expect(afterCore.isNodeRevealed(id)).toBe(true);
    }
    expect(afterCore.isNodeRevealed('chain_arc')).toBe(false);

    expect(afterCore.buyUpgrade('gold_notes')).toBe(true);
    expect(useCircuitStore.getState().isNodeRevealed('chain_arc')).toBe(true);
    for (const id of ['chain_arc', 'fever_mode', 'combo_shield', 'hold_siphon', 'rival_breaker'] as const) {
      expect(useCircuitStore.getState().buyUpgrade(id)).toBe(true);
    }

    const mods1 = useCircuitStore.getState().getGameplayModifiers();
    expect(mods1.goldNoteChance).toBeCloseTo(0.04, 6);
    expect(mods1.feverMultCap).toBeCloseTo(1.6, 6);
    expect(mods1.chainInterval).toBe(15);
    expect(mods1.comboShieldCharges).toBe(1);
    expect(mods1.holdSiphonRate).toBe(2);
    expect(mods1.rivalDmgMult).toBeCloseTo(1.35, 6);
  });

  it('produces deterministic Gold Surge Note hashes and scales Phantom Deck passive speed', () => {
    expect(isGoldSurgeNote(42, 0)).toBe(false);
    expect(isGoldSurgeNote(42, 1)).toBe(true);
    const sampleA = Array.from({ length: 100 }, (_, i) => isGoldSurgeNote(i + 1, 0.2));
    const sampleB = Array.from({ length: 100 }, (_, i) => isGoldSurgeNote(i + 1, 0.2));
    expect(sampleA).toEqual(sampleB);
    const hits = sampleA.filter(Boolean).length;
    expect(hits).toBeGreaterThan(5);
    expect(hits).toBeLessThan(40);

    const failVerify = useCircuitStore.getState().recordPlayReward({
      songId: 's-c', difficultyId: 'd-c', title: 'Custom', version: '4K',
      stars: 4, effectiveStars: 3.5, integrityScore: 0.9, accuracy: 88, isFullCombo: false, isCustom: true,
    });
    expect(failVerify.customVerified).toBe(false);
    expect(useCircuitStore.getState().slotChart(0, failVerify.chartKey)).toBe(false);

    const passVerify = useCircuitStore.getState().recordPlayReward({
      songId: 's-c', difficultyId: 'd-c', title: 'Custom', version: '4K',
      stars: 4, effectiveStars: 3.5, integrityScore: 0.9, accuracy: 93, isFullCombo: true, isCustom: true,
    });
    expect(passVerify.customVerified).toBe(true);
    expect(useCircuitStore.getState().slotChart(0, passVerify.chartKey)).toBe(true);
    const baseRate = useCircuitStore.getState().getPassiveHzPerSec();
    useCircuitStore.setState({ upgrades: { pulse_strike: 1, phantom_deck: 1, deck_speed: 2 } });
    expect(useCircuitStore.getState().getPassiveHzPerSec().gt(baseRate)).toBe(true);
  });

  it('unlocks next Era via defeatRival and preserves Cores + verified charts on ascend', () => {
    useCircuitStore.getState().defeatRival(2);
    expect(useCircuitStore.getState().unlockedEras).toEqual([1, 2]);
    expect(useCircuitStore.getState().currentEra).toBe(2);
    expect(useCircuitStore.getState().defeatedRivals).toEqual([2]);

    useCircuitStore.getState().defeatRival(3);
    expect(useCircuitStore.getState().unlockedEras).toEqual([1, 2, 3]);
    expect(useCircuitStore.getState().currentEra).toBe(3);

    useCircuitStore.getState().recordPlayReward({
      songId: 'v1', difficultyId: 'd1', title: 'Verified', version: '4K',
      stars: 3.5, integrityScore: 0.9, accuracy: 96, isFullCombo: true, isCustom: true,
    });
    useCircuitStore.getState().markCutsceneSeen(2);
    useCircuitStore.setState({ hz: '30000', totalHz: '30000', upgrades: { pulse_strike: 3, fever_mode: 1 } });

    expect(computePendingCores(23999)).toBe(0);
    expect(computePendingCores(24000)).toBe(1);
    const gained = useCircuitStore.getState().ascend();
    expect(gained).toBeGreaterThanOrEqual(1);

    const after = useCircuitStore.getState();
    expect(after.hz).toBe('0');
    expect(after.totalHz).toBe('0');
    expect(after.upgrades).toEqual({});
    expect(after.cores).toBe(gained);
    expect(after.unlockedEras).toEqual([1, 2, 3]);
    expect(after.seenCutscenes).toEqual([2]);
    expect(Object.keys(after.verifiedCustomCharts)).toHaveLength(1);
    expect(after.getGameplayModifiers().ascensionMult).toBeCloseTo(1 + gained * 0.35, 5);
  });

  it('handles 1e24+ Decimal math safely with zero NaN or Infinity and formatHz alias', () => {
    expect(formatHz).toBe(formatPulse);
    expect(formatPulse(0)).toBe('0');
    expect(formatPulse(1240)).toBe('1.24K');
    expect(formatPulse(new Decimal('1.25e24'))).toBe('1.25e24');
    expect(formatPulse(new Decimal('2.5e500'))).toBe('2.50e500');
    expect(getUpgradeCost('pulse_strike', 0).toNumber()).toBe(10);
    expect(getUpgradeCost('ascend_core', 0).toNumber()).toBe(0);

    useCircuitStore.setState({ hz: '1e24', totalHz: '1e24', lifetimeHz: '1e24' });
    useCircuitStore.getState().addLivePulse(5e22);
    const huge = safeDecimal(useCircuitStore.getState().hz);
    expect(huge.isFinite()).toBe(true);
    expect(huge.isNan()).toBe(false);
    expect(formatPulse(huge)).toBe('1.05e24');
    expect(computePendingCores('1e24')).toBeGreaterThan(1e8);

    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'bad', Decimal.dNaN, Decimal.dInf]) {
      const out = formatPulse(bad);
      expect(out).toBe('0');
      expect(out).not.toMatch(/NaN|Infinity/);
    }
  });

  it('binds all 5 Rival Eras to real library tracks and contains zero legacy AI cutscene URLs', () => {
    for (const era of ERAS) expect(era.plateUrl).not.toContain('/cutscenes/era-');
    for (const script of Object.values(CUTSCENES)) expect(script.plateUrl).not.toContain('/cutscenes/era-');

    const makeSong = (id: string, stars: number, source: SongSummary['source']): SongSummary => ({
      id, title: `Track ${id}`, artist: 'Artist', source, bpm: 120 + stars * 10,
      lengthMs: 120000, previewTimeMs: 15000, audioUrl: `/api/library/${id}/audio`,
      coverUrl: `/api/library/${id}/cover`,
      difficulties: [
        { id: 'mania-normal', name: '4K Normal', mode: 'mania', starRating: stars, bpm: 120, lengthMs: 120000, objectCount: 300, lnPercent: 10, od: 7, ar: 8, cs: 4, hp: 6, peakNps: 6, osuUrl: `/api/library/${id}/beatmap/mania-normal` },
        { id: 'mania-hard', name: '4K Hard', mode: 'mania', starRating: stars + 1, bpm: 120, lengthMs: 120000, objectCount: 450, lnPercent: 12, od: 7, ar: 8, cs: 4, hp: 6, peakNps: 8, osuUrl: `/api/library/${id}/beatmap/mania-hard` },
      ],
    });
    const songs = [
      makeSong('starter-1', 1.2, 'starter'),
      makeSong('sc-1', 1.8, 'soundcloud'),
      makeSong('sc-2', 2.4, 'soundcloud'),
      makeSong('sc-3', 3.1, 'soundcloud'),
      makeSong('sc-4', 3.8, 'soundcloud'),
      makeSong('sc-5', 4.5, 'soundcloud'),
    ];
    const era1 = resolveEraTrack(1, songs);
    const era5 = resolveEraTrack(5, songs);
    expect(era1?.song.source).toBe('soundcloud');
    expect(era1?.coverUrl).toBe('/api/library/sc-1/cover');
    expect(era5?.coverUrl).toBe('/api/library/sc-5/cover');
    expect(resolveEraTrack(2, songs, 'sc-4')?.song.id).toBe('sc-4');
  });
});
