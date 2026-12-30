import type { ModFlags, ParsedBeatmap, SongSummary } from '../types/beatmap';
import type { GameResult, GameSnapshot, JudgmentType } from '../types/replay';
import type { SkinConfig, VisualMode } from '../types/skin';
import type { AudioEngine } from '../audio/audioEngine';
import type { ManiaRenderer } from '../render/maniaRenderer';
import type { StdRenderOptions, StdRenderer } from '../render/stdRenderer';
import type { StdEngine } from '../core/stdEngine';
import type { EraNumber, GameplayModifiers } from '../incremental/types';

export interface GameplaySession {
  song: SongSummary; diffId: string; diffName: string; beatmap: ParsedBeatmap; mods: ModFlags;
}

export type LiveGameplayModifiers = Pick<
  GameplayModifiers,
  'pulsePerHit' | 'goldNoteChance' | 'feverMultCap' | 'chainInterval' | 'comboShieldCharges' | 'holdSiphonRate' | 'rivalDmgMult'
>;

export interface RivalBossConfig { era: EraNumber; name: string; plateUrl?: string; maxHp: number; }

import type { DuelRenderState } from '../render/rivalHighway';

export interface LiveIncrementalHudState {
  liveRunPulse: number; feverPct: number; feverActive: boolean; feverMult: number; feverUnlocked: boolean;
  shieldLeft: number; shieldMax: number; rivalHp: number; rivalMaxHp: number; rivalBroken: boolean;
  duel?: DuelRenderState & { clashRemainingSec: number; won: boolean; playerBroken: boolean } | null;
}

export const DEFAULT_LIVE_MODIFIERS: LiveGameplayModifiers = {
  pulsePerHit: 2, goldNoteChance: 0, feverMultCap: 1,
  chainInterval: 0, comboShieldCharges: 0, holdSiphonRate: 0, rivalDmgMult: 1,
};

export const EMPTY_LIVE_HUD: LiveIncrementalHudState = {
  liveRunPulse: 0, feverPct: 0, feverActive: false, feverMult: 1, feverUnlocked: false,
  shieldLeft: 0, shieldMax: 0, rivalHp: 0, rivalMaxHp: 0, rivalBroken: false,
};

import { formatAccuracy, formatScore } from './format';

export interface HudDomRefs {
  progressFillRef: React.RefObject<HTMLDivElement | null>;
  hpFillRef: React.RefObject<HTMLDivElement | null>;
  hpValRef: React.RefObject<HTMLSpanElement | null>;
  scoreRef: React.RefObject<HTMLDivElement | null>;
  accRef: React.RefObject<HTMLSpanElement | null>;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
}

export function paintHudDom(refs: HudDomRefs, snap: GameSnapshot, fps: number, avgMs: number, updateFps: boolean): void {
  const pct = Math.max(0, Math.min(100, snap.progress * 100));
  const hp = Math.max(0, Math.min(100, snap.hp));
  if (refs.progressFillRef.current) refs.progressFillRef.current.style.width = `${pct.toFixed(1)}%`;
  if (refs.hpFillRef.current) {
    refs.hpFillRef.current.style.width = `${hp.toFixed(1)}%`;
    refs.hpFillRef.current.dataset.low = hp < 30 ? 'true' : 'false';
  }
  if (refs.hpValRef.current) {
    refs.hpValRef.current.textContent = `${Math.round(hp)}%`;
    refs.hpValRef.current.dataset.low = hp < 30 ? 'true' : 'false';
  }
  if (refs.scoreRef.current) refs.scoreRef.current.textContent = formatScore(snap.score);
  if (refs.accRef.current) refs.accRef.current.textContent = formatAccuracy(snap.accuracy);
  if (updateFps && refs.fpsRef.current) refs.fpsRef.current.textContent = `${Math.round(fps)} FPS · ${avgMs.toFixed(1)}ms`;
}

