import type { ManiaNote } from '../types/beatmap';
import type { HitEvent, JudgmentType } from '../types/replay';

export const DEFAULT_KEYBINDS: [string, string, string, string] = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

export interface ManiaWindows {
  max: number;
  w300: number;
  w200: number;
  w100: number;
  w50: number;
  miss: number;
}

export function maniaWindowsForOd(od: number): ManiaWindows {
  const clamped = Math.max(0, Math.min(10, od));
  return {
    max: 16,
    w300: Math.max(20, 64 - 3 * clamped),
    w200: Math.max(40, 97 - 3 * clamped),
    w100: Math.max(60, 127 - 3 * clamped),
    w50: Math.max(80, 151 - 3 * clamped),
    miss: Math.max(100, 188 - 3 * clamped),
  };
}

export function judgeManiaOffset(absErrorMs: number, w: ManiaWindows): JudgmentType {
  if (absErrorMs <= w.max) return 'MAX';
  if (absErrorMs <= w.w300) return '300';
  if (absErrorMs <= w.w200) return '200';
  if (absErrorMs <= w.w100) return '100';
  if (absErrorMs <= w.w50) return '50';
  return 'MISS';
}

export interface ManiaNoteState {
  note: ManiaNote;
  state: 'pending' | 'holding' | 'hit' | 'missed';
  headJudgment?: JudgmentType;
  dropped?: boolean;
}

export interface ManiaCallbacks {
  onJudgment?: (event: HitEvent) => void;
  onComboBreak?: () => void;
  onNoteHit?: (note: ManiaNote, judgment: JudgmentType) => void;
}
