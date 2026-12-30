import Decimal from 'break_eternity.js';
import type {
  ChartRecord, DecimalInput, EraNumber, GameplayModifiers, OfflineCatchupReport, UpgradeLevels,
} from './types';
import { getEraDefinition } from './upgrades';

export const ASCENSION_THRESHOLD_PULSE = 24000;
export const ASCENSION_THRESHOLD_HZ = ASCENSION_THRESHOLD_PULSE;
export const BASE_OVERDRIVE_CAP = 2.0;
export const MAX_OVERDRIVE_CAP = 4.0;
export const BASE_OVERDRIVE_DECAY_PER_SEC = 0.002;
export const BASE_OFFLINE_HOURS = 8;
export const MAX_OFFLINE_HOURS = 16;
export const OFFLINE_MIN_ELAPSED_SEC = 15;
export const CUSTOM_VERIFY_ACCURACY = 90;
export const SHARD_MIN_INTEGRITY = 0.45;
export const INTEGRITY_AMP_THRESHOLD = 0.65;
export const FULL_COMBO_BURST_MULT = 1.25;
export const CORE_BASE_MULT = 0.35;

export interface EconomyModifierContext { upgrades: UpgradeLevels; overdrive: number; cores: number; }
export interface PlayBurstParams {
  effectiveStars: number;
  accuracy: number;
  integrityScore: number;
  isFullCombo: boolean;
  isCustom: boolean;
  failed?: boolean;
  isAuto?: boolean;
}

export function makeChartKey(songId: string, difficultyId: string): string { return `${songId}::${difficultyId}`; }

export function safeDecimal(value: DecimalInput | null | undefined): Decimal {
  if (value === null || value === undefined) return Decimal.dZero;
  try {
    const d = value instanceof Decimal ? value : new Decimal(value);
    return !d.isFinite() || d.isNan() ? Decimal.dZero : d;
  } catch { return Decimal.dZero; }
}

export function formatPulse(value: Decimal | string | number): string {
  const d = safeDecimal(value);
  if (d.eq(0)) return '0';
  const prefix = d.lt(0) ? '-' : '';
  const abs = d.abs();
  if (abs.lt(1000)) {
    const n = abs.toNumber();
    if (!Number.isFinite(n) || n < 0.0005) return '0';
    if (n < 1) return `${prefix}${Number(n.toFixed(2))}`;
    if (Math.abs(n - Math.round(n)) < 0.05) return `${prefix}${Math.round(n)}`;
    return `${prefix}${n.toFixed(1)}`;
  }
  if (abs.lt(1e12)) {
    const tiers: ReadonlyArray<[number, string]> = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (let i = 0; i < tiers.length; i++) {
      const [div, suffix] = tiers[i];
      if (abs.gte(div)) {
        const scaled = abs.div(div).toNumber();
        if (scaled >= 999.995) return i === 0 ? `${prefix}1.00e12` : `${prefix}1.00${tiers[i - 1][1]}`;
        return `${prefix}${scaled.toFixed(2)}${suffix}`;
      }
    }
  }
  if (abs.layer >= 2) return `${prefix}e${formatPulse(abs.log10())}`;
  let mantissa = abs.mantissa;
  let exponent = Math.floor(abs.exponent);
  if (!Number.isFinite(mantissa) || !Number.isFinite(exponent)) return '0';
  if (mantissa >= 9.995) { mantissa /= 10; exponent += 1; }
  return `${prefix}${mantissa.toFixed(2)}e${exponent}`;
}

export const formatHz = formatPulse;

