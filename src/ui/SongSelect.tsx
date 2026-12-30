import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { Search, Volume2, VolumeX } from 'lucide-react';
import type { DifficultyStats, DifficultySummary, GameMode, ModFlags, SongSummary } from '../types/beatmap';
import type { GradeType } from '../types/replay';
import type { BackendHealth } from '../api/client';
import type { PreviewBeatmapData } from '../scenes/sceneTypes';
import { SoundfieldStage } from '../scenes/SoundfieldStage';
import { SongDetailStage } from './SongDetailStage';
import { formatStarRange, gradeColor } from './format';

const MODE_OPTIONS: ReadonlyArray<{ id: 'all' | GameMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'mania', label: '4K' },
  { id: 'std', label: 'Standard' },
];

interface SongSelectProps {
  songs: SongSummary[];
  selectedSongId: string | null;
  selectedDiffId: string | null;
  modeFilter: 'all' | GameMode;
  search: string;
  mods: ModFlags;
  scrollSpeed: number;
  activeSkinName: string;
  health: BackendHealth;
  previewMuted: boolean;
  previewTimeMs: number;
  stats: DifficultyStats | null;
  bestGrades: Record<string, GradeType>;
  previewData: PreviewBeatmapData | null;
  reduceMotion: boolean;
  modalsOpen: boolean;
  onSelectSong: (songId: string) => void;
  onSelectDiff: (diffId: string) => void;
  onModeFilter: (mode: 'all' | GameMode) => void;
  onSearch: (q: string) => void;
  onToggleMod: (mod: keyof ModFlags) => void;
  onRateChange: (rate: number) => void;
  onScrollSpeedChange: (speed: number) => void;
  onResetMods: () => void;
  onSeekPreview: (timeMs: number) => void;
  onTogglePreviewMute: () => void;
  onPlay: (auto?: boolean) => void;
  onOpenAiModal: () => void;
  onOpenSkinModal: () => void;
  onOpenSettingsModal: () => void;
}

