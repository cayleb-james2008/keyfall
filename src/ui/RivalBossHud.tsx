import { useEffect, useRef, useState } from 'react';
import type { EraNumber } from '../incremental/types';
import { FALLBACK_ERA_COVERS } from '../incremental/rivalTracks';

export interface RivalBossHudProps {
  era: EraNumber;
  name: string;
  plateUrl?: string;
  hp: number;
  maxHp: number;
  broken: boolean;
  reduceMotion?: boolean;
}

export function RivalBossHud({
  era,
  name,
  plateUrl,
  hp,
  maxHp,
  broken,
  reduceMotion = false,
}: RivalBossHudProps) {
  const safeMax = Math.max(1, maxHp);
  const clampedHp = Math.max(0, Math.min(safeMax, hp));
  const pct = (clampedHp / safeMax) * 100;
  const pctRounded = Math.ceil(pct);

  const prevHpRef = useRef(clampedHp);
  const [ghostPct, setGhostPct] = useState(pct);
  const [hitKey, setHitKey] = useState(0);

  useEffect(() => {
    const prev = prevHpRef.current;
    prevHpRef.current = clampedHp;
    if (clampedHp < prev) {
      if (!reduceMotion) setHitKey((k) => k + 1);
      const id = window.setTimeout(() => setGhostPct(pct), 45);
      return () => window.clearTimeout(id);
    }
    setGhostPct(pct);
  }, [clampedHp, pct, reduceMotion]);

  const portraitSrc = plateUrl || FALLBACK_ERA_COVERS[era] || FALLBACK_ERA_COVERS[1];
  const isBroken = broken || clampedHp <= 0;

  return (
    <section
      className="kf-rb-hud"
      data-testid="rival-boss-hud"
      data-broken={isBroken}
      aria-label={`Rival showdown against ${name}`}
    >
      <div
        key={reduceMotion ? 0 : hitKey}
        className="kf-rb-card"
        data-hit={!reduceMotion && hitKey > 0}
        data-broken={isBroken}
      >
        <div className="kf-rb-portrait-frame">
          <img
            src={portraitSrc}
            alt=""
            className="kf-rb-portrait"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
          />
          <span className="kf-rb-era tabular">E{era}</span>
        </div>

        <div className="kf-rb-col">
          <div className="kf-rb-head">
            <span className="kf-rb-label">
              <span className="kf-rb-tag">RIVAL</span>
              <span className="kf-rb-name">{name}</span>
            </span>
            <span className="kf-rb-pct tabular" data-testid="rival-hp-pct">
              {isBroken ? '0%' : `${pctRounded}%`}
            </span>
          </div>

          <div
            className="kf-rb-track"
            role="progressbar"
            aria-label={`${name} Sync Bar`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={isBroken ? 0 : pctRounded}
          >
            <div
              className="kf-rb-ghost"
              style={{
                width: `${ghostPct.toFixed(2)}%`,
                transition: reduceMotion ? 'none' : 'width 350ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
            <div
              className="kf-rb-fill"
              style={{ width: `${(isBroken ? 0 : pct).toFixed(2)}%` }}
            />
          </div>
        </div>
      </div>

      {isBroken && (
        <div className="kf-rb-broken" role="status" data-testid="rival-broken-banner">
          <span className="kf-rb-broken-title">RIVAL BROKEN</span>
          <span className="kf-rb-broken-sub">{name} DEFEATED</span>
        </div>
      )}
    </section>
  );
}
