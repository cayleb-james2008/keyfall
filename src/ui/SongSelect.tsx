import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowUpDown, Search, Shuffle, Sparkles } from 'lucide-react';
import type { DifficultyStats, DifficultySummary, GameMode, ModFlags, SongSummary } from '../types/beatmap';
import type { GradeType } from '../types/replay';
import type { BackendHealth } from '../api/client';
import type { PreviewBeatmapData } from '../scenes/sceneTypes';
import { SoundfieldStage } from '../scenes/SoundfieldStage';
import { SongDetailStage } from './SongDetailStage';
import { GameHudNav } from './GameHudNav';
import type { StudioView } from './TopbarCircuitPill';
import { formatStarRange, gradeColor } from './format';

type WheelSort = 'default' | 'bpm' | 'stars' | 'title';

const MODE_OPTIONS: ReadonlyArray<{ id: 'all' | GameMode; label: string }> = [
  { id: 'all', label: 'All' }, { id: 'mania', label: '4K' }, { id: 'std', label: 'Std' },
];
const SORT_OPTIONS: ReadonlyArray<{ id: WheelSort; label: string }> = [
  { id: 'default', label: 'Default' }, { id: 'bpm', label: 'BPM' },
  { id: 'stars', label: 'Stars' }, { id: 'title', label: 'A–Z' },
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
  useMapSkins?: boolean;
  circuitEnabled?: boolean;
  onToggleCircuit?: () => void;
  previewData: PreviewBeatmapData | null;
  reduceMotion: boolean;
  modalsOpen: boolean;
  activeView: StudioView;
  slottedSongIds: ReadonlySet<string>;
  customSongIds: ReadonlySet<string>;
  onChangeView: (view: StudioView) => void;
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
  onSongUpgraded?: (songId: string) => void;
}

