import type { GradeType, JudgmentType } from '../types/replay';

export function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatScore(score: number): string {
  return Math.round(score).toString().padStart(7, '0');
}

export function formatAccuracy(acc: number): string {
  return `${acc.toFixed(2)}%`;
}

export function formatStars(sr: number): string {
  return `${sr.toFixed(2)}★`;
}

export function gradeColor(grade: GradeType): string {
  switch (grade) {
    case 'SS':
      return 'var(--grade-ss)';
    case 'S':
      return 'var(--grade-s)';
    case 'A':
      return 'var(--grade-a)';
    case 'B':
      return 'var(--grade-b)';
    case 'C':
      return 'var(--grade-c)';
    default:
      return 'var(--grade-d)';
  }
}

export function judgmentColor(j: JudgmentType): string {
  switch (j) {
    case 'MAX':
      return '#f8fafc';
    case '300':
      return '#38bdf8';
    case '200':
      return '#34d399';
    case '100':
      return '#f59e0b';
    case '50':
      return '#fb923c';
    case 'MISS':
      return '#fb7185';
  }
}

export function keyCodeToLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPC';
  return code.toUpperCase().slice(0, 4);
}
