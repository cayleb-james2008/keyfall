import type {
  DifficultyStats,
  DifficultySummary,
  ParsedBeatmap,
  SongSummary,
  SourceKind,
} from '../types/beatmap';
import type { GradeType, JudgmentType } from '../types/replay';
import type {
  PreviewBeatmapData,
  PreviewManiaNote,
  PreviewStdPoint,
} from '../scenes/sceneTypes';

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

export function formatStarRange(difficulties: readonly DifficultySummary[]): string {
  if (difficulties.length === 0) return '—';
  let lo = difficulties[0].starRating;
  let hi = lo;
  for (let i = 1; i < difficulties.length; i++) {
    const sr = difficulties[i].starRating;
    if (sr < lo) lo = sr;
    if (sr > hi) hi = sr;
  }
  if (hi - lo < 0.15) return `${hi.toFixed(1)}★`;
  return `${lo.toFixed(1)}–${hi.toFixed(1)}★`;
}

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function formatIntensityTier(stars: number): { label: string; tone: 'cyan' | 'ok' | 'warn' | 'accent' } {
  if (stars < 2.1) return { label: 'CHILL', tone: 'cyan' };
  if (stars < 2.9) return { label: 'GROOVE', tone: 'ok' };
  if (stars < 3.7) return { label: 'INTENSE', tone: 'warn' };
  return { label: 'BLITZ', tone: 'accent' };
}

export function formatMapperLabel(source: SourceKind, engine?: string): string {
  if (engine) {
    const lower = engine.toLowerCase();
    if (lower.includes('v32')) return 'Mapperatorinator v32';
    if (lower.includes('piano')) return 'Piano 4K DSP';
    if (lower.includes('stem') || lower.includes('hdemucs')) return '4-Stem HDemucs';
    if (lower.includes('mapperator')) return 'Mapperatorinator';
    if (lower.includes('beatsync')) return 'BeatSync v2';
    return engine;
  }
  switch (source) {
    case 'soundcloud':
      return 'SoundCloud AI';
    case 'youtube':
      return 'YouTube AI';
    case 'instagram':
      return 'Instagram Edit';
    case 'tiktok':
      return 'TikTok Edit';
    case 'upload':
      return 'Local Audio AI';
    case 'osz':
      return 'Imported .osz';
    default:
      return 'Keyfall Starter';
  }
}

export function buildPreviewBeatmapData(
  song: SongSummary | null,
  diff: DifficultySummary | null,
  stats: DifficultyStats | null,
  parsed: ParsedBeatmap | null
): PreviewBeatmapData | null {
  if (!song || !diff) return null;

  const durationMs = parsed?.lengthMs || diff.lengthMs || song.lengthMs || 120000;
  let maniaNotes: PreviewManiaNote[] | undefined;
  let stdPoints: PreviewStdPoint[] | undefined;

  if (parsed && diff.mode === 'mania' && parsed.maniaNotes.length > 0) {
    maniaNotes = parsed.maniaNotes.map((n) => ({
      timeMs: n.timeMs,
      lane: n.lane,
      endTimeMs: n.endTimeMs ?? undefined,
    }));
  } else if (parsed && diff.mode === 'std' && parsed.stdObjects.length > 0) {
    stdPoints = [];
    for (const obj of parsed.stdObjects) {
      if (obj.kind === 'circle' || obj.kind === 'slider') {
        stdPoints.push({
          timeMs: obj.timeMs,
          x: obj.x,
          y: obj.y,
          isSlider: obj.kind === 'slider',
        });
      }
    }
  }

  return {
    mode: diff.mode,
    bpm: diff.bpm || song.bpm || 120,
    durationMs,
    npsBins: stats?.bins ?? [],
    peakNps: stats?.peakNps ?? diff.peakNps ?? 0,
    maniaNotes,
    stdPoints,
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
      return '#F4F2ED';
    case '300':
      return '#38BDF8';
    case '200':
      return '#22C55E';
    case '100':
      return '#F59E0B';
    case '50':
      return '#9A9893';
    case 'MISS':
      return '#FF3D2E';
  }
}

export function keyCodeToLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPC';
  return code.toUpperCase().slice(0, 4);
}

export function scrollSpeedToMs(speed: number): number {
  return Math.round(760 / ((Math.max(1, speed) / 20) * 1.15));
}
