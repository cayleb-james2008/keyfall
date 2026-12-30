import { Play, Download, Bot } from 'lucide-react';
import type {
  DifficultyStats,
  DifficultySummary,
  ModFlags,
  SongSummary,
} from '../types/beatmap';
import { getExportOszUrl } from '../api/client';
import { NpsSparkline } from './NpsSparkline';
import { formatStars, formatTime } from './format';

const MOD_LIST: Array<{ key: keyof ModFlags; label: string }> = [
  { key: 'auto', label: 'Auto' },
  { key: 'doubleTime', label: 'DT' },
  { key: 'nightcore', label: 'NC' },
  { key: 'halfTime', label: 'HT' },
  { key: 'mirror', label: 'MR' },
  { key: 'noFail', label: 'NF' },
  { key: 'hardRock', label: 'HR' },
  { key: 'easy', label: 'EZ' },
];

interface SongDetailStageProps {
  song: SongSummary | null;
  diff: DifficultySummary | null;
  mods: ModFlags;
  activeSkinName: string;
  stats: DifficultyStats | null;
  onSelectDiff: (diffId: string) => void;
  onToggleMod: (mod: keyof ModFlags) => void;
  onRateChange: (rate: number) => void;
  onPlay: (auto?: boolean) => void;
}

export function SongDetailStage({
  song,
  diff,
  mods,
  activeSkinName,
  stats,
  onSelectDiff,
  onToggleMod,
  onRateChange,
  onPlay,
}: SongDetailStageProps) {
  if (!song || !diff) {
    return (
      <section className="detail-stage" aria-label="Selected song details">
        <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Select a song to inspect its difficulty curve and start playing.
        </div>
      </section>
    );
  }

  return (
    <section className="detail-stage" aria-label="Selected song details">
      <div className="detail-hero">
        <img
          src={song.coverUrl || '/starter-songs/neon-horizon/cover.jpg'}
          alt={`${song.title} cover art`}
          className="detail-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.opacity = '0.15';
          }}
        />
        <div style={{ minWidth: 0 }}>
          <h2 className="detail-title">{song.title}</h2>
          <p className="detail-artist">{song.artist}</p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className="pill pill-cyan">{diff.mode === 'mania' ? '4K Mania' : 'osu! Standard'}</span>
            <span className="pill tabular">{formatStars(diff.starRating)}</span>
            <span className="pill">Skin: {activeSkinName}</span>
            {diff.engine && <span className="pill">{diff.engine}</span>}
          </div>
        </div>
      </div>

      <div className="diff-strip" role="group" aria-label="Difficulties">
        {song.difficulties.map((d) => (
          <button
            key={d.id}
            type="button"
            className="diff-pill"
            aria-pressed={diff.id === d.id}
            onClick={() => onSelectDiff(d.id)}
          >
            {!d.name.startsWith('4K') && !d.name.startsWith('Std') && (
              <span style={{ opacity: 0.7 }}>{d.mode === 'mania' ? '4K' : 'Std'}</span>
            )}
            <strong>{d.name}</strong>
            <span className="tabular" style={{ color: 'var(--accent-amber)' }}>
              {formatStars(d.starRating)}
            </span>
          </button>
        ))}
      </div>

      <div className="metrics-row">
        <div className="metric-cell">
          <div className="metric-label">BPM</div>
          <div className="metric-val tabular">{Math.round(diff.bpm)}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Length</div>
          <div className="metric-val tabular">{formatTime(diff.lengthMs || song.lengthMs)}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Objects</div>
          <div className="metric-val tabular">{diff.objectCount}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">LN %</div>
          <div className="metric-val tabular">{diff.lnPercent.toFixed(0)}%</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">OD</div>
          <div className="metric-val tabular">{diff.od.toFixed(1)}</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">AR</div>
          <div className="metric-val tabular">{diff.ar.toFixed(1)}</div>
        </div>
      </div>

      <NpsSparkline bins={stats?.bins ?? []} peakNps={stats?.peakNps ?? diff.peakNps ?? 0} />

      <div className="mods-grid" role="group" aria-label="Gameplay mods">
        {MOD_LIST.map((m) => (
          <button
            key={m.key}
            type="button"
            className="mod-chip"
            aria-pressed={Boolean(mods[m.key])}
            onClick={() => onToggleMod(m.key)}
          >
            {m.label}
          </button>
        ))}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            marginLeft: 6,
            color: 'var(--text-secondary)',
          }}
        >
          <span className="tabular">{mods.rate.toFixed(2)}×</span>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={mods.rate}
            aria-label="Playback rate"
            onChange={(e) => onRateChange(Number(e.target.value))}
            style={{ width: 92 }}
          />
        </label>
      </div>

      <div className="detail-actions">
        <button type="button" className="btn-primary play-cta" onClick={() => onPlay(false)}>
          <Play size={17} fill="currentColor" />
          PLAY (Enter)
        </button>
        <button type="button" onClick={() => onPlay(true)}>
          <Bot size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
          Watch Auto
        </button>
        {song.source !== 'starter' && (
          <a
            href={getExportOszUrl(song.id)}
            download
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontSize: 13,
            }}
          >
            <Download size={14} />
            Export .osz
          </a>
        )}
      </div>
    </section>
  );
}