export function SongSelect(props: SongSelectProps) {
  const {
    songs, selectedSongId, selectedDiffId, modeFilter, search, mods, scrollSpeed, activeSkinName,
    health, previewMuted, previewTimeMs, stats, bestGrades, previewData, reduceMotion, modalsOpen,
  } = props;
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sleeveRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [sortMode, setSortMode] = useState<WheelSort>('default');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = songs.filter((s) => {
      if (modeFilter !== 'all' && !s.difficulties.some((d) => d.mode === modeFilter)) return false;
      if (!q) return true;
      return s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q) || s.source.toLowerCase().includes(q);
    });
    if (sortMode === 'default') return list;
    const maxStars = (s: SongSummary) =>
      s.difficulties.reduce((m, d) => ((modeFilter === 'all' || d.mode === modeFilter) && d.starRating > m ? d.starRating : m), 0);
    return [...list].sort((a, b) => {
      if (sortMode === 'bpm') return b.bpm - a.bpm || a.title.localeCompare(b.title);
      if (sortMode === 'stars') return maxStars(b) - maxStars(a) || a.title.localeCompare(b.title);
      return a.title.localeCompare(b.title);
    });
  }, [songs, modeFilter, search, sortMode]);

  const selectedSong = filtered.find((s) => s.id === selectedSongId) ?? filtered[0] ?? null;
  const selectedIdx = selectedSong ? filtered.findIndex((s) => s.id === selectedSong.id) : -1;
  const selectedDiff: DifficultySummary | null =
    selectedSong?.difficulties.find((d) => d.id === selectedDiffId) ??
    (modeFilter !== 'all' ? selectedSong?.difficulties.find((d) => d.mode === modeFilter) : undefined) ??
    selectedSong?.difficulties[0] ?? null;

  const pickRandom = () => {
    if (filtered.length === 0) return;
    if (filtered.length === 1) { props.onSelectSong(filtered[0].id); return; }
    const pool = filtered.filter((s) => s.id !== selectedSong?.id);
    props.onSelectSong((pool[Math.floor(Math.random() * pool.length)] ?? filtered[0]).id);
  };

  useEffect(() => {
    if (!selectedSong?.id) return;
    sleeveRefs.current.get(selectedSong.id)?.scrollIntoView?.({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [selectedSong?.id, sortMode, reduceMotion]);

  useEffect(() => {
    if (modalsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault(); searchInputRef.current?.focus(); return;
      }
      if (inInput || filtered.length === 0) return;
      if (e.key === 'F2') { e.preventDefault(); pickRandom(); return; }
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

  const sortIdx = SORT_OPTIONS.findIndex((o) => o.id === sortMode);
  const activeSort = SORT_OPTIONS[sortIdx] ?? SORT_OPTIONS[0];
  const activeBpm = selectedDiff?.bpm || selectedSong?.bpm || 120;
  const ledStyle = { '--bpm-period': `${(60 / Math.max(40, Math.min(260, activeBpm))).toFixed(3)}s` } as CSSProperties;
  const bgCover = selectedSong?.coverUrl || '/covers/overpass.jpg';

  return (
    <div className="kf-select-shell">
      <div className="kf-album-backdrop" aria-hidden="true">
        <img key={bgCover} src={bgCover} alt="" className="kf-album-backdrop-img" />
      </div>
      <SoundfieldStage data={previewData} previewTimeMs={previewTimeMs} reduceMotion={reduceMotion} className="kf-soundfield-layer" />
      <div className="kf-stage-scrim" aria-hidden="true" />

      <GameHudNav
        activeView={props.activeView}
        onChangeView={props.onChangeView}
        onOpenSkinModal={props.onOpenSkinModal}
        onOpenSettingsModal={props.onOpenSettingsModal}
        showLed
        ledStatic={reduceMotion || previewMuted || !selectedSong}
        ledStyle={ledStyle}
        ledTitle={health.online ? `${Math.round(activeBpm)} BPM · Local AI ready` : `${Math.round(activeBpm)} BPM · Starter library`}
        previewMuted={previewMuted}
        onTogglePreviewMute={props.onTogglePreviewMute}
        circuitEnabled={props.circuitEnabled}
        onToggleCircuit={props.onToggleCircuit}
      />

      <main className="kf-select-main">
        <SongDetailStage
          song={selectedSong} diff={selectedDiff} mods={mods} scrollSpeed={scrollSpeed}
          activeSkinName={activeSkinName} stats={stats}
          bestGrade={selectedSong ? bestGrades[selectedSong.id] : undefined}
          useMapSkins={props.useMapSkins}
          previewTimeMs={previewTimeMs} reduceMotion={reduceMotion}
          onSelectDiff={props.onSelectDiff} onToggleMod={props.onToggleMod}
          onRateChange={props.onRateChange} onScrollSpeedChange={props.onScrollSpeedChange}
          onResetMods={props.onResetMods} onSeekPreview={props.onSeekPreview}
          onPlay={props.onPlay} onOpenSkinModal={props.onOpenSkinModal} onOpenAiModal={props.onOpenAiModal}
          onSongUpgraded={props.onSongUpgraded}
        />

        <section className="kf-wheel-panel" aria-label="Track wheel">
          <div className="kf-wheel-header">
            <div className="kf-wheel-filter-row">
              <div className="kf-seg" role="group" aria-label="Mode filter">
                {MODE_OPTIONS.map((m) => (
                  <button key={m.id} type="button" className="kf-seg-item" aria-pressed={modeFilter === m.id} onClick={() => props.onModeFilter(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="kf-search">
                <Search size={12} strokeWidth={1.7} className="kf-search-icon" aria-hidden="true" />
                <input
                  ref={searchInputRef} type="search" className="kf-search-input"
                  placeholder="Search" aria-label="Search tracks or artists"
                  value={search} onChange={(e) => props.onSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { if (search) props.onSearch(''); e.currentTarget.blur(); }
                  }}
                />
                {!search && <span className="kf-search-hint" aria-hidden="true">/</span>}
              </div>
            </div>

            <div className="kf-wheel-controls">
              <button
                type="button" className="kf-wheel-ctrl" data-testid="wheel-sort-toggle"
                data-active={sortMode !== 'default'} aria-label={`Sort tracks (${activeSort.label})`}
                title="Cycle sort: Default / BPM / Stars / A–Z"
                onClick={() => setSortMode(SORT_OPTIONS[(sortIdx + 1) % SORT_OPTIONS.length].id)}
              >
                <ArrowUpDown size={11} aria-hidden="true" />
                <span>{activeSort.label}</span>
              </button>
              <button
                type="button" className="kf-wheel-ctrl" data-testid="wheel-random-btn"
                title="Random track (F2)" disabled={filtered.length === 0} onClick={pickRandom}
              >
                <Shuffle size={11} aria-hidden="true" />
                <span>Random</span>
                <kbd className="kf-wheel-kbd">F2</kbd>
              </button>
              <button
                type="button" className="kf-wheel-ctrl kf-wheel-ctrl--accent" data-testid="nav-ai-map"
                title="Generate AI beatmap from YouTube, SoundCloud, or audio file"
                onClick={props.onOpenAiModal}
              >
                <Sparkles size={11} aria-hidden="true" />
                <span>AI Map</span>
              </button>
            </div>
          </div>

          <div className="kf-wheel-list" role="listbox" aria-label="Tracks">
            {filtered.map((song, idx) => {
              const isSelected = selectedSong?.id === song.id;
              const dist = selectedIdx >= 0 ? Math.min(3, Math.abs(idx - selectedIdx)) : 3;
              const best = bestGrades[song.id];
              const isSc = song.source === 'soundcloud';
              const isCustom = song.source === 'osz' || song.source === 'upload' || song.source === 'youtube';
              const dotClass = isSc ? 'kf-dot kf-dot--accent' : isCustom ? 'kf-dot kf-dot--cyan' : 'kf-dot';
              const isSlotted = props.slottedSongIds.has(song.id);
              const hasCustomChart = props.customSongIds.has(song.id) || song.difficulties.some((d) => d.engine === 'Custom Builder' || d.id.startsWith('custom-'));
              const cover = song.coverUrl || '/covers/overpass.jpg';
              return (
                <button
                  key={song.id}
                  ref={(el) => { if (el) sleeveRefs.current.set(song.id, el); else sleeveRefs.current.delete(song.id); }}
                  type="button" role="option" aria-selected={isSelected}
                  data-source={song.source} data-dist={dist} className="kf-sleeve"
                  onClick={() => props.onSelectSong(song.id)}
                >
                  <img src={cover} alt="" className="kf-sleeve-bg" loading="lazy" aria-hidden="true" />
                  <img
                    src={cover} alt="" className="kf-sleeve-art" loading="lazy"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
                  />
                  <div className="kf-sleeve-info">
                    <div className="kf-sleeve-title">{song.title}</div>
                    <div className="kf-sleeve-sub">
                      <span className={dotClass} aria-hidden="true" />
                      <span className="kf-sleeve-artist">{song.artist}</span>
                      {(isSlotted || hasCustomChart) && (
                        <span className="kf-sleeve-tags">
                          {isSlotted && <span className="kf-sleeve-tag kf-sleeve-tag--deck">DECK</span>}
                          {hasCustomChart && <span className="kf-sleeve-tag kf-sleeve-tag--custom">CUSTOM</span>}
                        </span>
                      )}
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
