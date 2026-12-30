import type { GameMode, ModFlags } from './beatmap';

export type JudgmentType = 'MAX' | '300' | '200' | '100' | '50' | 'MISS';

export type GradeType = 'SS' | 'S' | 'A' | 'B' | 'C' | 'D';

export interface HitEvent {
  noteId: number;
  lane: number; // 0..3 for mania, -1 for std
  targetTimeMs: number;
  hitTimeMs: number;
  errorMs: number; // negative = early, positive = late
  judgment: JudgmentType;
  isHoldTail?: boolean;
  isHoldDrop?: boolean;
  x?: number;
  y?: number;
  isSliderTick?: boolean;
}

export interface ReplayEvent {
  timeMs: number;
  type: 'keydown' | 'keyup' | 'pointermove' | 'pointerdown' | 'pointerup';
  lane?: number;
  key?: string;
  x?: number;
  y?: number;
}

export interface ReplayData {
  version: number;
  songId: string;
  difficultyId: string;
  mode: GameMode;
  mods: ModFlags;
  rate: number;
  createdAt: number;
  score: number;
  accuracy: number;
  grade: GradeType;
  maxCombo: number;
  events: ReplayEvent[];
}

export interface JudgmentCounts {
  MAX: number;
  '300': number;
  '200': number;
  '100': number;
  '50': number;
  MISS: number;
}

export interface GameResult {
  songId: string;
  difficultyId: string;
  songTitle: string;
  difficultyName: string;
  mode: GameMode;
  mods: ModFlags;
  score: number;
  accuracy: number;
  grade: GradeType;
  maxCombo: number;
  judgments: JudgmentCounts;
  hitEvents: HitEvent[];
  unstableRate: number; // 10 * stdev(errors)
  meanErrorMs: number; // negative = early, positive = late
  failed: boolean;
  passed: boolean;
  completedAt: number;
  replay: ReplayData;
}

export interface GameSnapshot {
  phase: 'menu' | 'playing' | 'paused' | 'outro' | 'results';
  mode: GameMode;
  songTimeMs: number;
  lengthMs: number;
  progress: number; // 0..1
  score: number;
  accuracy: number;
  grade: GradeType;
  combo: number;
  maxCombo: number;
  hp: number; // 0..100
  failed: boolean;
  kps: number;
  lanePressed: [boolean, boolean, boolean, boolean];
  lanePressCounts: [number, number, number, number];
  judgments: JudgmentCounts;
  lastJudgment: JudgmentType | null;
  lastErrorMs: number | null;
  lastJudgmentTimeMs: number;
  recentErrors: HitEvent[];
  unstableRate: number;
  meanErrorMs: number;
  rate: number;
  mods: ModFlags;
}

export interface GameBridge {
  getState(): GameSnapshot & {
    songId: string | null;
    difficultyId: string | null;
    activeSkinId: string;
    isAuto: boolean;
    isReplay: boolean;
    fps: number;
    frameJitterMs: number;
  };
  getMetrics(): {
    fps: number;
    frameJitterMs: number;
    clockMs: number;
    audioDriftMs: number;
    activeObjects: number;
  };
  triggerKey(key: string, down: boolean): void;
  triggerPointer(type: 'move' | 'down' | 'up', x: number, y: number): void;
  setAuto(enabled: boolean): void;
  startSong(songId: string, difficultyId?: string, auto?: boolean): Promise<boolean>;
  pause(): void;
  resume(): void;
  retry(): void;
  getUpcomingNotes?(windowMs?: number): Array<{ lane: number; timeMs: number; endTimeMs: number | null }>;
  previewOutro?: (tier?: string) => void;
}

declare global {
  interface Window {
    __GAME_BRIDGE__?: GameBridge;
  }
}
