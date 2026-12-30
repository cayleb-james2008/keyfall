import type { HitSoundFlags, ModFlags, ParsedBeatmap, SongSummary } from '../types/beatmap';
import type { GameResult, GameSnapshot, JudgmentType } from '../types/replay';
import type { HitsoundPackId, SkinConfig, VisualMode } from '../types/skin';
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

import { formatPulse } from '../incremental/economyMath';
import { formatAccuracy, formatScore } from './format';

export interface HudDomRefs {
  progressFillRef: React.RefObject<HTMLDivElement | null>; hpFillRef: React.RefObject<HTMLDivElement | null>;
  hpValRef: React.RefObject<HTMLSpanElement | null>; scoreRef: React.RefObject<HTMLDivElement | null>;
  accRef: React.RefObject<HTMLSpanElement | null>; fpsRef: React.RefObject<HTMLSpanElement | null>;
  pulseRef?: React.RefObject<HTMLSpanElement | null>; feverFillRef?: React.RefObject<HTMLDivElement | null>;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
}

export interface HudDomCache { score: number; accQ: number; combo: number; progressQ: number; hpQ: number; hpLow: boolean; feverQ: number; pulse: number; tickWorkMs: number; fpsText: string; }
export const createHudDomCache = (): HudDomCache => ({ score: -1, accQ: -1, combo: -1, progressQ: -1, hpQ: -1, hpLow: false, feverQ: -1, pulse: -1, tickWorkMs: 0, fpsText: '' });

export function paintHudDom(
  refs: HudDomRefs, snap: GameSnapshot, fps: number, avgMs: number, updateFps: boolean,
  cache?: HudDomCache, liveHud?: LiveIncrementalHudState,
): void {
  const progQ = Math.round(Math.max(0, Math.min(1, snap.progress)) * 1000);
  if (refs.progressFillRef.current && (!cache || progQ !== cache.progressQ)) {
    refs.progressFillRef.current.style.transform = `scaleX(${(progQ / 1000).toFixed(3)})`; if (cache) cache.progressQ = progQ;
  }
  const hp = Math.max(0, Math.min(100, snap.hp)), hpQ = Math.round(hp * 10), hpLow = hp < 30;
  if (!cache || hpQ !== cache.hpQ || hpLow !== cache.hpLow) {
    if (refs.hpFillRef.current) { refs.hpFillRef.current.style.transform = `scaleX(${(hpQ / 1000).toFixed(3)})`; refs.hpFillRef.current.dataset.low = hpLow ? 'true' : 'false'; }
    if (refs.hpValRef.current) { refs.hpValRef.current.textContent = `${Math.round(hp)}%`; refs.hpValRef.current.dataset.low = hpLow ? 'true' : 'false'; }
    if (cache) { cache.hpQ = hpQ; cache.hpLow = hpLow; }
  }
  if (cache) cache.combo = snap.combo;
  if (refs.scoreRef.current && (!cache || snap.score !== cache.score)) { refs.scoreRef.current.textContent = formatScore(snap.score); if (cache) cache.score = snap.score; }
  const accQ = Math.round(snap.accuracy * 100);
  if (refs.accRef.current && (!cache || accQ !== cache.accQ)) { refs.accRef.current.textContent = formatAccuracy(snap.accuracy); if (cache) cache.accQ = accQ; }
  if (liveHud) {
    const fQ = Math.round(Math.max(0, Math.min(100, liveHud.feverPct)) * 10);
    if (refs.feverFillRef?.current && (!cache || fQ !== cache.feverQ)) { refs.feverFillRef.current.style.transform = `scaleX(${(fQ / 1000).toFixed(3)})`; if (cache) cache.feverQ = fQ; }
    if (refs.pulseRef?.current && (!cache || liveHud.liveRunPulse !== cache.pulse)) { refs.pulseRef.current.textContent = `+${formatPulse(liveHud.liveRunPulse)} Pulse`; if (cache) cache.pulse = liveHud.liveRunPulse; }
  }
  if (updateFps && refs.fpsRef.current) {
    const fpsText = `${Math.round(fps)} FPS · ${avgMs.toFixed(1)}ms`;
    if (!cache || fpsText !== cache.fpsText) { refs.fpsRef.current.textContent = fpsText; if (cache) cache.fpsText = fpsText; }
  }
}

export interface GameplayControllerOptions {
  session: GameplaySession | null; skin: SkinConfig;
  keybinds: [string, string, string, string]; stdKeybinds: [string, string];
  scrollSpeed: number; upscroll: boolean; laneCoverPct: number; bgDimPct: number;
  visualMode?: VisualMode;
  audioOffsetMs: number; masterVolume: number; musicVolume: number; hitsoundVolume: number;
  reduceMotion: boolean; paused: boolean; outroActive?: boolean; audioEngine: AudioEngine;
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
  warmup?: () => void; playHit: (flags?: Partial<HitSoundFlags>, packOverride?: HitsoundPackId, lane?: number, judgment?: JudgmentType) => void; playLnRelease?: () => void;
  playSliderTick?: () => void; playSpinnerBonus?: () => void; playCountdownTick?: (final?: boolean) => void;
  playMilestone?: () => void; playComboBreak: (comboLost?: number) => void;
  playGoldNote?: () => void; playShieldBreak?: () => void; playRivalBreak?: () => void;
  playDuelClash?: () => void; playRivalPush?: () => void; playOutroStinger?: (tier: string) => void;
}

export type ExtManiaRenderer = ManiaRenderer & {
  triggerHit?: (lane: number, judgment: JudgmentType, isHoldTail?: boolean, isGold?: boolean) => void;
  triggerPulsePop?: (lane: number, text: string, isGold?: boolean) => void; triggerChainArc?: () => void;
  triggerShieldBreak?: (lane: number) => void; fireDuelBolt?: (fromPlayer: boolean, isGold?: boolean) => void;
  setVideoActive?: (active: boolean) => void; setVisualMode?: (mode: VisualMode) => void;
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
