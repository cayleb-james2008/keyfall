import { useEffect, useState } from 'react';
import { Disc3, Sparkles, Zap } from 'lucide-react';
import type { GameResult, JudgmentType } from '../types/replay';
import { formatAccuracy, formatScore, gradeColor, judgmentColor } from './format';
import { classifyAccomplishment } from '../core/accomplishment';
import { getResultsVerdict, tierToSovereignMood } from '../lore/sovereignSpeech';
import { AccomplishmentCrest } from './AccomplishmentCrest';
import { SovereignHologram } from './SovereignHologram';
import { HitErrorScatter } from './HitErrorScatter';

export interface CircuitRewardSummary {
  pulseEarned: string;
  livePulse?: string;
  hzEarned: string;
  shardsEarned: number;
  overdriveAfter: number;
  customVerified: boolean;
  rivalBroken?: boolean;
  rivalName?: string;
  duelPlayed?: boolean;
  duelWon?: boolean;
  duelKo?: boolean;
  canSlot: boolean;
  alreadySlotted?: boolean;
  onSlotDeck?: () => void;
}

interface ResultsViewProps {
  result: GameResult;
  coverUrl?: string;
  rewardSummary?: CircuitRewardSummary | null;
  reduceMotion?: boolean;
  onRetry: () => void;
  onWatchReplay: () => void;
  onOpenCircuit?: () => void;
  onBack: () => void;
}

const JUDGMENT_ORDER: JudgmentType[] = ['MAX', '300', '200', '100', '50', 'MISS'];
const JUDGMENT_LABEL: Record<JudgmentType, string> = {
  MAX: 'Marvelous', '300': 'Perfect', '200': 'Great', '100': 'Good', '50': 'OK', MISS: 'Miss',
};

