import { useMemo } from 'react';
import { Search, Volume2, VolumeX } from 'lucide-react';
import type {
  DifficultyStats,
  DifficultySummary,
  GameMode,
  ModFlags,
  SongSummary,
} from '../types/beatmap';
import type { GradeType } from '../types/replay';
import type { BackendHealth } from '../api/client';
import type { SceneSongData, StageLookId } from '../scenes/sceneTypes';
import { StageBackdropCanvas } from '../scenes/StageBackdropCanvas';
import { SongDetailStage } from './SongDetailStage';
import { gradeColor } from './format';

const LOOK_ITEMS: ReadonlyArray<{ id: StageLookId; num: string; label: string }> = [
  { id: 'topography', num: '01', label: 'TOPOGRAPHY' },
  { id: 'orbit', num: '02', label: 'ORBIT' },
  { id: 'synapse', num: '03', label: 'SYNAPSE' },
];

const MODE_ITEMS: ReadonlyArray<{ id: 'all' | GameMode; label: string; title: string }> = [
  { id: 'all', label: 'ALL', title: 'All modes' },
  { id: 'mania', label: '4K', title: '4K Mania' },
  { id: 'std', label: 'STD', title: 'osu! Standard' },
];

interface SongSelectProps {
  songs: SongSummary[];
  selectedSongId: string | null;
  selectedDiffId: string | null;
  modeFilter: 'all' | GameMode;
  search: string;
  mods: ModFlags;
  activeSkinName: string;
  health: BackendHealth;
  previewMuted: boolean;
  stats: DifficultyStats | null;
  bestGrades: Record<string, GradeType>;
  stageLook: StageLookId;
  sceneSong: SceneSongData | null;
  reduceMotion: boolean;
  onStageLook: (look: StageLookId) => void;
  onSelectSong: (songId: string) => void;
  onSelectDiff: (diffId: string) => void;
  onModeFilter: (mode: 'all' | GameMode) => void;
  onSearch: (q: string) => void;
  onToggleMod: (mod: keyof ModFlags) => void;
  onRateChange: (rate: number) => void;
  onTogglePreviewMute: () => void;
  onPlay: (auto?: boolean) => void;
  onOpenAiModal: () => void;
  onOpenSkinModal: () => void;
  onOpenSettingsModal: () => void;
}

