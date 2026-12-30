import { useMemo } from 'react';
import { Sparkles, Palette, Settings, Volume2, VolumeX } from 'lucide-react';
import type {
  DifficultyStats,
  DifficultySummary,
  GameMode,
  ModFlags,
  SongSummary,
} from '../types/beatmap';
import type { GradeType } from '../types/replay';
import type { BackendHealth } from '../api/client';
import { SongDetailStage } from './SongDetailStage';
import { gradeColor } from './format';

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

  const coverUrl = selectedSong?.coverUrl || '';

  return (
    <div className="select-shell">
      <div
        className="select-backdrop"
        style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined}
        aria-hidden="true"
      />
      <div className="select-backdrop-scrim" aria-hidden="true" />

      <header className="studio-topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <span /><span /><span /><span />
          </div>
          <h1 className="brand-title">Keyfall</h1>
          <span className={`pill ${health.online ? 'pill-emerald' : 'pill-amber'}`}>
            {health.online ? 'AI Ready' : 'Offline Starters'}
          </span>
        </div>

        <nav className="topbar-controls" aria-label="Library filters">
          <div className="mode-tabs" role="group" aria-label="Mode filter">
            {(['all', 'mania', 'std'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="mode-tab"
                aria-pressed={modeFilter === m}
                onClick={() => props.onModeFilter(m)}
              >
                {m === 'all' ? 'All' : m === 'mania' ? '4K Mania' : 'osu! Standard'}
              </button>
            ))}
          </div>

          <input
            type="search"
            className="search-input"
            placeholder="Search songs or artists..."
            aria-label="Search songs or artists"
            value={search}
            onChange={(e) => props.onSearch(e.target.value)}
          />
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={props.onTogglePreviewMute}
            aria-label={previewMuted ? 'Unmute song preview' : 'Mute song preview'}
            title={previewMuted ? 'Unmute preview' : 'Mute preview'}
          >
            {previewMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button type="button" className="btn-amber" onClick={props.onOpenAiModal}>
            <Sparkles size={14} />AI Map Song
          </button>
          <button type="button" onClick={props.onOpenSkinModal}>
            <Palette size={14} />Skin Forge
          </button>
          <button type="button" onClick={props.onOpenSettingsModal}>
            <Settings size={14} />Settings
          </button>
        </div>
      </header>

      <main className="select-grid">
        <section className="song-list-panel" aria-label="Beatmap library">
          <div className="song-list-header">
            <span>{filtered.length} Beatmap Sets</span>
            <span className="tabular">DFJK · Ready</span>
          </div>

          <div className="song-list-scroll" role="listbox" aria-label="Songs">
            {filtered.map((song) => {
              const isSelected = selectedSong?.id === song.id;
              const hasMania = song.difficulties.some((d) => d.mode === 'mania');
              const hasStd = song.difficulties.some((d) => d.mode === 'std');
              const best = bestGrades[song.id];
              return (
                <button
                  key={song.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-selected={isSelected}
                  className="song-card"
                  onClick={() => props.onSelectSong(song.id)}
                >
                  <img
                    src={song.coverUrl || '/starter-songs/neon-horizon/cover.jpg'}
                    alt=""
                    className="song-thumb"
                    loading="lazy"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
                  />
                  <div className="song-card-meta">
                    <div className="song-card-title">{song.title}</div>
                    <div className="song-card-artist">{song.artist}</div>
                    <div className="song-card-badges">
                      {song.source === 'soundcloud' && <span className="pill pill-amber">SoundCloud · AI</span>}
                      {song.source === 'starter' && <span className="pill">Starter</span>}
                      {song.source === 'osz' && <span className="pill pill-cyan">.osz</span>}
                      {hasMania && <span className="pill pill-cyan">4K</span>}
                      {hasStd && <span className="pill">Std</span>}
                      <span className="pill tabular">{Math.round(song.bpm)} BPM</span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {best ? (
                      <span className="tabular" style={{ fontWeight: 700, fontSize: 16, color: gradeColor(best) }}>
                        {best}
                      </span>
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>—</span>
                    )}
                  </div>
                </button>
              );
            })}

            {filtered.length === 0 && (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No songs match your filter. Try clearing search or click <strong>+ AI Map Song</strong>.
              </div>
            )}
          </div>
        </section>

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
      </main>
    </div>
  );
}
