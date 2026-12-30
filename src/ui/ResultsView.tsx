import { RotateCcw, ArrowLeft, Play } from 'lucide-react';
import type { GameResult, JudgmentType } from '../types/replay';
import { formatAccuracy, formatScore, gradeColor, judgmentColor } from './format';
import { HitErrorScatter } from './HitErrorScatter';

interface ResultsViewProps {
  result: GameResult;
  onRetry: () => void;
  onWatchReplay: () => void;
  onBack: () => void;
}

const JUDGMENT_ORDER: JudgmentType[] = ['MAX', '300', '200', '100', '50', 'MISS'];
const JUDGMENT_LABEL: Record<JudgmentType, string> = {
  MAX: 'MARVELOUS',
  '300': 'PERFECT',
  '200': 'GREAT',
  '100': 'GOOD',
  '50': 'OK',
  MISS: 'MISS',
};

export function ResultsView({ result, onRetry, onWatchReplay, onBack }: ResultsViewProps) {
  const totalJudgments = Math.max(
    1,
    JUDGMENT_ORDER.reduce((sum, k) => sum + (result.judgments[k] ?? 0), 0)
  );
  const lengthMs = Math.max(
    1000,
    ...result.hitEvents.map((e) => e.targetTimeMs)
  );

  return (
    <main className="results-shell">
      <div className="results-container">
        <header className="results-header">
          <div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <span className="pill pill-cyan">
                {result.mode === 'mania' ? '4K Mania' : 'osu! Standard'}
              </span>
              <span className="pill">{result.difficultyName}</span>
              {result.failed && <span className="pill" style={{ color: '#fb7185' }}>Failed</span>}
            </div>
            <h1 className="results-title">{result.songTitle}</h1>
          </div>

          <div className="results-actions">
            <button type="button" onClick={onWatchReplay}>
              <Play size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Watch Replay
            </button>
            <button type="button" onClick={onRetry}>
              <RotateCcw size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Retry
            </button>
            <button type="button" className="btn-primary" onClick={onBack}>
              <ArrowLeft size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Back to Songs
            </button>
          </div>
        </header>

        <section className="results-hero-grid" aria-label="Score summary">
          <div className="grade-card">
            <div
              className="grade-emblem"
              style={{ color: gradeColor(result.grade) }}
              aria-label={`Grade ${result.grade}`}
            >
              {result.grade}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>
              {result.passed ? 'CLEARED' : 'TRY AGAIN'}
            </div>
          </div>

          <div className="results-stats-grid">
            <div className="stat-tile">
              <div className="stat-tile-label">Final Score</div>
              <div className="stat-tile-value tabular">{formatScore(result.score)}</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">Accuracy</div>
              <div className="stat-tile-value tabular">{formatAccuracy(result.accuracy)}</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">Max Combo</div>
              <div className="stat-tile-value tabular">{result.maxCombo}x</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">Unstable Rate</div>
              <div className="stat-tile-value tabular">{result.unstableRate.toFixed(1)} UR</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">Early / Late Mean</div>
              <div className="stat-tile-value tabular">
                {result.meanErrorMs >= 0 ? `+${result.meanErrorMs.toFixed(1)}` : result.meanErrorMs.toFixed(1)} ms
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">Hit Objects</div>
              <div className="stat-tile-value tabular">{result.hitEvents.length}</div>
            </div>
          </div>
        </section>

        <section className="results-panels" aria-label="Timing analysis">
          <div className="results-card">
            <h2 style={{ margin: '0 0 14px', fontSize: 15, fontFamily: 'var(--font-display)' }}>
              Judgment Breakdown
            </h2>
            {JUDGMENT_ORDER.map((key) => {
              const count = result.judgments[key] ?? 0;
              const pct = (count / totalJudgments) * 100;
              return (
                <div key={key} className="judgment-row">
                  <span style={{ color: judgmentColor(key), fontWeight: 600 }}>
                    {JUDGMENT_LABEL[key]}
                  </span>
                  <div className="judgment-bar-track">
                    <div
                      className="judgment-bar-fill"
                      style={{ width: `${pct}%`, background: judgmentColor(key) }}
                    />
                  </div>
                  <span className="tabular" style={{ textAlign: 'right' }}>
                    {count}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="results-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontFamily: 'var(--font-display)' }}>
                Hit-Error Scatter Plot
              </h2>
              <span className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                ±150 ms window · dashed = mean
              </span>
            </div>
            <HitErrorScatter
              hitEvents={result.hitEvents}
              lengthMs={lengthMs}
              meanErrorMs={result.meanErrorMs}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