export function SongSelect(props: SongSelectProps) {
  const {
    songs, selectedSongId, selectedDiffId, modeFilter, search,
    mods, activeSkinName, health, previewMuted, stats, bestGrades,
    stageLook, sceneSong, reduceMotion,
  } = props;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return songs.filter((s) => {
      if (modeFilter !== 'all' && !s.difficulties.some((d) => d.mode === modeFilter)) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q)
      );
    });
  }, [songs, modeFilter, search]);

  const selectedSong = filtered.find((s) => s.id === selectedSongId) ?? filtered[0] ?? null;
  const selectedDiff: DifficultySummary | null =
    selectedSong?.difficulties.find((d) => d.id === selectedDiffId) ??
    selectedSong?.difficulties[0] ??
    null;

  const isSoundcloud = selectedSong?.source === 'soundcloud';
  const liveDotClass = isSoundcloud
    ? 'k-dot k-dot--ember'
    : !previewMuted && selectedSong
      ? 'k-dot k-dot--up'
      : 'k-dot';

  return (
    <div className="select-shell">
      <StageBackdropCanvas
        look={stageLook}
        song={sceneSong}
        reduceMotion={reduceMotion}
        className="stage-backdrop-layer"
      />
      <div className="stage-edge-scrim" aria-hidden="true" />

      <header className="studio-topbar">
        <div className="brand-group">
          <h1 className="brand-title">KEYFALL</h1>
          <span className="k-plate k-plate--sm">4K / STD</span>
          <span className="brand-status" title={health.online ? 'Local AI pipeline online' : 'Starter maps offline mode'}>
            <span className={liveDotClass} aria-hidden="true" />
            <span className="brand-status-label">{health.online ? 'AI Ready' : 'Offline Starters'}</span>
          </span>
        </div>

        <nav className="topbar-controls" aria-label="Stage and library controls">
          <div className="look-switcher" role="group" aria-label="Stage look">
            {LOOK_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="look-btn"
                data-look={item.id}
                aria-pressed={stageLook === item.id}
                onClick={() => props.onStageLook(item.id)}
              >
                <span className="look-btn-num">{item.num}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <span className="topbar-sep" aria-hidden="true" />

          <div className="mode-tabs" role="group" aria-label="Mode filter">
            {MODE_ITEMS.map((m) => (
              <button
                key={m.id}
                type="button"
                className="mode-tab"
                title={m.title}
                aria-pressed={modeFilter === m.id}
                onClick={() => props.onModeFilter(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="search-wrap">
            <Search size={13} strokeWidth={1.5} className="search-icon" aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              placeholder="Search"
              aria-label="Search songs or artists"
              value={search}
              onChange={(e) => props.onSearch(e.target.value)}
            />
          </div>
        </nav>

        <div className="topbar-actions">
          <button type="button" className="k-btn" onClick={props.onOpenAiModal}>
            + AI MAP
          </button>
          <button type="button" className="k-btn" onClick={props.onOpenSkinModal}>
            SKIN FORGE
          </button>
          <button type="button" className="k-btn" onClick={props.onOpenSettingsModal}>
            SETTINGS
          </button>
          <button
            type="button"
            className="k-btn k-btn--ghost topbar-mute-btn"
            onClick={props.onTogglePreviewMute}
            aria-label={previewMuted ? 'Unmute song preview' : 'Mute song preview'}
            title={previewMuted ? 'Unmute preview' : 'Mute preview'}
          >
            {previewMuted ? <VolumeX size={15} strokeWidth={1.5} /> : <Volume2 size={15} strokeWidth={1.5} />}
          </button>
        </div>
      </header>

      <main className="select-grid">
        <SongDetailStage
          song={selectedSong}
          diff={selectedDiff}
          mods={mods}
          activeSkinName={activeSkinName}
          stats={stats}
          onSelectDiff={props.onSelectDiff}
          onToggleMod={props.onToggleMod}
          onRateChange={props.onRateChange}
          onPlay={props.onPlay}
        />

        <div className="stage-center-window" aria-hidden="true" />

        <section className="song-list-panel" aria-label="Beatmap library">
          <div className="song-list-meta">
            <span>{filtered.length} TRACKS</span>
            <span className="tabular">DFJK · {modeFilter.toUpperCase()}</span>
          </div>

          <div className="ledger-head" aria-hidden="true">
            <span className="ledger-head-track">TRACK</span>
            <span className="ledger-head-num">BPM</span>
            <span className="ledger-head-num">MAX</span>
            <span className="ledger-head-num">BEST</span>
          </div>

          <div className="song-list-scroll" role="listbox" aria-label="Songs">
            {filtered.map((song) => {
              const isSelected = selectedSong?.id === song.id;
              const best = bestGrades[song.id];
              const maxStar = song.difficulties.reduce(
                (hi, d) => (d.starRating > hi ? d.starRating : hi),
                0
              );
              const isSc = song.source === 'soundcloud';
              const isOsz = song.source === 'osz';
              const srcTag = isSc ? 'SC' : isOsz ? 'OSZ' : song.source === 'starter' ? 'ST' : 'AI';
              const dotCls = isSc ? 'k-dot k-dot--ember' : isOsz ? 'k-dot k-dot--cyan' : 'k-dot';

              return (
                <button
                  key={song.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-selected={isSelected}
                  data-source={song.source}
                  className="song-card"
                  onClick={() => props.onSelectSong(song.id)}
                >
                  <img
                    src={song.coverUrl || '/starter-songs/neon-horizon/cover.jpg'}
                    alt=""
                    className="song-thumb"
                    loading="lazy"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
                    }}
                  />
                  <div className="song-card-meta">
                    <div className="song-card-title">{song.title}</div>
                    <div className="song-card-sub">
                      <span className={`song-card-src${isSc ? ' song-card-src--sc' : ''}`}>
                        <span className={dotCls} aria-hidden="true" />
                        {srcTag}
                      </span>
                      <span className="song-card-artist">{song.artist}</span>
                    </div>
                  </div>
                  <span className="ledger-col-bpm">{Math.round(song.bpm)}</span>
                  <span className="ledger-col-star">{maxStar.toFixed(1)}★</span>
                  <span
                    className="ledger-col-best"
                    style={{ color: best ? gradeColor(best) : 'var(--dim)' }}
                  >
                    {best ?? '—'}
                  </span>
                </button>
              );
            })}

            {filtered.length === 0 && (
              <div className="k-void ledger-empty">
                <span>No tracks match filter</span>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
