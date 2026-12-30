import Decimal from 'break_eternity.js';
import type {
  AxialCoord,
  EraDefinition,
  EraNumber,
  UpgradeBranch,
  UpgradeBranchMeta,
  UpgradeDefinition,
  UpgradeId,
} from './types';

export const ERAS: readonly EraDefinition[] = [
  {
    era: 1, id: 'era-1-signal', name: 'Baseline Signal', title: 'Baseline Signal',
    rival: 'CHAMBER', subtitle: 'Opening Warmup',
    hzRequired: 0, pulseRequired: 0, shardsRequired: 0, rivalHp: 450,
    plateUrl: '/starter-songs/neon-horizon/cover.jpg', accent: '#38BDF8',
  },
  {
    era: 2, id: 'era-2-kira', name: 'KIRA', title: 'KIRA',
    rival: 'KIRA', subtitle: 'Speed Duel',
    hzRequired: 550, pulseRequired: 550, shardsRequired: 2, rivalHp: 1400,
    plateUrl: '/starter-songs/velocity-protocol/cover.jpg', accent: '#FF3D2E',
  },
  {
    era: 3, id: 'era-3-vex', name: 'VEX', title: 'VEX',
    rival: 'VEX', subtitle: 'Pattern Trial',
    hzRequired: 4500, pulseRequired: 4500, shardsRequired: 8, rivalHp: 3200,
    plateUrl: '/starter-songs/midnight-kinetix/cover.jpg', accent: '#38BDF8',
  },
  {
    era: 4, id: 'era-4-sora', name: 'SORA', title: 'SORA',
    rival: 'SORA', subtitle: 'Fever Showdown',
    hzRequired: 24000, pulseRequired: 24000, shardsRequired: 18, rivalHp: 7000,
    plateUrl: '/starter-songs/neon-horizon/cover.jpg', accent: '#FF3D2E',
  },
  {
    era: 5, id: 'era-5-zero', name: 'ZERO', title: 'ZERO',
    rival: 'ZERO', subtitle: 'Final Boss',
    hzRequired: 140000, pulseRequired: 140000, shardsRequired: 34, rivalHp: 12000,
    plateUrl: '/starter-songs/velocity-protocol/cover.jpg', accent: '#F4F2ED',
  },
] as const;

export function getEraDefinition(era: EraNumber): EraDefinition {
  return ERAS[era - 1] ?? ERAS[0];
}

export function getNextEraDefinition(currentEra: EraNumber): EraDefinition | null {
  return currentEra >= 5 ? null : (ERAS[currentEra] ?? null);
}

