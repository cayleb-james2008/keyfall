import type { StdObject, StdSlider, Vec2 } from '../types/beatmap';
import type { HitEvent, JudgmentType } from '../types/replay';
import { pointAtProgress, sliderProgressAtTime } from './sliderPath';

export interface StdObjectState {
  obj: StdObject;
  state: 'pending' | 'active' | 'hit' | 'missed';
  headHit?: boolean;
  tracking?: boolean;
  ticksHit: number;
  ticksMissed: number;
  spinnerRotationRad: number;
  spinnerRequiredRad: number;
  spinnerRpm: number;
  lastAngleRad: number | null;
}

export interface StdWindows {
  w300: number;
  w100: number;
  w50: number;
  miss: number;
}

export interface StdCallbacks {
  onJudgment?: (ev: HitEvent) => void;
  onComboBreak?: () => void;
  onObjectHit?: (obj: StdObject, judgment: JudgmentType) => void;
}

export function stdCircleRadius(cs: number): number {
  return 54.4 - 4.48 * Math.max(0, Math.min(10, cs));
}

export function stdPreemptMs(ar: number): number {
  const a = Math.max(0, Math.min(10, ar));
  return a < 5 ? 1200 + (600 * (5 - a)) / 5 : 1200 - (750 * (a - 5)) / 5;
}

export function stdFadeInMs(ar: number): number {
  const a = Math.max(0, Math.min(10, ar));
  return a < 5 ? 800 + (400 * (5 - a)) / 5 : 800 - (500 * (a - 5)) / 5;
}

export function stdWindowsForOd(od: number): StdWindows {
  const o = Math.max(0, Math.min(10, od));
  return { w300: 80 - 6 * o, w100: 140 - 8 * o, w50: 200 - 10 * o, miss: 280 };
}

export function judgeStdOffset(absErr: number, w: StdWindows): JudgmentType {
  if (absErr <= w.w300) return '300';
  if (absErr <= w.w100) return '100';
  if (absErr <= w.w50) return '50';
  return 'MISS';
}

export function flipStdObjectVertical(obj: StdObject): StdObject {
  if (obj.kind === 'circle') return { ...obj, y: 384 - obj.y };
  if (obj.kind === 'spinner') return obj;
  return {
    ...obj,
    y: 384 - obj.y,
    controlPoints: obj.controlPoints.map((p) => ({ x: p.x, y: 384 - p.y })),
    sampledPath: obj.sampledPath.map((p) => ({ x: p.x, y: 384 - p.y })),
  };
}

export function sliderBallAtTime(slider: StdSlider, nowMs: number): Vec2 {
  const { progress } = sliderProgressAtTime(slider.timeMs, slider.durationMs, slider.slides, nowMs);
  return pointAtProgress(
    { points: slider.sampledPath, lengths: slider.pathLengths, totalLength: slider.totalLength },
    progress
  );
}
