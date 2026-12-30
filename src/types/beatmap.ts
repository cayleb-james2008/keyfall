export type GameMode = 'mania' | 'std';

export type SourceKind = 'starter' | 'soundcloud' | 'youtube' | 'upload' | 'osz';

export type SongVisualTheme = 'noir-grain' | 'horizon-pulse' | 'prism-shards' | 'vinyl-orbit';

export interface SongVisualSpec {
  theme: SongVisualTheme;
  primary: string;
  secondary: string;
  accent: string;
  bgTint: string;
  bloom: number;
  bpm: number;
}

export interface MapSkinSpec {
  id: string;
  name: string;
  shape: 'bar' | 'orb' | 'arrow' | 'diamond';
  hitsoundPack: 'soft-thock' | 'crisp-click' | 'mech-switch' | 'arcade-synth' | 'taiko-wood';
  glowIntensity: number;
  colors: {
    lanes: [string, string, string, string];
    laneAccents: [string, string, string, string];
    receptorRim: string;
    receptorActive: string;
    stageBg: string;
    stageBorder: string;
    comboText: string;
    accent: string;
    cursor: string;
    cursorTrail: string;
    approachRing: string;
    sliderBorder: string;
    sliderTrack: string;
    comboPalette: string[];
  };
}

export type CurveType = 'L' | 'P' | 'B' | 'C';

export interface ModFlags {
  auto: boolean;
  noFail: boolean;
  doubleTime: boolean;
  nightcore: boolean;
  halfTime: boolean;
  mirror: boolean;
  random: boolean;
  hidden: boolean;
  suddenDeath: boolean;
  hardRock: boolean;
  easy: boolean;
  relax: boolean;
  rate: number;
}

export const DEFAULT_MODS: ModFlags = {
  auto: false,
  noFail: false,
  doubleTime: false,
  nightcore: false,
  halfTime: false,
  mirror: false,
  random: false,
  hidden: false,
  suddenDeath: false,
  hardRock: false,
  easy: false,
  relax: false,
  rate: 1.0,
};

export interface DifficultySummary {
  id: string;
  name: string;
  mode: GameMode;
  starRating: number;
  bpm: number;
  lengthMs: number;
  objectCount: number;
  lnPercent: number;
  od: number;
  ar: number;
  cs: number;
  hp: number;
  peakNps: number;
  osuUrl: string;
  engine?: string;
  mapSkin?: MapSkinSpec;
}

export interface SongSummary {
  id: string;
  title: string;
  artist: string;
  source: SourceKind;
  sourceUrl?: string;
  bpm: number;
  lengthMs: number;
  previewTimeMs: number;
  audioUrl: string;
  coverUrl?: string;
  visuals?: SongVisualSpec;
  tags?: string[];
  difficulties: DifficultySummary[];
}

export interface TimingPoint {
  timeMs: number;
  beatLengthMs: number;
  meter: number;
  sampleSet: number;
  sampleIndex: number;
  volume: number;
  uninherited: boolean;
  effects: number;
  sliderVelocity: number;
}

export interface HitSoundFlags {
  normal: boolean;
  whistle: boolean;
  finish: boolean;
  clap: boolean;
}

export interface ManiaNote {
  id: number;
  lane: number; // 0..3 for 4K
  timeMs: number;
  endTimeMs: number | null; // non-null for Long Notes (LN)
  hitSound: HitSoundFlags;
  sampleSet: number;
  volume: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface StdCircle {
  kind: 'circle';
  id: number;
  x: number;
  y: number;
  timeMs: number;
  newCombo: boolean;
  comboIndex: number;
  comboNumber: number;
  hitSound: HitSoundFlags;
}

export interface StdSlider {
  kind: 'slider';
  id: number;
  x: number;
  y: number;
  timeMs: number;
  endTimeMs: number;
  newCombo: boolean;
  comboIndex: number;
  comboNumber: number;
  curveType: CurveType;
  controlPoints: Vec2[];
  sampledPath: Vec2[];
  pathLengths: number[];
  totalLength: number;
  slides: number;
  pixelLength: number;
  durationMs: number;
  tickTimesMs: number[];
  hitSound: HitSoundFlags;
}

export interface StdSpinner {
  kind: 'spinner';
  id: number;
  x: number;
  y: number;
  timeMs: number;
  endTimeMs: number;
  newCombo: boolean;
  comboIndex: number;
  comboNumber: number;
  hitSound: HitSoundFlags;
}

export type StdObject = StdCircle | StdSlider | StdSpinner;

export interface ParsedBeatmap {
  formatVersion: number;
  mode: GameMode;
  audioFilename: string;
  previewTimeMs: number;
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  creator: string;
  version: string;
  source: string;
  tags: string[];
  beatmapId: number;
  hp: number;
  cs: number;
  od: number;
  ar: number;
  sliderMultiplier: number;
  sliderTickRate: number;
  timingPoints: TimingPoint[];
  maniaNotes: ManiaNote[];
  stdObjects: StdObject[];
  lengthMs: number;
  bpm: number;
  comboColors: string[];
}

export interface DifficultyStats {
  bins: number[]; // 40-bin NPS histogram
  peakNps: number;
  avgNps: number;
  objectCount: number;
  riceCount: number;
  lnCount: number;
  lnPercent: number;
  sliderCount: number;
  spinnerCount: number;
  lengthMs: number;
}