export function axialDistance(a: AxialCoord, b: AxialCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

export const UPGRADE_BRANCHES: readonly UpgradeBranchMeta[] = [
  { id: 'core', label: 'Core', subtitle: 'Base hit Pulse & Ascension', accent: '#F4F2ED' },
  { id: 'flow', label: 'Flow', subtitle: 'Gold Notes, Fever, Chain Arc & Shield', accent: '#FF3D2E' },
  { id: 'deck', label: 'Decks', subtitle: 'Live Phantom Decks & passive speed', accent: '#38BDF8' },
  { id: 'forge', label: 'Forge', subtitle: 'Clean charts, custom bonuses & Rivals', accent: '#FBBF24' },
] as const;

interface RawNodeSpec {
  id: UpgradeId;
  q: number;
  r: number;
  parents: readonly UpgradeId[];
  branch: UpgradeBranch;
  accent: string;
  name: string;
  shortDesc: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  effectPerLevel: number;
  effectSummary: (level: number) => string;
  isAscension?: boolean;
}

function makeNode(spec: RawNodeSpec): UpgradeDefinition {
  return {
    ...spec,
    iconUrl: `/icons/circuit/${spec.id}.png`,
    description: spec.shortDesc,
    formatEffect: spec.effectSummary,
  };
}

export const UPGRADES: readonly UpgradeDefinition[] = [
  makeNode({
    id: 'pulse_strike', q: 0, r: 0, parents: [], branch: 'core', accent: '#38BDF8',
    name: 'Pulse',
    shortDesc: '+2 Pulse per note hit.',
    baseCost: 10, costGrowth: 1.55, maxLevel: 30, effectPerLevel: 2,
    effectSummary: (lvl) => `${2 + lvl * 2} Pulse/hit`,
  }),
  makeNode({
    id: 'gold_notes', q: 1, r: 0, parents: ['pulse_strike'], branch: 'flow', accent: '#FBBF24',
    name: 'Gold Notes',
    shortDesc: '+4% chance for Gold Surge Notes worth 5× Pulse.',
    baseCost: 25, costGrowth: 1.8, maxLevel: 12, effectPerLevel: 0.04,
    effectSummary: (lvl) => `${Math.round(lvl * 4)}% Gold (5×)`,
  }),
  makeNode({
    id: 'fever_mode', q: 0, r: 1, parents: ['pulse_strike'], branch: 'flow', accent: '#FF3D2E',
    name: 'Fever Mode',
    shortDesc: 'Unlocks Fever Gauge and +0.2× max Fever mult.',
    baseCost: 35, costGrowth: 1.9, maxLevel: 10, effectPerLevel: 0.2,
    effectSummary: (lvl) => (lvl <= 0 ? 'Locked' : `${(1.4 + lvl * 0.2).toFixed(1)}× Fever`),
  }),
  makeNode({
    id: 'phantom_deck', q: -1, r: 1, parents: ['pulse_strike'], branch: 'deck', accent: '#38BDF8',
    name: 'Phantom Deck',
    shortDesc: '+1 live Phantom Deck slot for passive Pulse.',
    baseCost: 60, costGrowth: 2.8, maxLevel: 4, effectPerLevel: 1,
    effectSummary: (lvl) => `${1 + lvl} / 5 decks`,
  }),
  makeNode({
    id: 'combo_shield', q: -1, r: 0, parents: ['pulse_strike'], branch: 'flow', accent: '#38BDF8',
    name: 'Combo Shield',
    shortDesc: '+1 Combo Shield charge per song to block misses.',
    baseCost: 55, costGrowth: 2.2, maxLevel: 4, effectPerLevel: 1,
    effectSummary: (lvl) => `${lvl} shield${lvl === 1 ? '' : 's'}/song`,
  }),
  makeNode({
    id: 'hold_siphon', q: 0, r: -1, parents: ['pulse_strike'], branch: 'flow', accent: '#38BDF8',
    name: 'Hold Siphon',
    shortDesc: 'Earn +Pulse ticks while holding LNs & sliders.',
    baseCost: 40, costGrowth: 1.85, maxLevel: 10, effectPerLevel: 2,
    effectSummary: (lvl) => (lvl <= 0 ? 'Locked' : `+${lvl * 2} Pulse/tick`),
  }),
  makeNode({
    id: 'chart_mastery', q: 1, r: -1, parents: ['pulse_strike'], branch: 'forge', accent: '#F4F2ED',
    name: 'Chart Mastery',
    shortDesc: '+20% Pulse from clean charts (≥65% integrity).',
    baseCost: 50, costGrowth: 1.9, maxLevel: 12, effectPerLevel: 0.2,
    effectSummary: (lvl) => `+${lvl * 20}% clean`,
  }),
  makeNode({
    id: 'chain_arc', q: 2, r: 0, parents: ['gold_notes'], branch: 'flow', accent: '#38BDF8',
    name: 'Chain Arc',
    shortDesc: 'Chain lightning every 15 combo for bonus Pulse.',
    baseCost: 120, costGrowth: 2.0, maxLevel: 8, effectPerLevel: 1,
    effectSummary: (lvl) => (lvl <= 0 ? 'Locked' : `Every ${Math.max(8, 16 - lvl)} combo`),
  }),
  makeNode({
    id: 'deck_speed', q: -2, r: 1, parents: ['phantom_deck'], branch: 'deck', accent: '#38BDF8',
    name: 'Deck Speed',
    shortDesc: '+30% faster Phantom Deck Pulse/s.',
    baseCost: 140, costGrowth: 1.9, maxLevel: 12, effectPerLevel: 0.3,
    effectSummary: (lvl) => `+${lvl * 30}% deck/s`,
  }),
  makeNode({
    id: 'custom_boost', q: 2, r: -1, parents: ['gold_notes', 'chart_mastery'], branch: 'forge', accent: '#FBBF24',
    name: 'Custom Boost',
    shortDesc: '+40% Pulse on verified custom charts.',
    baseCost: 160, costGrowth: 2.0, maxLevel: 10, effectPerLevel: 0.4,
    effectSummary: (lvl) => `+${lvl * 40}% custom`,
  }),
  makeNode({
    id: 'rival_breaker', q: 1, r: 1, parents: ['fever_mode', 'gold_notes'], branch: 'forge', accent: '#FF3D2E',
    name: 'Rival Breaker',
    shortDesc: '+35% damage against Rival Sync Bars.',
    baseCost: 190, costGrowth: 2.1, maxLevel: 10, effectPerLevel: 0.35,
    effectSummary: (lvl) => `+${lvl * 35}% Rival dmg`,
  }),
  makeNode({
    id: 'ascend_core', q: -1, r: 2, parents: ['phantom_deck', 'fever_mode'], branch: 'core', accent: '#F4F2ED',
    name: 'Ascend Core',
    shortDesc: 'Prestige at 24K Pulse for permanent Cores.',
    baseCost: 0, costGrowth: 1, maxLevel: 1, effectPerLevel: 0.35,
    effectSummary: (lvl) => (lvl > 0 ? 'Ascend Ready' : 'Unlock at 24K Pulse'),
    isAscension: true,
  }),
] as const;

export const UPGRADE_MAP: Record<UpgradeId, UpgradeDefinition> = UPGRADES.reduce(
  (acc, item) => { acc[item.id] = item; return acc; },
  {} as Record<UpgradeId, UpgradeDefinition>,
);

export function getUpgradesByBranch(branch: UpgradeBranch): UpgradeDefinition[] {
  return UPGRADES.filter((u) => u.branch === branch);
}

export function getUpgradeCost(id: UpgradeId, currentLevel: number): Decimal {
  const def = UPGRADE_MAP[id];
  const lvl = Math.max(0, Math.floor(currentLevel));
  if (def.baseCost <= 0) return Decimal.dZero;
  if (lvl === 0) return new Decimal(def.baseCost);
  return new Decimal(def.baseCost).mul(new Decimal(def.costGrowth).pow(lvl)).floor();
}

export function isUpgradeMaxed(id: UpgradeId, currentLevel: number): boolean {
  return Math.max(0, Math.floor(currentLevel)) >= UPGRADE_MAP[id].maxLevel;
}
