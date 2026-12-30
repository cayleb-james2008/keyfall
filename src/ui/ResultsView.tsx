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
  const lengthMs = Math.max(1000, ...result.hitEvents.map((e) => e.targetTimeMs));
  const meanLabel =
    result.meanErrorMs >= 0
      ? `+${result.meanErrorMs.toFixed(1)} ms`
      : `${result.meanErrorMs.toFixed(1)} ms`;

  return (
    <main className="results-shell" aria-label="Run telemetry debrief">
      <div className="results-container">
        <header className="k-head">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span className="k-plate k-plate--sm">{result.mode === 'mania' ? '4K MANIA' : 'STANDARD'}</span>
              <span className="k-badge">{result.difficultyName}</span>
              <span className={result.passed ? 'k-badge k-badge--up' : 'k-badge k-badge--down'}>
                {result.passed ? 'CLEARED' : 'FAILED'}
              </span>
              {result.mods.auto && <span className="k-badge k-badge--ember">AUTO</span>}
            </div>
            <h1 className="results-title" style={{ margin: 0, textTransform: 'none', letterSpacing: '-0.02em' }}>
              {result.songTitle}
            </h1>
          </div>
          <small className="tabular">DEBRIEF // TELEMETRY</small>
        </header>

        <div className="results-main-grid">
          <section style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }} aria-label="Score summary">
            <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: 20, alignItems: 'center', paddingBottom: 16, borderBottom: '1px solid var(--hair)' }}>
              <div
                className="grade-emblem"
                style={{ color: gradeColor(result.grade), fontSize: 104 }}
                aria-label={`Grade ${result.grade}`}
              >
                {result.grade}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <span className="field-label">Accuracy</span>
                <div className="results-big-readout tabular">{formatAccuracy(result.accuracy)}</div>
                <span className="field-label" style={{ marginTop: 4 }}>Score</span>
                <div className="tabular" style={{ fontFamily: 'var(--font-figure)', fontSize: 28, fontWeight: 700, lineHeight: 1, color: 'var(--soft)' }}>
                  {formatScore(result.score)}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }} aria-label="Judgment breakdown">
              <span className="field-label" style={{ marginBottom: 2 }}>Judgment Ledger</span>
              {JUDGMENT_ORDER.map((key) => {
                const count = result.judgments[key] ?? 0;
                const pct = (count / totalJudgments) * 100;
                return (
                  <div key={key} className="k-leader">
                    <span className="k-leader-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <span className="k-dot" style={{ background: judgmentColor(key) }} aria-hidden="true" />
                      <span>{JUDGMENT_LABEL[key]}</span>
                    </span>
                    <span className="k-leader-dots" aria-hidden="true" />
                    <span className="k-leader-val">
                      {count} <span style={{ color: 'var(--dim)', fontSize: 11 }}>({pct.toFixed(1)}%)</span>
                    </span>
                  </div>
                );
              })}

              <hr className="k-tail" style={{ margin: '8px 0' }} />

              <div className="k-leader">
                <span className="k-leader-label">MAX COMBO</span>
                <span className="k-leader-dots" aria-hidden="true" />
                <span className="k-leader-val">{result.maxCombo}x</span>
              </div>
              <div className="k-leader">
                <span className="k-leader-label">UNSTABLE RATE</span>
                <span className="k-leader-dots" aria-hidden="true" />
                <span className="k-leader-val">{result.unstableRate.toFixed(1)} UR</span>
              </div>
              <div className="k-leader">
                <span className="k-leader-label">MEAN OFFSET</span>
                <span className="k-leader-dots" aria-hidden="true" />
                <span className="k-leader-val">{meanLabel}</span>
              </div>
              <div className="k-leader">
                <span className="k-leader-label">HIT OBJECTS</span>
                <span className="k-leader-dots" aria-hidden="true" />
                <span className="k-leader-val">{result.hitEvents.length}</span>
              </div>
            </div>
          </section>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }} aria-label="Timing scatter oscilloscope">
            <div className="k-frame k-frame--solid">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontFamily: 'var(--font-wide)', fontSize: 13.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink)' }}>
                  Hit-Error Scatter Oscilloscope
                </h2>
                <span className="tabular" style={{ fontSize: 11, color: 'var(--dim)' }}>
                  ±150 MS · {result.hitEvents.length} EVENTS
                </span>
              </div>
              <HitErrorScatter
                hitEvents={result.hitEvents}
                lengthMs={lengthMs}
                meanErrorMs={result.meanErrorMs}
              />
            </div>

            <div className="results-actions">
              <button type="button" className="k-plate" style={{ height: 38, padding: '0 20px' }} onClick={onWatchReplay}>
                WATCH REPLAY
              </button>
              <button type="button" className="k-btn" style={{ height: 38, padding: '0 18px' }} onClick={onRetry}>
                RETRY
              </button>
              <button type="button" className="k-btn" style={{ height: 38, padding: '0 18px' }} onClick={onBack}>
                SONG SELECT
              </button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
