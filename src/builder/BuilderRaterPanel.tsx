import { AlertTriangle, CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react';
import type { BuilderRating } from './builderTypes';

interface BuilderRaterPanelProps {
  rating: BuilderRating;
  hasVerified: boolean;
}

const tierOf = (score: number): 'high' | 'mid' | 'low' =>
  Math.round(score * 100) >= 65 ? 'high' : Math.round(score * 100) >= 35 ? 'mid' : 'low';

export function BuilderRaterPanel({ rating, hasVerified }: BuilderRaterPanelProps) {
  const integrityPct = Math.round(rating.integrityScore * 100);
  const tier = tierOf(rating.integrityScore);
  const syncOk = rating.gatesPassed !== false && (rating.flamCount ?? 0) === 0 && (rating.beatErrMs ?? 0) <= 12;

  return (
    <section className="kfb-rater" aria-label="Live self-rating">
      <div className="kfb-row-between">
        <span className="kfb-rater-title"><Sparkles size={13} /> Live Self-Rater</span>
        <span className={`kf-badge ${rating.source === 'backend' ? 'kf-badge--cyan' : ''}`}>
          {rating.source === 'backend' ? 'rosu-pp' : 'local est'}
        </span>
      </div>
      <div className="kfb-row-between">
        <span className={`kf-badge tabular ${syncOk ? 'kf-badge--ok' : 'kf-badge--warn'}`}>
          SYNC {(rating.beatErrMs ?? 0).toFixed(1)}ms · {rating.flamCount ?? 0} FLAMS
        </span>
        {(rating.maxConcurrentLns ?? 0) > 2 && (
          <span className="kf-badge kf-badge--warn tabular">LN {rating.maxConcurrentLns}/2</span>
        )}
      </div>
      <div className="kfb-metrics">
        <div className="kfb-metric"><span className="kfb-label">Raw Stars</span><strong className="tabular">{rating.stars.toFixed(2)}★</strong></div>
        <div className="kfb-metric"><span className="kfb-label">Effective</span><strong className="tabular kfb-cyan">{rating.effectiveStars.toFixed(2)}★</strong></div>
        <div className="kfb-metric"><span className="kfb-label">Pulse / Min</span><strong className="tabular" style={{ whiteSpace: 'nowrap' }}>{rating.baseYieldPerMin.toFixed(1)}/m</strong></div>
      </div>
      <div className="kfb-integrity">
        <div className="kfb-row-between"><span className="kfb-label">Integrity Score</span><span className={`tabular kfb-int-val kfb-int-val--${tier}`}>{integrityPct}%</span></div>
        <div className="kfb-bar-track"><div className="kfb-bar-fill" data-tier={tier} style={{ width: `${integrityPct}%` }} /></div>
      </div>
      {rating.flags.length > 0 ? (
        <ul className="kfb-flags">{rating.flags.map((f) => <li key={f}><AlertTriangle size={12} /> {f}</li>)}</ul>
      ) : (
        <div className="kfb-clean-note"><CheckCircle2 size={13} /> Clean pattern — full Pulse yield eligible.</div>
      )}
      <div className="kfb-gate-note">
        <ShieldCheck size={13} /><span>Clear ≥ 90% to Activate for Phantom Deck slotting.</span>
        {hasVerified && <span className="kf-badge kf-badge--ok">Verified</span>}
      </div>
    </section>
  );
}
