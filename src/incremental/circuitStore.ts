import Decimal from 'break_eternity.js';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type {
  ChartRecord, EconomySnapshot, EraNumber, GameplayModifiers, OfflineCatchupReport,
  PlayRewardInput, PlayRewardSummary, UpgradeId, UpgradeLevels,
} from './types';
import { UPGRADE_MAP, getUpgradeCost, isUpgradeMaxed } from './upgrades';
import {
  CUSTOM_VERIFY_ACCURACY, canUnlockEra, clampEffectiveStars, clampIntegrity,
  computeActiveMult, computeAscensionMult, computeDecayedOverdrive, computeGameplayModifiers,
  computeMasteryShards, computeMaxDeckSlots, computeMaxOfflineHours, computeNextOverdrive,
  computeOfflineCatchup, computeOverdriveCap, computePassiveMult, computePendingCores,
  computePlayBurst, computeTotalPassiveHzPerSec, makeChartKey, safeDecimal,
} from './economyMath';

export interface CircuitState {
  hz: string;
  totalHz: string;
  lifetimeHz: string;
  shards: number;
  cores: number;
  ascensionCount: number;
  overdrive: number;
  upgrades: UpgradeLevels;
  slottedCharts: string[];
  clearedCharts: Record<string, ChartRecord>;
  verifiedCustomCharts: Record<string, ChartRecord>;
  unverifiedCustomCharts: Record<string, ChartRecord>;
  unlockedEras: EraNumber[];
  defeatedRivals: EraNumber[];
  currentEra: EraNumber;
  seenCutscenes: EraNumber[];
  lastSavedAt: number;
  lastOfflineReport: OfflineCatchupReport | null;

  tick: (dtSec: number) => void;
  addLivePulse: (amount: number) => void;
  defeatRival: (era: EraNumber) => void;
  isNodeRevealed: (id: UpgradeId) => boolean;
  isNodeBuyable: (id: UpgradeId) => boolean;
  getGameplayModifiers: () => GameplayModifiers;
  recordPlayReward: (input: PlayRewardInput) => PlayRewardSummary;
  registerCustomChart: (chart: Omit<ChartRecord, 'chartKey' | 'verified' | 'bestAccuracy' | 'clearedAt' | 'isCustom'>) => void;
  canSlotChart: (chartKey: string) => boolean;
  getEligibleCharts: () => ChartRecord[];
  slotChart: (slotIndex: number, chartKey: string) => boolean;
  slotChartAuto: (chartKey: string) => boolean;
  unslotChart: (slotIndex: number) => void;
  buyUpgrade: (id: UpgradeId) => boolean;
  unlockEra: (era: EraNumber) => boolean;
  markCutsceneSeen: (era: EraNumber) => void;
  ascend: () => number;
  applyOfflineCatchup: (nowMs?: number) => OfflineCatchupReport | null;
  dismissOfflineReport: () => void;
  getPassiveHzPerSec: () => Decimal;
  getSnapshot: () => EconomySnapshot;
  resetCircuit: () => void;
}

function getBrowserStorage(): Storage | null {
  try { return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null; }
  catch { return null; }
}

const safeStorage: StateStorage = {
  getItem: (n) => getBrowserStorage()?.getItem(n) ?? null,
  setItem: (n, v) => { getBrowserStorage()?.setItem(n, v); },
  removeItem: (n) => { getBrowserStorage()?.removeItem(n); },
};

const initialData = () => ({
  hz: '0', totalHz: '0', lifetimeHz: '0', shards: 0, cores: 0, ascensionCount: 0, overdrive: 1.0,
  upgrades: {} as UpgradeLevels, slottedCharts: [] as string[],
  clearedCharts: {} as Record<string, ChartRecord>, verifiedCustomCharts: {} as Record<string, ChartRecord>,
  unverifiedCustomCharts: {} as Record<string, ChartRecord>,
  unlockedEras: [1] as EraNumber[], defeatedRivals: [] as EraNumber[],
  currentEra: 1 as EraNumber, seenCutscenes: [] as EraNumber[],
  lastSavedAt: Date.now(), lastOfflineReport: null as OfflineCatchupReport | null,
});

const allVerified = (s: Pick<CircuitState, 'clearedCharts' | 'verifiedCustomCharts'>) => ({ ...s.clearedCharts, ...s.verifiedCustomCharts });