export function isGoldSurgeNote(noteId: number, goldNoteChance: number): boolean {
  if (!Number.isFinite(goldNoteChance) || goldNoteChance <= 0) return false;
  if (goldNoteChance >= 1) return true;
  let h = (Math.imul(noteId | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296 < goldNoteChance;
}

export function clampIntegrity(score: number | undefined): number {
  return score === undefined || !Number.isFinite(score) ? 1.0 : Math.max(0.05, Math.min(1.0, score));
}

export function clampEffectiveStars(stars: number | undefined): number {
  return stars === undefined || !Number.isFinite(stars) ? 1.0 : Math.max(0, Math.min(12.0, stars));
}

export function computePassiveMult(u: UpgradeLevels): number { return 1 + Math.max(0, u.deck_speed ?? 0) * 0.3; }
export function computeActiveMult(u: UpgradeLevels): number { return 1 + Math.max(0, u.pulse_strike ?? 0) * 0.15 + Math.max(0, u.fever_mode ?? 0) * 0.1; }
export function computeOverdriveCap(u: UpgradeLevels): number { return Math.min(MAX_OVERDRIVE_CAP, BASE_OVERDRIVE_CAP + Math.max(0, u.fever_mode ?? 0) * 0.2); }
export function computeOverdriveDecayRate(u: UpgradeLevels): number { return BASE_OVERDRIVE_DECAY_PER_SEC / (1 + Math.max(0, u.hold_siphon ?? 0) * 0.15); }
export function computeMaxDeckSlots(u: UpgradeLevels): number { return 1 + Math.max(0, Math.min(4, Math.floor(u.phantom_deck ?? 0))); }
export function computeMaxOfflineHours(u: UpgradeLevels): number { return Math.min(MAX_OFFLINE_HOURS, BASE_OFFLINE_HOURS + Math.max(0, Math.min(4, Math.floor(u.phantom_deck ?? 0))) * 2); }
export function computeAscensionMult(cores: number, _u?: UpgradeLevels): number { return 1 + Math.max(0, Math.floor(Number.isFinite(cores) ? cores : 0)) * CORE_BASE_MULT; }

export function computeChartBonusMult(integrityScore: number, isCustom: boolean, u: UpgradeLevels): number {
  const integrity = clampIntegrity(integrityScore);
  const cleanMult = integrity >= INTEGRITY_AMP_THRESHOLD ? 1 + Math.max(0, u.chart_mastery ?? 0) * 0.2 : 1;
  const customMult = isCustom ? 1 + Math.max(0, u.custom_boost ?? 0) * 0.4 : 1;
  return cleanMult * customMult;
}

export function computeGameplayModifiers(u: UpgradeLevels, cores: number): GameplayModifiers {
  const ascensionMult = computeAscensionMult(cores, u);
  const lv = (n: number | undefined) => Math.max(0, Math.floor(n ?? 0));
  const pulseLv = lv(u.pulse_strike), goldLv = lv(u.gold_notes), feverLv = lv(u.fever_mode);
  const chainLv = lv(u.chain_arc), shieldLv = lv(u.combo_shield), holdLv = lv(u.hold_siphon);
  const rivalLv = lv(u.rival_breaker), customLv = lv(u.custom_boost), masteryLv = lv(u.chart_mastery);
  return {
    pulsePerHit: (2 + pulseLv * 2) * ascensionMult,
    goldNoteChance: Math.min(0.6, goldLv * 0.04),
    feverMultCap: feverLv > 0 ? Number((1.4 + feverLv * 0.2).toFixed(2)) : 1.0,
    chainInterval: chainLv > 0 ? Math.max(8, 16 - chainLv) : 0,
    comboShieldCharges: Math.min(4, shieldLv),
    holdSiphonRate: holdLv > 0 ? holdLv * 2 * ascensionMult : 0,
    rivalDmgMult: 1 + rivalLv * 0.35,
    customMult: 1 + customLv * 0.4,
    chartMasteryMult: 1 + masteryLv * 0.2,
    ascensionMult,
  };
}

export function computeChartBaseYieldPerMin(effectiveStars: number, integrityScore: number): number {
  return 12 * (1 + Math.pow(clampEffectiveStars(effectiveStars), 1.55)) * clampIntegrity(integrityScore);
}

export function computeChartPassiveHzPerSec(
  chart: Pick<ChartRecord, 'effectiveStars' | 'integrityScore' | 'isCustom' | 'verified'>,
  ctx: EconomyModifierContext,
): Decimal {
  if (chart.isCustom && !chart.verified) return Decimal.dZero;
  const basePerSec = computeChartBaseYieldPerMin(chart.effectiveStars, chart.integrityScore) / 60;
  const od = Math.max(1.0, Math.min(computeOverdriveCap(ctx.upgrades), Number.isFinite(ctx.overdrive) ? ctx.overdrive : 1.0));
  return new Decimal(basePerSec)
    .mul(computePassiveMult(ctx.upgrades))
    .mul(computeChartBonusMult(chart.integrityScore, chart.isCustom, ctx.upgrades))
    .mul(od)
    .mul(computeAscensionMult(ctx.cores, ctx.upgrades));
}

export function computeTotalPassiveHzPerSec(
  slottedChartKeys: readonly string[], chartsByKey: Record<string, ChartRecord>, ctx: EconomyModifierContext,
): Decimal {
  const limit = computeMaxDeckSlots(ctx.upgrades);
  let total = Decimal.dZero;
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(limit, slottedChartKeys.length); i++) {
    const key = slottedChartKeys[i];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const rec = chartsByKey[key];
    if (rec) total = total.add(computeChartPassiveHzPerSec(rec, ctx));
  }
  return total;
}

export function computePlayBurst(params: PlayBurstParams, ctx: EconomyModifierContext): Decimal {
  if (params.isAuto) return Decimal.dZero;
  const eff = clampEffectiveStars(params.effectiveStars);
  const acc = Math.max(0, Math.min(100, Number.isFinite(params.accuracy) ? params.accuracy : 0));
  const integrity = clampIntegrity(params.integrityScore);
  const od = Math.max(1.0, Math.min(computeOverdriveCap(ctx.upgrades), Number.isFinite(ctx.overdrive) ? ctx.overdrive : 1.0));
  const base = 180 * (1 + Math.pow(eff, 1.6)) * (acc / 100) * integrity;
  return new Decimal(base)
    .mul(computeActiveMult(ctx.upgrades))
    .mul(computeChartBonusMult(integrity, params.isCustom, ctx.upgrades))
    .mul(od)
    .mul(computeAscensionMult(ctx.cores, ctx.upgrades))
    .mul(params.isFullCombo && !params.failed ? FULL_COMBO_BURST_MULT : 1.0)
    .mul(params.failed ? 0.25 : 1.0);
}

export function computeNextOverdrive(curOd: number, accuracy: number, effectiveStars: number, u: UpgradeLevels): number {
  const odCap = computeOverdriveCap(u);
  const safeCur = Math.max(1.0, Math.min(odCap, Number.isFinite(curOd) ? curOd : 1.0));
  const acc = Math.max(0, Math.min(100, Number.isFinite(accuracy) ? accuracy : 0));
  return Math.min(odCap, Math.max(safeCur, 1.0 + (acc / 100) * 0.95 + clampEffectiveStars(effectiveStars) * 0.14));
}

export function computeDecayedOverdrive(curOd: number, dtSec: number, u: UpgradeLevels): number {
  const safeCur = Math.max(1.0, Math.min(computeOverdriveCap(u), Number.isFinite(curOd) ? curOd : 1.0));
  if (!Number.isFinite(dtSec) || dtSec <= 0) return safeCur;
  return Math.max(1.0, safeCur - computeOverdriveDecayRate(u) * dtSec);
}

export function computeMasteryShards(effectiveStars: number, accuracy: number, integrityScore: number, u: UpgradeLevels): number {
  if (clampIntegrity(integrityScore) < SHARD_MIN_INTEGRITY || accuracy < CUSTOM_VERIFY_ACCURACY) return 0;
  return Math.max(1, Math.ceil(clampEffectiveStars(effectiveStars) * 0.75)) + Math.floor(Math.max(0, u.rival_breaker ?? 0) / 3);
}

export function computePendingCores(totalPulse: DecimalInput): number {
  const total = safeDecimal(totalPulse);
  if (total.lt(ASCENSION_THRESHOLD_PULSE)) return 0;
  const raw = total.div(ASCENSION_THRESHOLD_PULSE).pow(0.45).floor();
  if (!raw.isFinite() || raw.isNan() || raw.lte(0)) return 0;
  const asNum = raw.toNumber();
  return Number.isFinite(asNum) ? Math.floor(asNum) : Number.MAX_SAFE_INTEGER;
}

export function computeOfflineCatchup(elapsedSec: number, passivePerSec: Decimal, maxOfflineHours: number): OfflineCatchupReport | null {
  if (!Number.isFinite(elapsedSec) || elapsedSec < OFFLINE_MIN_ELAPSED_SEC) return null;
  if (!passivePerSec.isFinite() || passivePerSec.lte(0)) return null;
  const cappedSec = Math.min(elapsedSec, Math.max(1, maxOfflineHours) * 3600);
  const gained = passivePerSec.mul(cappedSec);
  if (gained.lte(0)) return null;
  return { elapsedSec: Math.floor(elapsedSec), cappedSec: Math.floor(cappedSec), hzEarned: gained.toString(), maxOfflineHours };
}

export function canUnlockEra(era: EraNumber, totalPulse: DecimalInput, shards: number, unlockedEras: readonly EraNumber[]): boolean {
  if (unlockedEras.includes(era)) return false;
  if (era > 1 && !unlockedEras.includes((era - 1) as EraNumber)) return false;
  const def = getEraDefinition(era);
  return safeDecimal(totalPulse).gte(def.pulseRequired) && shards >= def.shardsRequired;
}
