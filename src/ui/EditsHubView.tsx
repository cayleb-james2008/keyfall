import { useEffect, useRef } from 'react';
import { Film, Play, Plus } from 'lucide-react';
import type { DifficultySummary, SongSummary } from '../types/beatmap';
import type { GradeType } from '../types/replay';
import { GameHudNav } from './GameHudNav';
import { SovereignCommStrip } from './SovereignCommStrip';
import { getEditJourneyWhisper } from '../lore/sovereignSpeech';
import type { StudioView } from './TopbarCircuitPill';
import { formatIntensityTier, formatMapperLabel, formatStarRange, formatStars, formatTime, gradeColor } from './format';
import { releaseVideoElement } from './videoSyncController';

interface EditsHubViewProps {
  songs: SongSummary[];
  selectedSong: SongSummary | null;
  selectedDiff: DifficultySummary | null;
  previewTimeMs: number;
  previewMuted: boolean;
  bestGrades: Record<string, GradeType>;
  circuitEnabled: boolean;
  onToggleCircuit: () => void;
  onChangeView: (view: StudioView) => void;
  onSelectSong: (songId: string) => void;
  onSelectDiff: (diffId: string) => void;
  onSeekPreview: (timeMs: number) => void;
  onTogglePreviewMute: () => void;
  onPlay: (auto?: boolean) => void;
  onOpenStitchModal: () => void;
  onOpenSkinModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenCodex?: () => void;
}