export const useCircuitStore = create<CircuitState>()(
  persist(
    (set, get) => ({
      ...initialData(),
      tick: (dtSec) => {
        if (!Number.isFinite(dtSec) || dtSec <= 0) return;
        const dt = Math.min(dtSec, 3600);
        const s = get();
        const rate = s.getPassiveHzPerSec();
        const nextOd = computeDecayedOverdrive(s.overdrive, dt, s.upgrades);
        const now = Date.now();
        if (rate.lte(0)) { if (nextOd !== s.overdrive) set({ overdrive: nextOd, lastSavedAt: now }); return; }
        const d = rate.mul(dt);
        set({ hz: safeDecimal(s.hz).add(d).toString(), totalHz: safeDecimal(s.totalHz).add(d).toString(), lifetimeHz: safeDecimal(s.lifetimeHz).add(d).toString(), overdrive: nextOd, lastSavedAt: now });
      },
      addLivePulse: (amount) => {
        if (!Number.isFinite(amount) || amount <= 0) return;
        const s = get();
        const d = safeDecimal(amount);
        if (d.lte(0)) return;
        set({ hz: safeDecimal(s.hz).add(d).toString(), totalHz: safeDecimal(s.totalHz).add(d).toString(), lifetimeHz: safeDecimal(s.lifetimeHz).add(d).toString(), lastSavedAt: Date.now() });
      },
      defeatRival: (era) => {
        const s = get();
        const already = s.defeatedRivals.includes(era);
        const defeatedRivals = already ? s.defeatedRivals : ([...s.defeatedRivals, era].sort((a, b) => a - b) as EraNumber[]);
        const targetEra = (!s.unlockedEras.includes(era) ? era : !already && era < 5 ? ((era + 1) as EraNumber) : s.currentEra) as EraNumber;
        const unlockedSet = new Set<EraNumber>(s.unlockedEras);
        for (let e = 1; e <= targetEra; e++) unlockedSet.add(e as EraNumber);
        set({ defeatedRivals, unlockedEras: Array.from(unlockedSet).sort((a, b) => a - b) as EraNumber[], currentEra: Math.max(s.currentEra, targetEra) as EraNumber, lastSavedAt: Date.now() });
      },
      isNodeRevealed: (id) => {
        const s = get();
        if (id === 'pulse_strike' || (s.upgrades[id] ?? 0) > 0) return true;
        const def = UPGRADE_MAP[id];
        return def ? def.parents.some((p) => (s.upgrades[p] ?? 0) >= 1) : false;
      },
      isNodeBuyable: (id) => {
        const s = get();
        if (!s.isNodeRevealed(id)) return false;
        const curLvl = s.upgrades[id] ?? 0;
        if (isUpgradeMaxed(id, curLvl)) return false;
        if (id === 'ascend_core') return computePendingCores(s.totalHz) > 0;
        return safeDecimal(s.hz).gte(getUpgradeCost(id, curLvl));
      },
      getGameplayModifiers: () => { const s = get(); return computeGameplayModifiers(s.upgrades, s.cores); },
      recordPlayReward: (input) => {
        const s = get();
        const chartKey = makeChartKey(input.songId, input.difficultyId);
        const effStars = clampEffectiveStars(input.effectiveStars ?? input.stars);
        const integrity = clampIntegrity(input.integrityScore);
        const acc = Math.max(0, Math.min(100, Number.isFinite(input.accuracy) ? input.accuracy : 0));
        const odBefore = s.overdrive;
        if (input.isAuto) {
          return { chartKey, hzEarned: '0', shardsEarned: 0, overdriveBefore: odBefore, overdriveAfter: odBefore, customVerified: Boolean(s.verifiedCustomCharts[chartKey]?.verified), canSlot: s.canSlotChart(chartKey), eraUnlockReady: null };
        }
        const ctx = { upgrades: s.upgrades, overdrive: odBefore, cores: s.cores };
        const burst = computePlayBurst({ effectiveStars: effStars, accuracy: acc, integrityScore: integrity, isFullCombo: input.isFullCombo, isCustom: input.isCustom, failed: input.failed }, ctx);
        const shardsEarned = input.failed ? 0 : computeMasteryShards(effStars, acc, integrity, s.upgrades);
        const odAfter = input.failed ? odBefore : computeNextOverdrive(odBefore, acc, effStars, s.upgrades);
        const now = Date.now();
        const clearedCharts = { ...s.clearedCharts }, verifiedCustomCharts = { ...s.verifiedCustomCharts }, unverifiedCustomCharts = { ...s.unverifiedCustomCharts };
        let customVerified = false;
        if (!input.failed) {
          const rec: ChartRecord = {
            chartKey, songId: input.songId, difficultyId: input.difficultyId, title: input.title, version: input.version,
            coverUrl: input.coverUrl, stars: input.stars, effectiveStars: effStars, integrityScore: integrity,
            bestAccuracy: acc, isCustom: input.isCustom, verified: !input.isCustom || acc >= CUSTOM_VERIFY_ACCURACY, clearedAt: now,
          };
          if (input.isCustom && acc >= CUSTOM_VERIFY_ACCURACY) {
            verifiedCustomCharts[chartKey] = { ...rec, bestAccuracy: Math.max(verifiedCustomCharts[chartKey]?.bestAccuracy ?? 0, acc), verified: true };
            delete unverifiedCustomCharts[chartKey];
            customVerified = true;
          } else if (input.isCustom && !verifiedCustomCharts[chartKey]) {
            unverifiedCustomCharts[chartKey] = { ...rec, bestAccuracy: Math.max(unverifiedCustomCharts[chartKey]?.bestAccuracy ?? 0, acc), verified: false };
          } else if (!input.isCustom) {
            clearedCharts[chartKey] = { ...rec, bestAccuracy: Math.max(clearedCharts[chartKey]?.bestAccuracy ?? 0, acc), verified: true };
          }
        }
        const nextHz = safeDecimal(s.hz).add(burst), nextTotal = safeDecimal(s.totalHz).add(burst);
        const nextShards = s.shards + shardsEarned, cand = (s.currentEra + 1) as EraNumber;
        const eraUnlockReady = s.currentEra < 5 && canUnlockEra(cand, nextTotal, nextShards, s.unlockedEras) ? cand : null;
        set({ hz: nextHz.toString(), totalHz: nextTotal.toString(), lifetimeHz: safeDecimal(s.lifetimeHz).add(burst).toString(), shards: nextShards, overdrive: odAfter, clearedCharts, verifiedCustomCharts, unverifiedCustomCharts, lastSavedAt: now });
        return { chartKey, hzEarned: burst.toString(), shardsEarned, overdriveBefore: odBefore, overdriveAfter: odAfter, customVerified, canSlot: Boolean(clearedCharts[chartKey] || verifiedCustomCharts[chartKey]?.verified), eraUnlockReady };
      },
      registerCustomChart: (chart) => {
        const s = get();
        const chartKey = makeChartKey(chart.songId, chart.difficultyId);
        if (s.verifiedCustomCharts[chartKey]) return;
        set({ unverifiedCustomCharts: { ...s.unverifiedCustomCharts, [chartKey]: { ...chart, chartKey, isCustom: true, verified: false, bestAccuracy: s.unverifiedCustomCharts[chartKey]?.bestAccuracy ?? 0, clearedAt: 0 } } });
      },
      canSlotChart: (chartKey) => Boolean(get().clearedCharts[chartKey] || get().verifiedCustomCharts[chartKey]?.verified),
      getEligibleCharts: () => Object.values(allVerified(get())).sort((a, b) => b.effectiveStars * b.integrityScore - a.effectiveStars * a.integrityScore),
      slotChart: (slotIndex, chartKey) => {
        const s = get();
        const maxSlots = computeMaxDeckSlots(s.upgrades);
        if (slotIndex < 0 || slotIndex >= maxSlots || !s.canSlotChart(chartKey)) return false;
        const next = s.slottedCharts.slice(0, maxSlots);
        while (next.length < maxSlots) next.push('');
        for (let i = 0; i < next.length; i++) if (next[i] === chartKey) next[i] = '';
        next[slotIndex] = chartKey;
        set({ slottedCharts: next, lastSavedAt: Date.now() });
        return true;
      },
      slotChartAuto: (chartKey) => {
        const s = get();
        if (!s.canSlotChart(chartKey)) return false;
        const maxSlots = computeMaxDeckSlots(s.upgrades);
        const existing = s.slottedCharts.indexOf(chartKey);
        if (existing >= 0 && existing < maxSlots) return true;
        for (let i = 0; i < maxSlots; i++) if (!s.slottedCharts[i]) return s.slotChart(i, chartKey);
        return s.slotChart(maxSlots - 1, chartKey);
      },
      unslotChart: (slotIndex) => {
        const s = get();
        if (slotIndex < 0 || slotIndex >= s.slottedCharts.length) return;
        const next = [...s.slottedCharts];
        next[slotIndex] = '';
        set({ slottedCharts: next, lastSavedAt: Date.now() });
      },
      buyUpgrade: (id) => {
        const s = get();
        if (!s.isNodeBuyable(id)) return false;
        const curLvl = s.upgrades[id] ?? 0;
        const cost = getUpgradeCost(id, curLvl);
        const nextUpgrades: UpgradeLevels = { ...s.upgrades, [id]: curLvl + 1 };
        set({ hz: safeDecimal(s.hz).sub(cost).toString(), upgrades: nextUpgrades, overdrive: Math.min(computeOverdriveCap(nextUpgrades), s.overdrive), lastSavedAt: Date.now() });
        return true;
      },
      unlockEra: (era) => {
        const s = get();
        if (!canUnlockEra(era, Decimal.max(safeDecimal(s.hz), safeDecimal(s.totalHz)), s.shards, s.unlockedEras)) return false;
        const unlockedEras = [...s.unlockedEras, era].sort((a, b) => a - b) as EraNumber[];
        set({ unlockedEras, currentEra: Math.max(s.currentEra, era) as EraNumber, lastSavedAt: Date.now() });
        return true;
      },
      markCutsceneSeen: (era) => {
        const s = get();
        if (!s.seenCutscenes.includes(era)) set({ seenCutscenes: [...s.seenCutscenes, era].sort((a, b) => a - b) as EraNumber[] });
      },
      ascend: () => {
        const s = get();
        const pending = computePendingCores(s.totalHz);
        if (pending <= 0) return 0;
        const kept = s.slottedCharts.find((k) => Boolean(k) && s.canSlotChart(k));
        set({ hz: '0', totalHz: '0', upgrades: {}, overdrive: 1.0, cores: s.cores + pending, ascensionCount: s.ascensionCount + 1, slottedCharts: kept ? [kept] : [], lastSavedAt: Date.now() });
        return pending;
      },
      applyOfflineCatchup: (nowMs = Date.now()) => {
        const s = get();
        const report = computeOfflineCatchup((nowMs - s.lastSavedAt) / 1000, s.getPassiveHzPerSec(), computeMaxOfflineHours(s.upgrades));
        if (!report) { set({ lastSavedAt: nowMs }); return null; }
        const earned = safeDecimal(report.hzEarned);
        set({ hz: safeDecimal(s.hz).add(earned).toString(), totalHz: safeDecimal(s.totalHz).add(earned).toString(), lifetimeHz: safeDecimal(s.lifetimeHz).add(earned).toString(), lastSavedAt: nowMs, lastOfflineReport: report });
        return report;
      },
      dismissOfflineReport: () => set({ lastOfflineReport: null }),
      getPassiveHzPerSec: () => { const s = get(); return computeTotalPassiveHzPerSec(s.slottedCharts, allVerified(s), { upgrades: s.upgrades, overdrive: s.overdrive, cores: s.cores }); },
      getSnapshot: () => {
        const s = get();
        const pendingCores = computePendingCores(s.totalHz);
        return {
          hz: s.hz, totalHz: s.totalHz, hzPerSec: s.getPassiveHzPerSec().toString(), shards: s.shards, cores: s.cores,
          overdrive: s.overdrive, overdriveCap: computeOverdriveCap(s.upgrades), passiveMult: computePassiveMult(s.upgrades),
          activeMult: computeActiveMult(s.upgrades), ascensionMult: computeAscensionMult(s.cores, s.upgrades),
          maxDeckSlots: computeMaxDeckSlots(s.upgrades), maxOfflineHours: computeMaxOfflineHours(s.upgrades),
          currentEra: s.currentEra, pendingCores, canAscend: pendingCores > 0,
        };
      },
      resetCircuit: () => set(initialData()),
    }),
    {
      name: 'keyfall-circuit-v2',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({
        hz: s.hz, totalHz: s.totalHz, lifetimeHz: s.lifetimeHz, shards: s.shards, cores: s.cores,
        ascensionCount: s.ascensionCount, overdrive: s.overdrive, upgrades: s.upgrades,
        slottedCharts: s.slottedCharts, clearedCharts: s.clearedCharts,
        verifiedCustomCharts: s.verifiedCustomCharts, unverifiedCustomCharts: s.unverifiedCustomCharts,
        unlockedEras: s.unlockedEras, defeatedRivals: s.defeatedRivals, currentEra: s.currentEra,
        seenCutscenes: s.seenCutscenes, lastSavedAt: s.lastSavedAt,
      }),
      onRehydrateStorage: () => (state) => { state?.applyOfflineCatchup(Date.now()); },
    },
  ),
);
