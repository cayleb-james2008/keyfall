import type { DifficultySummary, SongSummary } from '../types/beatmap';
import type { EraNumber } from './types';

export const FALLBACK_ERA_COVERS: Record<EraNumber, string> = {
  1: '/starter-songs/neon-horizon/cover.jpg',
  2: '/starter-songs/velocity-protocol/cover.jpg',
  3: '/starter-songs/midnight-kinetix/cover.jpg',
  4: '/starter-songs/neon-horizon/cover.jpg',
  5: '/starter-songs/velocity-protocol/cover.jpg',
};

export interface ResolvedEraTrack {
  song: SongSummary;
  diff: DifficultySummary;
  coverUrl: string;
  trackTitle: string;
  diffLabel: string;
  stars: number;
}

function maxManiaStars(song: SongSummary): number {
  let max = 0;
  for (const d of song.difficulties) {
    if (d.mode === 'mania' && d.starRating > max) max = d.starRating;
  }
  if (max > 0) return max;
  for (const d of song.difficulties) {
    if (d.starRating > max) max = d.starRating;
  }
  return max;
}

function pickEraDifficulty(song: SongSummary, era: EraNumber): DifficultySummary | null {
  const mania = song.difficulties
    .filter((d) => d.mode === 'mania')
    .sort((a, b) => a.starRating - b.starRating);
  const pool = mania.length > 0
    ? mania
    : [...song.difficulties].sort((a, b) => a.starRating - b.starRating);
  if (pool.length === 0) return null;
  if (era <= 2) return pool[0];
  if (era === 3) return pool[Math.min(pool.length - 1, Math.floor(pool.length / 2))];
  return pool[pool.length - 1];
}

export function getCandidateEraSongs(songs: readonly SongSummary[]): SongSummary[] {
  const playable = songs.filter((s) => s.difficulties.length > 0);
  if (playable.length === 0) return [];
  const realTracks = playable.filter((s) => s.source !== 'starter');
  const pool = realTracks.length > 0 ? realTracks : playable;
  return [...pool].sort((a, b) => {
    const diff = maxManiaStars(a) - maxManiaStars(b);
    if (Math.abs(diff) > 0.001) return diff;
    if (a.bpm !== b.bpm) return a.bpm - b.bpm;
    return a.id.localeCompare(b.id);
  });
}

export function resolveEraTrack(
  era: EraNumber,
  songs: readonly SongSummary[],
  overrideSongId?: string | null,
): ResolvedEraTrack | null {
  const candidates = getCandidateEraSongs(songs);
  if (candidates.length === 0) return null;

  let chosen: SongSummary | undefined;
  if (overrideSongId) {
    chosen = songs.find((s) => s.id === overrideSongId && s.difficulties.length > 0);
  }
  if (!chosen) {
    const targetIdx = candidates.length >= 5
      ? Math.round(((era - 1) / 4) * (candidates.length - 1))
      : (era - 1) % candidates.length;
    chosen = candidates[Math.max(0, Math.min(candidates.length - 1, targetIdx))];
  }
  if (!chosen) return null;
  const diff = pickEraDifficulty(chosen, era);
  if (!diff) return null;
  const coverUrl = chosen.coverUrl || FALLBACK_ERA_COVERS[era] || FALLBACK_ERA_COVERS[1];
  const needsPrefix = !diff.name.startsWith('4K') && !diff.name.startsWith('Std');
  const diffLabel = needsPrefix ? `${diff.mode === 'mania' ? '4K' : 'Std'} ${diff.name}` : diff.name;
  return {
    song: chosen,
    diff,
    coverUrl,
    trackTitle: chosen.title,
    diffLabel,
    stars: diff.starRating,
  };
}
