export type LaneIndex = 0 | 1 | 2 | 3;

export type SnapDivisor = 1 | 2 | 4 | 8;

export const LANE_KEYS: readonly [string, string, string, string] = ['D', 'F', 'J', 'K'];

export const LANE_KEY_CODES: readonly [string, string, string, string] = [
  'KeyD',
  'KeyF',
  'KeyJ',
  'KeyK',
];

export const SNAP_DIVISORS: readonly SnapDivisor[] = [1, 2, 4, 8];

export interface BuilderNote {
  id: string;
  lane: LaneIndex;
  timeMs: number;
  endTimeMs: number | null;
}

export interface BuilderMeta {
  title: string;
  artist: string;
  version: string;
  bpm: number;
  offsetMs?: number;
  od?: number;
  hp?: number;
  audioFilename?: string;
}

export interface BuilderRating {
  valid: boolean;
  mode: string;
  stars: number;
  effectiveStars: number;
  objectCount: number;
  lnCount: number;
  durationMs: number;
  laneEntropy: number;
  intervalDiversity: number;
  chordBalance: number;
  coverageRatio: number;
  jackSpamRatio: number;
  integrityScore: number;
  baseYieldPerMin: number;
  flags: string[];
  issues: string[];
  beatErrMs?: number;
  flamCount?: number;
  maxConcurrentLns?: number;
  gatesPassed?: boolean;
  source: 'backend' | 'local';
}

export interface SaveCustomChartResponse {
  songId: string;
  diffId: string;
  difficulty?: {
    id: string;
    name: string;
    mode: string;
    stars: number;
    effectiveStars: number;
    integrityScore: number;
    objectCount: number;
    lnCount: number;
    file: string;
    engine: string;
    custom: boolean;
    verified: boolean;
  };
  rating?: Omit<BuilderRating, 'source'>;
}