export interface GameplayControllerOptions {
  session: GameplaySession | null; skin: SkinConfig;
  keybinds: [string, string, string, string]; stdKeybinds: [string, string];
  scrollSpeed: number; upscroll: boolean; laneCoverPct: number; bgDimPct: number;
  visualMode?: VisualMode;
  audioOffsetMs: number; masterVolume: number; musicVolume: number; hitsoundVolume: number;
  reduceMotion: boolean; paused: boolean; audioEngine: AudioEngine;
  gameplayModifiers?: Partial<LiveGameplayModifiers>;
  rivalBoss?: RivalBossConfig | null;
  onLivePulse?: (amount: number) => void;
  onRivalDamage?: (damage: number, remainingHp: number) => void;
  onRivalBroken?: (era: EraNumber) => void;
  onFinish: (result: GameResult) => void;
  onTogglePause: () => void; onSetPaused?: (paused: boolean) => void; onRetry: () => void;
  onAdjustOffset: (deltaMs: number) => void; onAdjustScrollSpeed: (delta: number) => void;
}

export interface HitsoundExt {
  warmup?: () => void; playHit: () => void; playLnRelease?: () => void;
  playSliderTick?: () => void; playSpinnerBonus?: () => void; playCountdownTick?: (final?: boolean) => void;
  playMilestone?: () => void; playComboBreak: (comboLost?: number) => void;
  playGoldNote?: () => void; playShieldBreak?: () => void; playRivalBreak?: () => void;
  playDuelClash?: () => void; playRivalPush?: () => void;
}

export type ExtManiaRenderer = ManiaRenderer & {
  triggerHit?: (lane: number, judgment: JudgmentType, isHoldTail?: boolean, isGold?: boolean) => void;
  triggerPulsePop?: (lane: number, text: string, isGold?: boolean) => void;
  triggerChainArc?: () => void;
  triggerShieldBreak?: (lane: number) => void;
  fireDuelBolt?: (fromPlayer: boolean, isGold?: boolean) => void;
  setVideoActive?: (active: boolean) => void;
  setVisualMode?: (mode: VisualMode) => void;
};

export type ExtStdRenderer = Omit<StdRenderer, 'setOptions'> & {
  setOptions: (partial: Partial<StdRenderOptions> & { stdKeyLabels?: [string, string] }) => void;
  triggerHit?: (x: number, y: number, judgment: JudgmentType, isSliderTick?: boolean) => void;
  triggerCircleExpand?: (x: number, y: number, colorHex: string, radius: number) => void;
  triggerPulsePop?: (x: number, y: number, text: string, isGold?: boolean) => void;
  triggerShieldBreak?: (x: number, y: number) => void;
  setVideoActive?: (active: boolean) => void;
  setVisualMode?: (mode: VisualMode) => void;
};

export type ExtStdEngine = StdEngine & {
  getActiveSpinnerState?: () => { rpm: number; progress: number } | null;
  isTrackingSlider?: () => boolean;
};

export function computeLeadInMs(beatmap: ParsedBeatmap): number {
  let first = Number.POSITIVE_INFINITY;
  const list = beatmap.mode === 'mania' ? beatmap.maniaNotes : beatmap.stdObjects;
  for (let i = 0; i < list.length; i++) if (list[i].timeMs < first) first = list[i].timeMs;
  return !Number.isFinite(first) || first >= 1400 ? 0 : Math.min(1500, Math.max(800, 1500 - first));
}

export const EMPTY_SNAPSHOT: GameSnapshot = {
  phase: 'menu', mode: 'mania', songTimeMs: 0, lengthMs: 1, progress: 0,
  score: 0, accuracy: 100, grade: 'SS', combo: 0, maxCombo: 0, hp: 100, failed: false, kps: 0,
  lanePressed: [false, false, false, false], lanePressCounts: [0, 0, 0, 0],
  judgments: { MAX: 0, '300': 0, '200': 0, '100': 0, '50': 0, MISS: 0 },
  lastJudgment: null, lastErrorMs: null, lastJudgmentTimeMs: -9999, recentErrors: [],
  unstableRate: 0, meanErrorMs: 0, rate: 1,
  mods: { auto: false, noFail: false, doubleTime: false, nightcore: false, halfTime: false, mirror: false, random: false, hidden: false, suddenDeath: false, hardRock: false, easy: false, relax: false, rate: 1 },
};