export function EditsHubView({
  songs,
  selectedSong,
  selectedDiff,
  previewTimeMs,
  previewMuted,
  bestGrades,
  circuitEnabled,
  onToggleCircuit,
  onChangeView,
  onSelectSong,
  onSelectDiff,
  onSeekPreview,
  onTogglePreviewMute,
  onPlay,
  onOpenStitchModal,
  onOpenSkinModal,
  onOpenSettingsModal,
  onOpenCodex,
}: EditsHubViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewTimeRef = useRef(previewTimeMs);
  previewTimeRef.current = previewTimeMs;

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const url = selectedSong?.videoUrl;
    if (!url) {
      releaseVideoElement(vid);
      return;
    }
    const onMeta = () => {
      if (previewTimeRef.current > 0 && Number.isFinite(vid.duration) && vid.duration > 1) {
        try {
          vid.currentTime = Math.max(0, Math.min(vid.duration - 0.5, previewTimeRef.current / 1000));
        } catch {
          // Ignore seek errors
        }
      }
      void vid.play().catch(() => {});
    };
    vid.addEventListener('loadedmetadata', onMeta, { once: true });
    vid.src = url;
    vid.load();
    void vid.play().catch(() => {});
    return () => {
      vid.removeEventListener('loadedmetadata', onMeta);
      releaseVideoElement(vid);
    };
  }, [selectedSong?.videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || vid.readyState < 1 || vid.seeking) return;
    const targetSec = Math.max(0, previewTimeMs / 1000);
    if (Math.abs(vid.currentTime - targetSec) > 1.5) {
      try {
        vid.currentTime = targetSec;
      } catch {
        // Ignore seek before metadata loads
      }
    }
    if (vid.paused) {
      void vid.play().catch(() => {});
    }
  }, [previewTimeMs]);

  const chapters = selectedSong?.chapters ?? [];
  const activeChapterIdx = chapters.findIndex((ch) => previewTimeMs >= ch.startMs && previewTimeMs < ch.endMs);
  const tier = selectedDiff ? formatIntensityTier(selectedDiff.starRating) : null;

  return (
    <main className="kf-edits-hub" data-testid="edits-hub" aria-label="Stitched Edits Mode">
      <div className="kf-edits-bg" aria-hidden="true">
        {selectedSong?.videoUrl ? (
          <video
            ref={videoRef}
            className="kf-edits-bg-video"
            poster={selectedSong.coverUrl}
            muted
            loop
            autoPlay
            playsInline
            preload="metadata"
          />
        ) : selectedSong?.coverUrl ? (
          <img className="kf-edits-bg-cover" src={selectedSong.coverUrl} alt="" />
        ) : null}
        <div className="kf-edits-bg-scrim" />
      </div>

      <GameHudNav
        activeView="edits"
        onChangeView={onChangeView}
        onOpenSkinModal={onOpenSkinModal}
        onOpenSettingsModal={onOpenSettingsModal}
        onOpenCodex={onOpenCodex}
        previewMuted={previewMuted}
        onTogglePreviewMute={onTogglePreviewMute}
        circuitEnabled={circuitEnabled}
        onToggleCircuit={onToggleCircuit}
      />

      <div className="kf-edits-body">
        <section className="kf-edits-hero">
          {!selectedSong ? (
            <div className="kf-edits-empty">
              <div className="kf-edits-badges">
                <span className="kf-edits-pill kf-edits-pill--theme">EDITS MODE</span>
              </div>
              <h1 className="kf-edits-title" style={{ fontSize: 36 }}>No Edit Journeys Yet</h1>
              <p style={{ margin: 0, color: 'var(--ink-2)', fontSize: 14, lineHeight: 1.5 }}>
                Stitch similar IG, TikTok, or YouTube edits into one full-length cinema beatmap with timed speeches, chapter whispers, and crescendo bloom.
              </p>
              <div className="kf-edits-actions">
                <button type="button" className="kf-edits-play-btn" onClick={onOpenStitchModal}>
                  <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
                  Stitch Edits
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="kf-edits-badges">
                {selectedSong.themeTag && (
                  <span className="kf-edits-pill kf-edits-pill--theme">{selectedSong.themeTag}</span>
                )}
                <span className="kf-edits-pill kf-edits-pill--cyan">
                  <Film size={12} strokeWidth={1.8} aria-hidden="true" />
                  SYNCED CINEMA EDIT
                </span>
                {tier && selectedDiff && (
                  <span className={`kf-badge kf-badge--${tier.tone} tabular`}>{tier.label} · {formatStars(selectedDiff.starRating)}</span>
                )}
              </div>

              <h1 className="kf-edits-title">{selectedSong.title}</h1>
              <SovereignCommStrip
                kicker="THE VEILED SOVEREIGN · EDIT WEAVER"
                message={getEditJourneyWhisper(selectedSong)}
                audioReactive
                onOpenCodex={onOpenCodex}
                compact
                testId="edits-sovereign-comm"
              />

              <div className="kf-edits-meta tabular">
                <span><strong>{chapters.length}</strong> chapters</span>
                <span>·</span>
                <span><strong>{formatTime(selectedSong.lengthMs)}</strong></span>
                <span>·</span>
                <span><strong>{Math.round(selectedSong.bpm)}</strong> BPM</span>
                <span>·</span>
                <span>{formatMapperLabel(selectedSong.source, selectedDiff?.engine)}</span>
              </div>

              {selectedSong.difficulties.length > 1 && (
                <div className="kf-edits-diffs" role="listbox" aria-label="Difficulty selection">
                  {selectedSong.difficulties.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      role="option"
                      aria-selected={selectedDiff?.id === d.id}
                      data-active={selectedDiff?.id === d.id}
                      className="kf-edits-diff-chip tabular"
                      onClick={() => onSelectDiff(d.id)}
                    >
                      <span>{d.name}</span>
                      <span style={{ color: 'var(--ink)' }}>{formatStars(d.starRating)}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="kf-edits-actions">
                <button
                  type="button"
                  className="kf-edits-play-btn"
                  data-testid="edits-play-btn"
                  onClick={() => onPlay(false)}
                >
                  <Play size={15} fill="currentColor" aria-hidden="true" />
                  Play Journey
                </button>
                <button type="button" className="kf-btn" onClick={() => onPlay(true)}>
                  Watch Auto
                </button>
                <button
                  type="button"
                  className="kf-btn"
                  data-testid="edits-stitch-btn"
                  onClick={onOpenStitchModal}
                >
                  + Stitch Edits
                </button>
              </div>

              {chapters.length > 0 && (
                <div className="kf-edits-chapters" data-testid="edits-chapter-list">
                  <div className="kf-edits-chapters-head">Stitched Chapters · Click to preview</div>
                  {chapters.map((ch, idx) => (
                    <button
                      key={`${ch.index}-${ch.startMs}`}
                      type="button"
                      className="kf-edits-chapter-row"
                      data-active={idx === activeChapterIdx}
                      onClick={() => {
                        onSeekPreview(ch.startMs);
                        if (videoRef.current) {
                          try { videoRef.current.currentTime = Math.max(0, ch.startMs / 1000); } catch {}
                        }
                      }}
                    >
                      <span className="kf-edits-ch-idx tabular">{String(idx + 1).padStart(2, '0')}</span>
                      <span className="kf-edits-ch-creator">@{ch.creator.replace(/^@/, '')}</span>
                      <span className="kf-edits-ch-time tabular">{formatTime(ch.startMs)}</span>
                      <span className="kf-edits-ch-quote">{ch.quote ? `"${ch.quote}"` : ch.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        <aside className="kf-edits-rail" aria-label="Edit Journeys">
          <div className="kf-edits-rail-head">
            <span>Journeys</span>
            <span className="tabular">{songs.length}</span>
          </div>
          <div className="kf-edits-rail-list" data-testid="edits-journey-list">
            {songs.map((song) => {
              const best = bestGrades[song.id];
              const isSelected = selectedSong?.id === song.id;
              return (
                <button
                  key={song.id}
                  type="button"
                  className="kf-edits-card"
                  data-active={isSelected}
                  onClick={() => onSelectSong(song.id)}
                >
                  {song.coverUrl ? (
                    <img className="kf-edits-card-thumb" src={song.coverUrl} alt="" loading="lazy" />
                  ) : (
                    <div className="kf-edits-card-thumb" />
                  )}
                  <div className="kf-edits-card-info">
                    <div className="kf-edits-card-top">
                      <span>{song.themeTag ?? 'EDIT MIX'}</span>
                      {best && <span style={{ color: gradeColor(best), fontWeight: 700 }}>{best}</span>}
                    </div>
                    <div className="kf-edits-card-title">{song.title}</div>
                    <div className="kf-edits-card-meta tabular">
                      {(song.chapters?.length ?? 0)} ch · {formatTime(song.lengthMs)} · {formatStarRange(song.difficulties)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </main>
  );
}
