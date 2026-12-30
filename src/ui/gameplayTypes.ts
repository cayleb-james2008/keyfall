import type { ModFlags, ParsedBeatmap, SongSummary } from '../types/beatmap';
import type { GameResult, GameSnapshot } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import type { AudioEngine } from '../audio/audioEngine';

export interface GameplaySession {
  song: SongSummary;
  diffId: string;
  diffName: string;
  beatmap: ParsedBeatmap;
  mods: ModFlags;
}

export interface GameplayControllerOptions {
  session: GameplaySession | null;
  skin: SkinConfig;
  keybinds: [string, string, string, string];
  scrollSpeed: number;
  upscroll: boolean;
  laneCoverPct: number;
  bgDimPct: number;
  audioOffsetMs: number;
  masterVolume: number;
  musicVolume: number;
  hitsoundVolume: number;
  reduceMotion: boolean;
  paused: boolean;
  audioEngine: AudioEngine;
  onFinish: (result: GameResult) => void;
  onTogglePause: () => void;
  onRetry: () => void;
  onAdjustOffset: (deltaMs: number) => void;
  onAdjustScrollSpeed: (delta: number) => void;
}

export const EMPTY_SNAPSHOT: GameSnapshot = {
  phase: 'menu',
  mode: 'mania',
  songTimeMs: 0,
  lengthMs: 1,
  progress: 0,
  score: 0,
  accuracy: 100,
  grade: 'SS',
  combo: 0,
  maxCombo: 0,
  hp: 100,
  failed: false,
  kps: 0,
  lanePressed: [false, false, false, false],
  lanePressCounts: [0, 0, 0, 0],
  judgments: { MAX: 0, '300': 0, '200': 0, '100': 0, '50': 0, MISS: 0 },
  lastJudgment: null,
  lastErrorMs: null,
  lastJudgmentTimeMs: -9999,
  recentErrors: [],
  unstableRate: 0,
  meanErrorMs: 0,
  rate: 1,
  mods: {
    auto: false, noFail: false, doubleTime: false, nightcore: false,
    halfTime: false, mirror: false, random: false, hidden: false,
    suddenDeath: false, hardRock: false, easy: false, relax: false, rate: 1,
  },
};
