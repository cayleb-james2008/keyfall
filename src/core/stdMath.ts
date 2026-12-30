import type { StdObject, StdSlider, Vec2 } from '../types/beatmap';
import type { HitEvent, JudgmentType } from '../types/replay';
import { pointAtProgress, sliderProgressAtTime } from './sliderPath';

export const DEFAULT_STD_KEYBINDS: [string, string] = ['KeyW', 'KeyE'];

export interface StdObjectState {
  obj: StdObject;
  state: 'pending' | 'active' | 'hit' | 'missed';
  headHit?: boolean;
  tracking?: boolean;
  nextTickIdx: number;
  ticksHit: number;
  ticksMissed: number;
  spinnerRotationRad: number;
  spinnerRequiredRad: number;
  spinnerRpm: number;
  spinnerCompleted?: boolean;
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
  onSliderTick?: (pos: Vec2) => void;
  onSpinnerComplete?: () => void;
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
    progress,
  );
}

export function createStdObjectState(raw: StdObject, hardRock: boolean): StdObjectState {
  const obj = hardRock ? flipStdObjectVertical(raw) : raw;
  const durSec = obj.kind === 'spinner' ? Math.max(0.5, (obj.endTimeMs - obj.timeMs) / 1000) : 1;
  const requiredRad = obj.kind === 'spinner' ? Math.max(Math.PI * 4, durSec * Math.PI * 5) : 0;
  return {
    obj, state: 'pending', nextTickIdx: 0, ticksHit: 0, ticksMissed: 0,
    spinnerRotationRad: 0, spinnerRequiredRad: requiredRad, spinnerRpm: 0, spinnerCompleted: false, lastAngleRad: null,
  };
}

export function stdObjectHitPos(obj: StdObject): Vec2 {
  if (obj.kind === 'spinner') return { x: 256, y: 192 };
  if (obj.kind === 'slider') return sliderBallAtTime(obj, obj.endTimeMs);
  return { x: obj.x, y: obj.y };
}

export function resolveStdClickSlot(id: string, keybinds: readonly [string, string]): 0 | 1 | null {
  if (id === keybinds[0] || id === 'mouse-0') return 0;
  if (id === keybinds[1] || id === 'mouse-1') return 1;
  return null;
}

export function advanceSpinnerRotation(os: StdObjectState, cursor: Vec2, spinning: boolean, dtSec: number): boolean {
  const ang = Math.atan2(cursor.y - 192, cursor.x - 256);
  let justCompleted = false;
  if (spinning) {
    if (os.lastAngleRad !== null) {
      let d = ang - os.lastAngleRad;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const absD = Math.abs(d);
      os.spinnerRotationRad += absD;
      os.spinnerRpm = Math.min(477, Math.round((absD / (Math.PI * 2) / dtSec) * 60));
      if (!os.spinnerCompleted && os.spinnerRequiredRad > 0 && os.spinnerRotationRad >= os.spinnerRequiredRad) {
        os.spinnerCompleted = true;
        justCompleted = true;
      }
    }
  } else {
    os.spinnerRpm = Math.max(0, os.spinnerRpm - 20);
  }
  os.lastAngleRad = ang;
  return justCompleted;
}

export function judgeSpinnerRatio(ratio: number): JudgmentType {
  return ratio >= 0.9 ? '300' : ratio >= 0.6 ? '100' : ratio >= 0.25 ? '50' : 'MISS';
}
