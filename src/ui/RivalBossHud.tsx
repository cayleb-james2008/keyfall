import { useEffect, useRef, useState } from 'react';
import type { EraNumber } from '../incremental/types';
import { FALLBACK_ERA_COVERS } from '../incremental/rivalTracks';
import type { DuelRenderState } from '../render/rivalHighway';

export interface RivalBossHudProps {
  era: EraNumber;
  name: string;
  plateUrl?: string;
  hp: number;
  maxHp: number;
  broken: boolean;
  playerCombo?: number;
  duel?: (DuelRenderState & { clashRemainingSec: number; won: boolean; playerBroken: boolean }) | null;
  reduceMotion?: boolean;
}

export function RivalBossHud({
  era,
  name,
  plateUrl,
  hp,
  maxHp,
  broken,
  playerCombo = 0,
  duel,
  reduceMotion = false,
}: RivalBossHudProps) {
  const safeMax = Math.max(1, maxHp);
  const dominance = duel
    ? Math.max(0, Math.min(100, duel.dominance))
    : Math.max(0, Math.min(100, (1 - Math.max(0, Math.min(safeMax, hp)) / safeMax) * 100));
  const youPct = Math.round(dominance);
  const rivalCombo = duel?.rivalCombo ?? 0;
  const rivalAcc = duel?.rivalAccuracy ?? 100;
  const clashActive = Boolean(duel?.clashActive);
  const isBroken = broken || Boolean(duel?.rivalBroken) || dominance >= 100;
  const playerLost = Boolean(duel?.playerBroken);

  const prevDomRef = useRef(dominance);
  const [hitKey, setHitKey] = useState(0);
  useEffect(() => {
    const prev = prevDomRef.current;
    prevDomRef.current = dominance;
    if (!reduceMotion && Math.abs(dominance - prev) >= 1.2) {
      setHitKey((k) => k + 1);
    }
  }, [dominance, reduceMotion]);

  const portraitSrc = plateUrl || FALLBACK_ERA_COVERS[era] || FALLBACK_ERA_COVERS[1];

  return (
    <section
      className="kf-rb-hud kf-rb-hud--duel"
      data-testid="rival-boss-hud"
      data-clash={clashActive}
      data-broken={isBroken}
      aria-label={`1v1 Duel against ${name}`}
    >
      <div
        key={reduceMotion ? 0 : hitKey}
        className="kf-duel-bar"
        data-hit={!reduceMotion && hitKey > 0}
        data-clash={clashActive}
        data-broken={isBroken}
      >
        <div className="kf-duel-side kf-duel-side--you">
          <span className="kf-duel-who">YOU</span>
          <span className="kf-duel-stat tabular">{youPct}% · {playerCombo}x</span>
        </div>

        <div className="kf-duel-center">
          <div className="kf-rb-portrait-frame kf-duel-cover">
            <img
              src={portraitSrc}
              alt=""
              className="kf-rb-portrait"
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
            />
          </div>
          {clashActive ? (
            <span className="kf-duel-clash-pill tabular" data-testid="duel-clash-badge">
              CLASH · 2×
            </span>
          ) : (
            <span className="kf-duel-vs">VS</span>
          )}
        </div>

        <div className="kf-duel-side kf-duel-side--rival">
          <span className="kf-duel-who kf-duel-who--rival">{name}</span>
          <span className="kf-duel-stat tabular" data-testid="rival-hp-pct">
            {rivalCombo}x · {rivalAcc.toFixed(0)}%
          </span>
        </div>

        <div
          className="kf-duel-tug"
          role="progressbar"
          aria-label={`Duel dominance vs ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={youPct}
        >
          <div className="kf-duel-fill-you" style={{ width: `${dominance.toFixed(2)}%` }} />
          <div className="kf-duel-fill-rival" style={{ width: `${(100 - dominance).toFixed(2)}%` }} />
          <div className="kf-duel-mid-tick" aria-hidden="true" />
          <div className="kf-duel-needle" style={{ left: `${dominance.toFixed(2)}%` }} aria-hidden="true" />
        </div>
      </div>

      {isBroken && (
        <div className="kf-rb-broken" role="status" data-testid="rival-broken-banner">
          <span className="kf-rb-broken-title">KO · RIVAL BROKEN</span>
          <span className="kf-rb-broken-sub">{name} DEFEATED</span>
        </div>
      )}
      {!isBroken && playerLost && (
        <div className="kf-rb-broken kf-rb-broken--lost" role="status" data-testid="rival-lost-banner">
          <span className="kf-rb-broken-title">{name} OVERPOWERED</span>
          <span className="kf-rb-broken-sub">KEEP FIGHTING</span>
        </div>
      )}
    </section>
  );
}