export function ResultsView({
  result, coverUrl, rewardSummary, reduceMotion = false, onRetry, onWatchReplay, onOpenCircuit, onBack,
}: ResultsViewProps) {
  const [justSlotted, setJustSlotted] = useState(false);
  const acc = classifyAccomplishment(result);
  const verdict = getResultsVerdict(result, acc.tier);
  const [verdictChars, setVerdictChars] = useState(reduceMotion ? verdict.length : 0);

  useEffect(() => {
    if (reduceMotion) { setVerdictChars(verdict.length); return; }
    setVerdictChars(0);
    let idx = 0;
    const id = window.setInterval(() => {
      idx += 1; setVerdictChars(idx);
      if (idx >= verdict.length) window.clearInterval(id);
    }, 24);
    return () => window.clearInterval(id);
  }, [verdict, reduceMotion]);
  const verdictTyping = !reduceMotion && verdictChars < verdict.length;
  const totalJudgments = Math.max(1, JUDGMENT_ORDER.reduce((sum, k) => sum + (result.judgments[k] ?? 0), 0));
  const lengthMs = Math.max(1000, ...result.hitEvents.map((e) => e.targetTimeMs));
  const meanLabel = `${result.meanErrorMs >= 0 ? '+' : ''}${result.meanErrorMs.toFixed(1)} ms`;
  const isSlotted = Boolean(rewardSummary?.alreadySlotted || justSlotted);

  const handleSlotDeck = () => {
    if (!rewardSummary?.onSlotDeck || isSlotted) return;
    rewardSummary.onSlotDeck();
    setJustSlotted(true);
  };

  return (
    <main
      className="kf-results-shell"
      aria-label="Run results summary"
      data-tier={acc.tier}
      data-reduce-motion={reduceMotion ? 'true' : 'false'}
    >
      {coverUrl && (
        <div className="kf-results-backdrop" style={{ backgroundImage: `url(${coverUrl})` }} aria-hidden="true" />
      )}
      <div className="kf-results-scrim" aria-hidden="true" />

      <div className="kf-results-inner">
        <header className="kf-results-head">
          <div style={{ minWidth: 0 }}>
            <div className="kf-results-badges">
              <span className="kf-badge">{result.mode === 'mania' ? '4K Mania' : 'Standard'}</span>
              <span className="kf-badge">{result.difficultyName}</span>
              <span className={result.passed ? 'kf-badge kf-badge--ok' : 'kf-badge kf-badge--accent'}>
                {result.passed ? 'Cleared' : 'Failed'}
              </span>
              {result.mods.auto && <span className="kf-badge kf-badge--warn">Auto</span>}
              {rewardSummary?.duelPlayed && (
                <span
                  className={rewardSummary.duelWon ? 'kf-badge kf-badge--ok' : 'kf-badge kf-badge--accent'}
                  data-testid="results-duel-outcome"
                >
                  {rewardSummary.duelKo
                    ? `DUEL KO · ${rewardSummary.rivalName ?? 'RIVAL'} BROKEN`
                    : rewardSummary.duelWon
                    ? `DUEL WON · ${rewardSummary.rivalName ?? 'RIVAL'} DEFEATED`
                    : `DUEL LOST · REMATCH ${rewardSummary.rivalName ?? 'RIVAL'}`}
                </span>
              )}
              {!rewardSummary?.duelPlayed && rewardSummary?.rivalBroken && (
                <span className="kf-badge kf-badge--accent" data-testid="results-rival-broken">
                  RIVAL BROKEN{rewardSummary.rivalName ? ` · ${rewardSummary.rivalName}` : ''}
                </span>
              )}
              {rewardSummary?.customVerified && (
                <span className="kf-badge kf-badge--ok" data-testid="results-custom-verified">
                  CUSTOM VERIFIED
                </span>
              )}
            </div>
            <h1 className="kf-results-title">{result.songTitle}</h1>
          </div>
          <span className="kf-modal-sub tabular">{result.hitEvents.length} Objects</span>
        </header>

        <div className="kf-results-grid">
          <section style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }} aria-label="Score summary">
            <div className="kf-accomplishment-banner" data-testid="results-accomplishment" data-tier={acc.tier}>
              <SovereignHologram
                size="compact"
                mood={tierToSovereignMood(acc.tier)}
                speaking={verdictTyping}
                speakingChar={verdict[verdictChars - 1]}
                charIndex={verdictChars}
                reduceMotion={reduceMotion}
              />
              <AccomplishmentCrest tier={acc.tier} size="badge" animated={!reduceMotion} />
              <div className="kf-accomplishment-copy">
                <div className="kf-accomplishment-row">
                  <span className="kf-accomplishment-stamp">{acc.stamp}</span>
                  <span className="kf-accomplishment-headline">{acc.headline}</span>
                </div>
                <span className="kf-accomplishment-subline">{reduceMotion ? verdict : verdict.slice(0, verdictChars)}</span>
              </div>
            </div>

            <div className="kf-results-hero">
              <div className="kf-grade-glyph" style={{ color: gradeColor(result.grade) }} aria-label={`Grade ${result.grade}`}>
                {result.grade}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <span className="kf-field-label">Accuracy</span>
                <div className="kf-results-acc">{formatAccuracy(result.accuracy)}</div>
                <span className="kf-field-label" style={{ marginTop: 4 }}>Score</span>
                <div className="kf-results-score tabular">{formatScore(result.score)}</div>
              </div>
            </div>

            <div className="kf-judge-list" aria-label="Judgment breakdown">
              <span className="kf-field-label" style={{ marginBottom: 2 }}>Judgments</span>
              {JUDGMENT_ORDER.map((key) => {
                const count = result.judgments[key] ?? 0;
                const pct = (count / totalJudgments) * 100;
                return (
                  <div key={key} className="kf-judge-row">
                    <span className="kf-judge-label">
                      <span className="kf-dot" style={{ background: judgmentColor(key) }} aria-hidden="true" />
                      <span>{JUDGMENT_LABEL[key]}</span>
                    </span>
                    <div className="kf-judge-track" aria-hidden="true">
                      <div className="kf-judge-fill" style={{ width: `${count > 0 ? Math.max(2, pct) : 0}%`, background: judgmentColor(key) }} />
                    </div>
                    <span className="kf-judge-count tabular">
                      {count} <span style={{ color: 'var(--ink-3)', fontSize: 10.5 }}>({pct.toFixed(0)}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="kf-results-stats-row" aria-label="Run timing metrics">
              <div className="kf-stat-cell">
                <span className="kf-stat-label">Max Combo</span>
                <span className="kf-stat-val tabular">{result.maxCombo}x</span>
              </div>
              <div className="kf-stat-cell">
                <span className="kf-stat-label">Unstable Rate</span>
                <span className="kf-stat-val tabular">{result.unstableRate.toFixed(1)} UR</span>
              </div>
              <div className="kf-stat-cell">
                <span className="kf-stat-label">Mean Offset</span>
                <span className="kf-stat-val tabular">{meanLabel}</span>
              </div>
            </div>
          </section>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }} aria-label="Hit-Error Scatter Timeline">
            <div className="kf-scatter-panel">
              <div className="kf-scatter-head">
                <h2 className="kf-modal-title" style={{ fontSize: 15 }}>Hit-Error Scatter Timeline</h2>
                <span className="tabular" style={{ fontSize: 11, color: 'var(--ink-2)' }}>
                  ±150 ms · {result.hitEvents.length} events
                </span>
              </div>
              <HitErrorScatter hitEvents={result.hitEvents} lengthMs={lengthMs} meanErrorMs={result.meanErrorMs} />
            </div>

            {rewardSummary && (
              <div className="kf-reward-panel" data-testid="results-circuit-reward">
                <div className="kf-scatter-head">
                  <span className="kf-field-label" style={{ color: 'var(--cyan)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Zap size={12} aria-hidden="true" /> Circuit Rewards
                  </span>
                  <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    {rewardSummary.rivalBroken && (
                      <span className="kf-badge kf-badge--accent">RIVAL BROKEN</span>
                    )}
                    {rewardSummary.customVerified && (
                      <span className="kf-badge kf-badge--ok">
                        <Sparkles size={10} aria-hidden="true" /> Verified &ge;90%
                      </span>
                    )}
                  </div>
                </div>

                <div className="kf-reward-metrics">
                  <div className="kf-stat-cell">
                    <span className="kf-stat-label">Pulse Earned</span>
                    <span className="kf-stat-val tabular" style={{ color: '#FBBF24' }}>
                      +{rewardSummary.pulseEarned || rewardSummary.hzEarned}
                    </span>
                  </div>
                  <div className="kf-stat-cell">
                    <span className="kf-stat-label">Live Hits</span>
                    <span className="kf-stat-val tabular" style={{ color: 'var(--cyan)' }}>
                      +{rewardSummary.livePulse ?? '0'}
                    </span>
                  </div>
                  <div className="kf-stat-cell">
                    <span className="kf-stat-label">Streak Boost</span>
                    <span className="kf-stat-val tabular" style={{ color: rewardSummary.overdriveAfter > 1.05 ? 'var(--accent)' : 'var(--ink)' }}>
                      {rewardSummary.overdriveAfter.toFixed(2)}×
                    </span>
                  </div>
                </div>

                {(rewardSummary.canSlot || onOpenCircuit) && (
                  <div className="kf-results-actions" style={{ justifyContent: 'space-between' }}>
                    {rewardSummary.canSlot && rewardSummary.onSlotDeck ? (
                      <button
                        type="button"
                        className={isSlotted ? 'kf-btn kf-btn--sm' : 'kf-btn kf-btn--sm kf-btn--accent'}
                        data-testid="results-slot-deck"
                        disabled={isSlotted}
                        onClick={handleSlotDeck}
                      >
                        <Disc3 size={13} aria-hidden="true" />
                        {isSlotted ? 'Slotted on Phantom Deck' : 'Slot on Phantom Deck'}
                      </button>
                    ) : <span />}
                    {onOpenCircuit && (
                      <button type="button" className="kf-btn kf-btn--sm" data-testid="results-open-circuit" onClick={onOpenCircuit}>
                        Open Circuit
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="kf-results-actions">
              <button type="button" className="kf-btn-primary" style={{ height: 40, padding: '0 22px' }} onClick={onWatchReplay}>Watch Replay</button>
              <button type="button" className="kf-btn" style={{ height: 40, padding: '0 18px' }} onClick={onRetry}>Retry</button>
              <button type="button" className="kf-btn" style={{ height: 40, padding: '0 18px' }} onClick={onBack}>Song Select</button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
