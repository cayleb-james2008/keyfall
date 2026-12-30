import { useEffect, useRef, useState } from 'react';
import { Download, Play, RotateCcw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { DifficultyStats, DifficultySummary, ModFlags, SongSummary } from '../types/beatmap';
import type { GradeType } from '../types/replay';
import { getExportOszUrl, subscribeJobEvents, upgradeSongToNeural } from '../api/client';
import { NpsSparkline } from './NpsSparkline';
import { SongVideoButton } from './SongVideoButton';
import { SovereignCommStrip } from './SovereignCommStrip';
import { getTrackWhisper } from '../lore/sovereignSpeech';
import { formatCount, formatIntensityTier, formatMapperLabel, formatStars, formatTime, gradeColor, scrollSpeedToMs } from './format';

const DRAWER_MODS: ReadonlyArray<{ key: keyof ModFlags; code: string; name: string }> = [
  { key: 'doubleTime', code: 'DT', name: 'Double Time (1.50×)' },
  { key: 'nightcore', code: 'NC', name: 'Nightcore (1.50×)' },
  { key: 'halfTime', code: 'HT', name: 'Half Time (0.75×)' },
  { key: 'mirror', code: 'MR', name: 'Mirror 4K Lanes' },
  { key: 'noFail', code: 'NF', name: 'No Fail' },
  { key: 'hardRock', code: 'HR', name: 'Hard Rock' },
  { key: 'easy', code: 'EZ', name: 'Easy' },
];

interface UpgradeStatus { songId: string; status: 'running' | 'done' | 'error'; progress: number; message: string; }

interface SongDetailStageProps {
  song: SongSummary | null; diff: DifficultySummary | null; mods: ModFlags; scrollSpeed: number;
  activeSkinName: string; stats: DifficultyStats | null; bestGrade?: GradeType; useMapSkins?: boolean;
  previewTimeMs: number; reduceMotion: boolean;
  onSelectDiff: (diffId: string) => void; onToggleMod: (mod: keyof ModFlags) => void;
  onRateChange: (rate: number) => void; onScrollSpeedChange: (speed: number) => void;
  onResetMods: () => void; onSeekPreview: (timeMs: number) => void;
  onPlay: (auto?: boolean) => void; onOpenSkinModal?: () => void; onOpenAiModal?: () => void;
  onOpenCodex?: () => void; onSongUpgraded?: (songId: string) => void;
}

export function SongDetailStage(props: SongDetailStageProps) {
  const { song, diff, mods, scrollSpeed, activeSkinName, stats, bestGrade, previewTimeMs, reduceMotion } = props;
  const [modsOpen, setModsOpen] = useState(false);
  const [upgrade, setUpgrade] = useState<UpgradeStatus | null>(null);
  const cmdWrapRef = useRef<HTMLDivElement | null>(null);
  const upgradeUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { upgradeUnsubRef.current?.(); }, []);

  useEffect(() => {
    if (!modsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (cmdWrapRef.current && !cmdWrapRef.current.contains(e.target as Node)) setModsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setModsOpen(false); }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('keydown', onKeyDown); };
  }, [modsOpen]);

  if (!song || !diff) {
    return (
      <section className="kf-hero-stage" aria-label="Selected track stage">
        <div className="kf-hero-copy">
          <span className="kf-track-kicker">Library</span>
          <h1 className="kf-track-title">Keyfall</h1>
          <p className="kf-track-artist">No tracks loaded yet. Map a SoundCloud or YouTube link to start playing.</p>
          {props.onOpenAiModal && (
            <div style={{ marginTop: 12 }}>
              <button type="button" className="kf-btn-primary kf-play-btn" onClick={props.onOpenAiModal}>
                <Sparkles size={14} aria-hidden="true" /> AI Map Your First Track
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  const durationMs = diff.lengthMs || song.lengthMs || 120000;
  const canExport = song.source !== 'starter';
  const isStemMapped = song.difficulties.some((d) => /stem|hdemucs/i.test(d.engine ?? ''));
  const isNeuralMapped = isStemMapped || song.difficulties.some((d) => /mapperator/i.test(d.engine ?? ''));
  const canUpgrade = canExport && !isNeuralMapped;
  const diffIsStem = (diff.engine ?? '').toLowerCase().includes('stem');
  const tier = formatIntensityTier(diff.starRating);
  const activeUpgrade = upgrade && upgrade.songId === song.id ? upgrade : null;
  const activeModCodes = DRAWER_MODS.filter((m) => Boolean(mods[m.key])).map((m) => m.code);
  const customRate = Math.abs(mods.rate - 1) > 0.005;
  const hasCustomMods = activeModCodes.length > 0 || customRate;
  const modsLabel = hasCustomMods
    ? [...activeModCodes, ...(customRate ? [`${mods.rate.toFixed(2)}×`] : [])].join(' · ')
    : 'Mods & Rate';
  const modeStat = diff.mode === 'mania' ? `${diff.lnPercent.toFixed(0)}% LN` : `AR ${diff.ar.toFixed(1)}`;

  const handleAiUpgrade = async () => {
    if (activeUpgrade?.status === 'running') return;
    upgradeUnsubRef.current?.();
    const targetId = song.id;
    setUpgrade({ songId: targetId, status: 'running', progress: 4, message: 'Queuing Mapperatorinator AI...' });
    try {
      const { jobId } = await upgradeSongToNeural(targetId);
      upgradeUnsubRef.current = subscribeJobEvents(
        jobId,
        (ev) => {
          if (ev.error) {
            setUpgrade({ songId: targetId, status: 'error', progress: 0, message: ev.error });
          } else if (ev.done) {
            setUpgrade({ songId: targetId, status: 'done', progress: 100, message: ev.message || 'Upgraded to Mapperatorinator.' });
            props.onSongUpgraded?.(targetId);
          } else {
            setUpgrade({ songId: targetId, status: 'running', progress: Math.round(ev.progress), message: ev.message || ev.stage });
          }
        },
        (err) => setUpgrade({ songId: targetId, status: 'error', progress: 0, message: err.message }),
      );
    } catch (err) {
      setUpgrade({ songId: targetId, status: 'error', progress: 0, message: err instanceof Error ? err.message : 'Upgrade failed' });
    }
  };

  return (
    <section className="kf-hero-stage" aria-label="Selected track stage">
      <div className="kf-hero-head">
        <div className="kf-cover-frame">
          <img
            src={song.coverUrl || '/covers/overpass.jpg'}
            alt={`${song.title} album artwork`}
            className="kf-cover-img"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.opacity = '0.12'; }}
          />
        </div>

        <div className="kf-hero-copy">
          <div className="kf-track-kicker">
            <span className={`kf-badge kf-badge--${tier.tone} tabular`}>{tier.label} · {formatStars(diff.starRating)}</span>
            {diffIsStem && (
              <span className="kf-badge" style={{ fontSize: 9, letterSpacing: '0.06em' }}>4-STEM · KICK · SNARE · LEAD · HAT</span>
            )}
            {bestGrade && <span className="kf-badge tabular" style={{ color: gradeColor(bestGrade) }}>Best {bestGrade}</span>}
            <SongVideoButton song={song} onUpdated={props.onSongUpgraded} />
          </div>

          <h1 className="kf-track-title" title={song.title}>{song.title}</h1>
          <p className="kf-track-artist" title={song.artist}>{song.artist}</p>

          <div className="kf-track-meta tabular" aria-label="Beatmap technical details">
            <span>{Math.round(diff.bpm)} BPM</span>
            <span className="kf-meta-sep" aria-hidden="true">·</span>
            <span>{formatTime(durationMs)}</span>
            <span className="kf-meta-sep" aria-hidden="true">·</span>
            <span>{formatCount(diff.objectCount)} objects</span>
            <span className="kf-meta-sep" aria-hidden="true">·</span>
            <span>{modeStat}</span>
            <span className="kf-meta-sep" aria-hidden="true">·</span>
            <span>{formatMapperLabel(song.source, diff.engine)}</span>
            {props.useMapSkins !== false && diff.mapSkin && (
              <>
                <span className="kf-meta-sep" aria-hidden="true">·</span>
                <span className="kf-badge" data-testid="map-skin-badge" style={{ gap: 5, textTransform: 'none', letterSpacing: '0.02em' }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: diff.mapSkin.colors.lanes[0], display: 'inline-block' }} aria-hidden="true" />
                  <span>{diff.mapSkin.name}</span>
                </span>
              </>
            )}
          </div>
          {props.onOpenCodex && (
            <SovereignCommStrip kicker="THE VEILED SOVEREIGN · CODEX" message={getTrackWhisper(song, diff)} audioReactive reduceMotion={reduceMotion} onOpenCodex={props.onOpenCodex} compact testId="song-sovereign-comm" />
          )}
        </div>
      </div>

      {song.difficulties.length > 1 && (
        <div className="kf-diff-row" role="group" aria-label="Difficulties">
          {song.difficulties.map((d) => {
            const label = d.name.startsWith('4K') || d.name.startsWith('Std') ? d.name : `${d.mode === 'mania' ? '4K' : 'Std'} ${d.name}`;
            return <button key={d.id} type="button" className="kf-diff-btn" aria-pressed={diff.id === d.id} onClick={() => props.onSelectDiff(d.id)}><span>{label}</span><span className="kf-diff-star tabular">{formatStars(d.starRating)}</span></button>;
          })}
        </div>
      )}

      <NpsSparkline
        bins={stats?.bins ?? []} peakNps={stats?.peakNps ?? diff.peakNps ?? 0}
        durationMs={durationMs} previewTimeMs={previewTimeMs} reduceMotion={reduceMotion} onSeek={props.onSeekPreview}
      />

      <div className="kf-cmd-wrap" ref={cmdWrapRef}>
        {modsOpen && (
          <div className="kf-mods-drawer" role="region" aria-label="Modifiers and playback rate" data-testid="mods-drawer">
            <div className="kf-mods-drawer-head">
              <span>Modifiers &amp; Rate</span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {hasCustomMods && (
                  <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={props.onResetMods}>
                    <RotateCcw size={12} aria-hidden="true" /> Reset
                  </button>
                )}
                <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" aria-label="Close modifiers drawer" onClick={() => setModsOpen(false)}>
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="kf-mods-grid" role="group" aria-label="Gameplay modifiers">
              {DRAWER_MODS.map((m) => (
                <button
                  key={m.key} type="button" className="kf-btn kf-btn--sm" title={m.name}
                  aria-pressed={Boolean(mods[m.key])} onClick={() => props.onToggleMod(m.key)}
                >
                  {m.code}
                </button>
              ))}
            </div>

            <div className="kf-rate-row">
              <div className="kf-rate-head">
                <label htmlFor="kf-rate-slider">Playback Rate</label>
                <span className="tabular" style={{ color: 'var(--ink)' }}>{mods.rate.toFixed(2)}×</span>
              </div>
              <input
                id="kf-rate-slider" type="range" min={0.5} max={2.0} step={0.05} value={mods.rate}
                aria-label="Playback rate" className="kf-slider" onChange={(e) => props.onRateChange(Number(e.target.value))}
              />
            </div>

            <div className="kf-rate-row">
              <div className="kf-rate-head">
                <label htmlFor="kf-scroll-slider">Scroll Speed (4K)</label>
                <span className="tabular" style={{ color: 'var(--ink)' }}>
                  {scrollSpeed} <span style={{ color: 'var(--ink-3)' }}>(~{scrollSpeedToMs(scrollSpeed)} ms)</span>
                </span>
              </div>
              <input
                id="kf-scroll-slider" type="range" min={10} max={40} step={1} value={scrollSpeed}
                aria-label="Scroll speed" className="kf-slider" onChange={(e) => props.onScrollSpeedChange(Number(e.target.value))}
              />
            </div>

            <div className="kf-mods-drawer-foot">
              <button
                type="button" className="kf-btn kf-btn--sm kf-btn--ghost" data-testid="drawer-skin-trigger"
                onClick={() => { setModsOpen(false); props.onOpenSkinModal?.(); }}
              >
                Skin · {activeSkinName}
              </button>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {canUpgrade && (
                  <button
                    type="button" className="kf-btn kf-btn--sm" data-testid="ai-upgrade-btn"
                    disabled={activeUpgrade?.status === 'running'} onClick={() => void handleAiUpgrade()}
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    {activeUpgrade?.status === 'running' ? `Upgrading ${activeUpgrade.progress}%` : 'AI Upgrade'}
                  </button>
                )}
                {canExport && (
                  <a href={getExportOszUrl(song.id)} download className="kf-btn kf-btn--sm">
                    <Download size={12} aria-hidden="true" /> Export .osz
                  </a>
                )}
              </div>
            </div>

            {activeUpgrade && (
              <div
                className={activeUpgrade.status === 'error' ? 'kf-error' : 'kf-rate-head'}
                role="status" aria-live="polite" data-testid="ai-upgrade-status"
              >
                <span>{activeUpgrade.message}</span>
                {activeUpgrade.status !== 'error' && <span className="tabular">{activeUpgrade.progress}%</span>}
              </div>
            )}
          </div>
        )}

        <div className="kf-cmd-row">
          <button type="button" className="kf-btn-primary kf-play-btn" aria-label="PLAY (Enter)" onClick={() => props.onPlay(false)}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
              <Play size={15} fill="currentColor" aria-hidden="true" /> PLAY
            </span>
            <kbd className="kf-keycap kf-keycap--inv">ENTER</kbd>
          </button>
          <button type="button" className="kf-btn kf-cmd-secondary" onClick={() => props.onPlay(true)}>Watch Auto</button>
          <button
            type="button" className="kf-btn kf-cmd-secondary kf-mods-trigger"
            data-testid="mods-drawer-toggle" data-has-mods={hasCustomMods} aria-expanded={modsOpen}
            onClick={() => setModsOpen((o) => !o)}
          >
            <SlidersHorizontal size={14} strokeWidth={1.6} aria-hidden="true" />
            <span>{modsLabel}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
