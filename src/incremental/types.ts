import type Decimal from 'break_eternity.js';

export type DecimalInput = Decimal | string | number;
export type EraNumber = 1 | 2 | 3 | 4 | 5;
export type UpgradeBranch = 'core' | 'flow' | 'deck' | 'forge';

export type UpgradeId =
  | 'pulse_strike' | 'gold_notes' | 'fever_mode' | 'phantom_deck'
  | 'combo_shield' | 'hold_siphon' | 'chart_mastery' | 'chain_arc'
  | 'deck_speed' | 'custom_boost' | 'rival_breaker' | 'ascend_core';

export interface AxialCoord { readonly q: number; readonly r: number; }
export type UpgradeLevels = Partial<Record<UpgradeId, number>>;

export interface EraDefinition {
  era: EraNumber;
  id: string;
  name: string;
  title: string;
  rival: string;
  subtitle: string;
  hzRequired: number;
  pulseRequired: number;
  shardsRequired: number;
  rivalHp: number;
  plateUrl: string;
  accent: string;
}

export interface UpgradeBranchMeta {
  id: UpgradeBranch;
  label: string;
  subtitle: string;
  accent: string;
}

export interface UpgradeDefinition extends AxialCoord {
  id: UpgradeId;
  parents: readonly UpgradeId[];
  branch: UpgradeBranch;
  accent: string;
  iconUrl: string;
  name: string;
  shortDesc: string;
  description: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  effectPerLevel: number;
  effectSummary: (level: number) => string;
  formatEffect: (level: number) => string;
  isAscension?: boolean;
}

export interface GameplayModifiers {
  pulsePerHit: number;
  goldNoteChance: number;
  feverMultCap: number;
  chainInterval: number;
  comboShieldCharges: number;
  holdSiphonRate: number;
  rivalDmgMult: number;
  customMult: number;
  chartMasteryMult: number;
  ascensionMult: number;
}

export interface CutsceneBeat {
  speaker: string;
  role: string;
  text: string;
  accent?: string;
}

export interface CutsceneScript {
  era: EraNumber;
  id: string;
  title: string;
  rival: string;
  subtitle: string;
  plateUrl: string;
  accent: string;
  rootFreqHz: number;
  beats: readonly CutsceneBeat[];
}

export interface ChartRecord {
  chartKey: string;
  songId: string;
  difficultyId: string;
  title: string;
  version: string;
  coverUrl?: string;
  stars: number;
  effectiveStars: number;
  integrityScore: number;
  bestAccuracy: number;
  isCustom: boolean;
  verified: boolean;
  clearedAt: number;
}

export interface PlayRewardInput {
  songId: string;
  difficultyId: string;
  title: string;
  version: string;
  coverUrl?: string;
  stars: number;
  effectiveStars?: number;
  integrityScore?: number;
  accuracy: number;
  isFullCombo: boolean;
  isCustom: boolean;
  failed?: boolean;
  isAuto?: boolean;
}

export interface PlayRewardSummary {
  chartKey: string;
  hzEarned: string;
  shardsEarned: number;
  overdriveBefore: number;
  overdriveAfter: number;
  customVerified: boolean;
  canSlot: boolean;
  eraUnlockReady: EraNumber | null;
}

export interface OfflineCatchupReport {
  elapsedSec: number;
  cappedSec: number;
  hzEarned: string;
  maxOfflineHours: number;
}

export interface EconomySnapshot {
  hz: string;
  totalHz: string;
  hzPerSec: string;
  shards: number;
  cores: number;
  overdrive: number;
  overdriveCap: number;
  passiveMult: number;
  activeMult: number;
  ascensionMult: number;
  maxDeckSlots: number;
  maxOfflineHours: number;
  currentEra: EraNumber;
  pendingCores: number;
  canAscend: boolean;
}
