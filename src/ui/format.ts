import type {
  DifficultyStats,
  DifficultySummary,
  ManiaNote,
  SongSummary,
  SourceKind,
} from '../types/beatmap';
import type { GradeType, JudgmentType } from '../types/replay';
import type { SceneSongData } from '../scenes/sceneTypes';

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

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function formatMapperLabel(source: SourceKind, engine?: string): string {
  if (engine) {
    if (engine.toLowerCase().includes('mapperator')) return 'Mapperatorinator';
    return engine;
  }
  switch (source) {
    case 'soundcloud':
      return 'SoundCloud AI';
    case 'youtube':
      return 'YouTube AI';
    case 'upload':
      return 'Local Audio AI';
    case 'osz':
      return 'Imported .osz';
    default:
      return 'Keyfall Starter';
  }
}

export function computeLaneWeights(notes: readonly ManiaNote[]): [number, number, number, number] | undefined {
  if (notes.length === 0) return undefined;
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  for (const n of notes) {
    if (n.lane >= 0 && n.lane < 4) counts[n.lane] += 1;
  }
  const maxC = Math.max(1, counts[0], counts[1], counts[2], counts[3]);
  return [counts[0] / maxC, counts[1] / maxC, counts[2] / maxC, counts[3] / maxC];
}

export function buildSceneSongData(
  song: SongSummary | null,
  diff: DifficultySummary | null,
  stats: DifficultyStats | null,
  laneWeights?: [number, number, number, number]
): SceneSongData | null {
  if (!song || !diff) return null;
  const bins = stats?.bins ?? [];
  const durationMs = diff.lengthMs || song.lengthMs || 120000;
  let peakIdx = 0;
  for (let i = 1; i < bins.length; i++) {
    if (bins[i] > bins[peakIdx]) peakIdx = i;
  }
  const peakTimeMs =
    bins.length > 1
      ? Math.round((peakIdx / (bins.length - 1)) * durationMs)
      : Math.round(durationMs * 0.5);
  return {
    title: song.title,
    artist: song.artist,
    bpm: diff.bpm || song.bpm,
    durationMs,
    npsBins: bins,
    peakNps: stats?.peakNps ?? diff.peakNps ?? 0,
    peakTimeMs,
    lnPercent: diff.lnPercent,
    objectCount: diff.objectCount,
    mode: diff.mode,
    starRating: diff.starRating,
    difficultyName: diff.name,
    laneWeights,
  };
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
      return '#f4f4f2';
    case '300':
      return '#38bdf8';
    case '200':
      return '#37b87c';
    case '100':
      return '#ff6a2b';
    case '50':
      return '#b4bbc1';
    case 'MISS':
      return '#f0505b';
  }
}

export function keyCodeToLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPC';
  return code.toUpperCase().slice(0, 4);
}
