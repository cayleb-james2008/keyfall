import type { AudioSpectrum } from '../audio/audioEngine';

export interface PreviewManiaNote {
  timeMs: number;
  lane: number;
  endTimeMs?: number | null;
}

export interface PreviewStdPoint {
  timeMs: number;
  x: number;
  y: number;
  isSlider: boolean;
}

export interface PreviewBeatmapData {
  mode: 'mania' | 'std';
  bpm: number;
  durationMs: number;
  npsBins: number[];
  peakNps: number;
  maniaNotes?: PreviewManiaNote[];
  stdPoints?: PreviewStdPoint[];
}

export interface SoundfieldStageProps {
  data: PreviewBeatmapData | null;
  previewTimeMs?: number;
  reduceMotion?: boolean;
  className?: string;
}

export interface StageFrameContext {
  width: number;
  height: number;
  dpr: number;
  dt: number;
  elapsedSec: number;
  clockMs: number;
  reduceMotion: boolean;
  audio: AudioSpectrum;
  bpm: number;
  beatPhase: number;
  beatPulse: number;
  localDensity: number;
}
