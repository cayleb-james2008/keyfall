import { Download, Play } from 'lucide-react';
import type {
  DifficultyStats,
  DifficultySummary,
  ModFlags,
  SongSummary,
} from '../types/beatmap';
import { getExportOszUrl } from '../api/client';
import { NpsSparkline } from './NpsSparkline';
import { formatCount, formatMapperLabel, formatStars, formatTime } from './format';

const MOD_LIST: Array<{ key: keyof ModFlags; label: string }> = [
  { key: 'auto', label: 'AUTO' },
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
      <section className="detail-stage" aria-label="Selected song telemetry">
        <div className="k-void" style={{ flex: 1 }}>
          <span>Select a track from the ledger to inspect telemetry</span>
        </div>
      </section>
    );
  }

  const ratePct = Math.max(0, Math.min(100, ((mods.rate - 0.5) / 1.5) * 100));
  const activeModCount = MOD_LIST.filter((m) => Boolean(mods[m.key])).length;
  const canExport = song.source !== 'starter';

  return (
    <section className="detail-stage" aria-label="Selected song telemetry">
      <div className="detail-hero">
        <div className="detail-cover-box">
          <img
            src={song.coverUrl || '/starter-songs/neon-horizon/cover.jpg'}
            alt={`${song.title} cover art`}
            className="detail-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.opacity = '0.12';
            }}
          />
        </div>
        <div style={{ minWidth: 0 }}>
          <h2 className="detail-title">{song.title}</h2>
          <p className="detail-artist">{song.artist}</p>
        </div>
      </div>

      <div className="star-hero">
        <div className="star-hero-figure" aria-label={`Difficulty ${diff.starRating.toFixed(2)} stars`}>
          {diff.starRating.toFixed(2)}
          <span className="star-hero-mark" aria-hidden="true">★</span>
        </div>
        <div className="star-hero-meta">
          <span className="k-plate k-plate--sm">
            {diff.mode === 'mania' ? '4K MANIA' : 'OSU! STD'}
          </span>
          <span className="star-hero-mapper" title={formatMapperLabel(song.source, diff.engine)}>
            {formatMapperLabel(song.source, diff.engine)}
          </span>
        </div>
      </div>

      <hr className="k-tail" aria-hidden="true" />

      <dl className="rail-ledger" aria-label="Beatmap technical metrics">
        <div className="k-leader">
          <dt className="k-leader-label">BPM</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{Math.round(diff.bpm)}</dd>
        </div>
        <div className="k-leader">
          <dt className="k-leader-label">Length</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{formatTime(diff.lengthMs || song.lengthMs)}</dd>
        </div>
        <div className="k-leader">
          <dt className="k-leader-label">Notes</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{formatCount(diff.objectCount)}</dd>
        </div>
        <div className="k-leader">
          <dt className="k-leader-label">Long Notes</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{diff.lnPercent.toFixed(0)}%</dd>
        </div>
        <div className="k-leader">
          <dt className="k-leader-label">OD / AR</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{diff.od.toFixed(1)} / {diff.ar.toFixed(1)}</dd>
        </div>
        <div className="k-leader">
          <dt className="k-leader-label">Mapper</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{formatMapperLabel(song.source, diff.engine)}</dd>
        </div>
        <div className="k-leader">
          <dt className="k-leader-label">Skin</dt>
          <span className="k-leader-dots" aria-hidden="true" />
          <dd className="k-leader-val">{activeSkinName}</dd>
        </div>
      </dl>

      <NpsSparkline bins={stats?.bins ?? []} peakNps={stats?.peakNps ?? diff.peakNps ?? 0} />

      <div>
        <div className="rail-section-label">
          <span>Difficulty</span>
          <span className="tabular">{song.difficulties.length} charts</span>
        </div>
        <div className="diff-strip" role="group" aria-label="Difficulties" style={{ marginTop: 5 }}>
          {song.difficulties.map((d) => (
            <button
              key={d.id}
              type="button"
              className="diff-pill"
              aria-pressed={diff.id === d.id}
              onClick={() => onSelectDiff(d.id)}
            >
              {!d.name.startsWith('4K') && !d.name.startsWith('Std') && (
                <span>{d.mode === 'mania' ? '4K' : 'Std'}</span>
              )}
              <strong>{d.name}</strong>
              <span className="diff-pill-star tabular">{formatStars(d.starRating)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mods-block">
        <div className="rail-section-label">
          <span>Modifiers</span>
          <span className="tabular">{activeModCount > 0 ? `${activeModCount} active` : 'Nomod'}</span>
        </div>
        <div className="mods-grid" role="group" aria-label="Gameplay mods">
          {MOD_LIST.map((m) => (
            <button
              key={m.key}
              type="button"
              className={`mod-chip${m.key === 'auto' ? ' mod-chip--auto' : ''}`}
              aria-pressed={Boolean(mods[m.key])}
              onClick={() => onToggleMod(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="rate-gauge">
          <div className="rate-gauge-head">
            <label htmlFor="speed-rate-slider">Speed Rate</label>
            <span className="rate-gauge-val tabular">{mods.rate.toFixed(2)}×</span>
          </div>
          <div className="rate-gauge-control">
            <div className="k-ruler-bar" aria-hidden="true">
              <div
                className={`k-ruler-fill${mods.rate !== 1 ? ' k-ruler-fill--ember' : ''}`}
                style={{ width: `${ratePct}%` }}
              />
              <div className="k-ruler-needle" style={{ left: `${ratePct}%` }} />
            </div>
            <input
              id="speed-rate-slider"
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={mods.rate}
              aria-label="Playback rate"
              className="rate-gauge-input"
              onChange={(e) => onRateChange(Number(e.target.value))}
            />
          </div>
          <div className="rate-gauge-ticks" aria-hidden="true">
            <span>0.50×</span>
            <span>1.00×</span>
            <span>1.50×</span>
            <span>2.00×</span>
          </div>
        </div>
      </div>

      <div className="detail-actions">
        <button
          type="button"
          className="k-plate play-cta"
          aria-label="PLAY (Enter)"
          onClick={() => onPlay(false)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Play size={15} fill="currentColor" aria-hidden="true" />
            PLAY
          </span>
          <kbd className="k-keycap k-keycap--inv">ENTER</kbd>
        </button>

        <div className={`detail-sub-actions${canExport ? '' : ' detail-sub-actions--single'}`}>
          <button type="button" className="k-btn" onClick={() => onPlay(true)}>
            Watch Auto
          </button>
          {canExport && (
            <a href={getExportOszUrl(song.id)} download className="k-btn">
              <Download size={12} aria-hidden="true" />
              Export .osz
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
