export type StageLookId = 'topography' | 'orbit' | 'synapse';

export interface SceneSongData {
  title: string;
  artist: string;
  bpm: number;
  durationMs: number;
  npsBins: number[];
  peakNps: number;
  peakTimeMs: number;
  lnPercent: number;
  objectCount: number;
  mode: 'mania' | 'std';
  starRating: number;
  difficultyName: string;
  laneWeights?: [number, number, number, number];
}

export interface AudioSnapshot {
  bass: number;
  mid: number;
  high: number;
  bins: Uint8Array;
  playing: boolean;
  timeSec: number;
}

export type CalloutVariant = 'summit' | 'inverted' | 'subtle' | 'node' | 'axis';
export type CalloutAccent = 'bone' | 'ember' | 'cyan' | 'emerald' | 'coral';

export interface SceneCallout {
  id: string;
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  variant: CalloutVariant;
  align?: 'left' | 'center' | 'right';
  accent?: CalloutAccent;
  visible: boolean;
}

export interface StageBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface SceneFrameState {
  timeSec: number;
  dt: number;
  width: number;
  height: number;
  dpr: number;
  reduceMotion: boolean;
  audio: AudioSnapshot;
  bounds: StageBounds;
}

export interface SceneRenderer {
  readonly id: StageLookId;
  setSong(song: SceneSongData | null): void;
  resize(width: number, height: number, dpr: number): void;
  render(ctx: CanvasRenderingContext2D, frame: SceneFrameState): void;
  getCallouts(): readonly SceneCallout[];
  dispose(): void;
}

export interface StageBackdropCanvasProps {
  look: StageLookId;
  song: SceneSongData | null;
  reduceMotion?: boolean;
  className?: string;
}