export function SongSelect(props: SongSelectProps) {
  const {
    songs, selectedSongId, selectedDiffId, modeFilter, search, mods, scrollSpeed, activeSkinName,
    health, previewMuted, previewTimeMs, stats, bestGrades, previewData, reduceMotion, modalsOpen,
  } = props;
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return songs.filter((s) => {
      if (modeFilter !== 'all' && !s.difficulties.some((d) => d.mode === modeFilter)) return false;
      if (!q) return true;
      return s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q) || s.source.toLowerCase().includes(q);
    });
  }, [songs, modeFilter, search]);

  const selectedSong = filtered.find((s) => s.id === selectedSongId) ?? filtered[0] ?? null;
  const selectedDiff: DifficultySummary | null =
    selectedSong?.difficulties.find((d) => d.id === selectedDiffId) ??
    (modeFilter !== 'all' ? selectedSong?.difficulties.find((d) => d.mode === modeFilter) : undefined) ??
    selectedSong?.difficulties[0] ??
    null;

  useEffect(() => {
    if (modalsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (inInput || filtered.length === 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = filtered.findIndex((s) => s.id === selectedSong?.id);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        props.onSelectSong(filtered[(curIdx + delta + filtered.length) % filtered.length].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalsOpen, filtered, selectedSong?.id, props.onSelectSong]);

  const activeBpm = selectedDiff?.bpm || selectedSong?.bpm || 120;
  const ledStyle = { '--bpm-period': `${(60 / Math.max(40, Math.min(260, activeBpm))).toFixed(3)}s` } as CSSProperties;

  return (
    <div className="kf-select-shell">
      <SoundfieldStage data={previewData} previewTimeMs={previewTimeMs} reduceMotion={reduceMotion} className="kf-soundfield-layer" />
      <div className="kf-stage-scrim" aria-hidden="true" />

      <header className="kf-topbar">
        <div className="kf-brand">
          <span className="kf-wordmark">
            <span className="kf-wordmark-bars" aria-hidden="true"><i /><i /><i /><i /></span>
            KEYFALL
          </span>
          <span
            className="kf-bpm-led"
            style={ledStyle}
            data-static={reduceMotion || previewMuted || !selectedSong}
            title={health.online ? `${Math.round(activeBpm)} BPM · Local AI ready` : `${Math.round(activeBpm)} BPM · Starter library`}
            aria-hidden="true"
          />
        </div>

        <nav className="kf-topbar-mid" aria-label="Library filter and search">
          <div className="kf-seg" role="group" aria-label="Mode filter">
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                className="kf-seg-item"
                aria-pressed={modeFilter === m.id}
                onClick={() => props.onModeFilter(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="kf-search">
            <Search size={13} strokeWidth={1.6} className="kf-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              className="kf-search-input"
              placeholder="Search tracks or artists"
              aria-label="Search tracks or artists"
              value={search}
              onChange={(e) => props.onSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (search) props.onSearch('');
                  e.currentTarget.blur();
                }
              }}
            />
            {!search && <span className="kf-search-hint" aria-hidden="true">/</span>}
          </div>
        </nav>

        <div className="kf-topbar-actions">
          <button type="button" className="kf-nav-trigger" data-testid="nav-ai-map" onClick={props.onOpenAiModal}>AI Map</button>
          <button type="button" className="kf-nav-trigger" data-testid="nav-skins" onClick={props.onOpenSkinModal}>Skins</button>
          <button type="button" className="kf-nav-trigger" data-testid="nav-calibrate" onClick={props.onOpenSettingsModal}>Calibrate</button>
          <button
            type="button"
            className="kf-nav-trigger kf-nav-trigger--icon"
            data-testid="nav-mute"
            onClick={props.onTogglePreviewMute}
            aria-label={previewMuted ? 'Unmute track preview' : 'Mute track preview'}
            title={previewMuted ? 'Unmute preview' : 'Mute preview'}
          >
            {previewMuted ? <VolumeX size={15} strokeWidth={1.6} aria-hidden="true" /> : <Volume2 size={15} strokeWidth={1.6} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <main className="kf-select-main">
        <SongDetailStage
          song={selectedSong}
          diff={selectedDiff}
          mods={mods}
          scrollSpeed={scrollSpeed}
          activeSkinName={activeSkinName}
          stats={stats}
          bestGrade={selectedSong ? bestGrades[selectedSong.id] : undefined}
          previewTimeMs={previewTimeMs}
          reduceMotion={reduceMotion}
          onSelectDiff={props.onSelectDiff}
          onToggleMod={props.onToggleMod}
          onRateChange={props.onRateChange}
          onScrollSpeedChange={props.onScrollSpeedChange}
          onResetMods={props.onResetMods}
          onSeekPreview={props.onSeekPreview}
          onPlay={props.onPlay}
        />

        <section className="kf-wheel-panel" aria-label="Track wheel">
          <div className="kf-wheel-header">
            <span className="tabular">{filtered.length} {filtered.length === 1 ? 'track' : 'tracks'}</span>
            <span className="tabular">↑ ↓ select</span>
          </div>

          <div className="kf-wheel-list" role="listbox" aria-label="Tracks">
            {filtered.map((song) => {
              const isSelected = selectedSong?.id === song.id;
              const best = bestGrades[song.id];
              const isSc = song.source === 'soundcloud';
              const isCustom = song.source === 'osz' || song.source === 'upload' || song.source === 'youtube';
              const dotClass = isSc ? 'kf-dot kf-dot--accent' : isCustom ? 'kf-dot kf-dot--cyan' : 'kf-dot';

              return (
                <button
                  key={song.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-source={song.source}
                  className="kf-sleeve"
                  onClick={() => props.onSelectSong(song.id)}
                >
                  <img
                    src={song.coverUrl || '/starter-songs/neon-horizon/cover.jpg'}
                    alt=""
                    className="kf-sleeve-art"
                    loading="lazy"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
                  />
                  <div className="kf-sleeve-info">
                    <div className="kf-sleeve-title">{song.title}</div>
                    <div className="kf-sleeve-sub">
                      <span className={dotClass} aria-hidden="true" />
                      <span className="kf-sleeve-artist">{song.artist}</span>
                    </div>
                  </div>
                  <div className="kf-sleeve-stats tabular">
                    <span>{Math.round(song.bpm)} BPM</span>
                    <span className="kf-sleeve-star">
                      {formatStarRange(song.difficulties)}
                      {best && <span className="kf-sleeve-grade" style={{ color: gradeColor(best) }}>{best}</span>}
                    </span>
                  </div>
                </button>
              );
            })}

            {filtered.length === 0 && (
              <div className="kf-wheel-empty" data-testid="wheel-empty">
                <span>{search.trim() ? `No tracks match "${search.trim()}"` : 'No tracks match the selected mode filter'}</span>
                <button type="button" className="kf-btn kf-btn--sm" onClick={() => { props.onSearch(''); props.onModeFilter('all'); }}>
                  Clear
                </button>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
