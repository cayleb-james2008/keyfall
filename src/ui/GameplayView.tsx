import { useEffect, useRef } from 'react';
import type { GameSnapshot } from '../types/replay';
import { formatAccuracy, formatScore, gradeColor } from './format';

interface GameplayViewProps {
  snapshot: GameSnapshot;
  songTitle: string;
  difficultyName: string;
  offsetToast: string | null;
  paused: boolean;
  canvasHostRef: React.RefObject<HTMLDivElement | null>;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onOpenCalibration: () => void;
  onExit: () => void;
}

export function GameplayView({
  snapshot,
  songTitle,
  difficultyName,
  offsetToast,
  paused,
  canvasHostRef,
  onPause,
  onResume,
  onRetry,
  onOpenCalibration,
  onExit,
}: GameplayViewProps) {
  const pauseDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = pauseDialogRef.current;
    if (!dialog) return;
    if (paused && !dialog.open) dialog.showModal();
    else if (!paused && dialog.open) dialog.close();
  }, [paused]);

  const progressPct = Math.max(0, Math.min(100, snapshot.progress * 100));
  const hpPct = Math.max(0, Math.min(100, snapshot.hp));

  return (
    <main className="kf-gameplay-shell" aria-label="Active rhythm gameplay">
      <div className="kf-hud-progress" aria-hidden="true">
        <div className="kf-hud-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <div ref={canvasHostRef} className="kf-gameplay-canvas" />

      <header className="kf-hud-top">
        <div className="kf-hud-left">
          <div className="kf-hud-hp-row">
            <div
              className="kf-hud-hp-track"
              role="progressbar"
              aria-valuenow={Math.round(hpPct)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Health"
            >
              <div className="kf-hud-hp-fill" data-low={hpPct < 30} style={{ width: `${hpPct}%` }} />
            </div>
            <span className="kf-hud-hp-val tabular" data-low={hpPct < 30}>
              {Math.round(hpPct)}%
            </span>
          </div>

          <div className="kf-hud-track">
            <span className="kf-badge">{snapshot.mode === 'mania' ? '4K' : 'Std'}</span>
            <span>{songTitle}</span>
            <span className="kf-hud-diff">{difficultyName}</span>
            {snapshot.mods.auto && (
              <span className="kf-badge kf-badge--accent">Auto</span>
            )}
          </div>
        </div>

        <div className="kf-hud-score-wrap">
          <div className="kf-hud-score tabular">{formatScore(snapshot.score)}</div>
          <div className="kf-hud-acc">
            <span className="tabular">{formatAccuracy(snapshot.accuracy)}</span>
            <span
              className="kf-badge"
              style={{ borderColor: gradeColor(snapshot.grade), color: gradeColor(snapshot.grade) }}
            >
              {snapshot.grade}
            </span>
          </div>
        </div>
      </header>

      {offsetToast && (
        <div className="kf-hud-toast tabular" role="status" aria-live="polite">
          {offsetToast}
        </div>
      )}

      <div className="kf-hud-tips" aria-hidden="true">
        <kbd className="kf-keycap">ESC</kbd> <span>Pause</span>
        <span>·</span>
        <kbd className="kf-keycap">~</kbd> <span>Retry</span>
        <span>·</span>
        <kbd className="kf-keycap">-</kbd>
        <kbd className="kf-keycap">=</kbd> <span>Offset</span>
        {snapshot.mode === 'mania' && (
          <>
            <span>·</span>
            <kbd className="kf-keycap">F3</kbd>
            <kbd className="kf-keycap">F4</kbd> <span>Speed</span>
          </>
        )}
      </div>

      <button
        type="button"
        className="kf-btn kf-btn--sm kf-hud-pause"
        onClick={onPause}
        aria-label="Pause gameplay"
      >
        Pause
      </button>

      <dialog
        ref={pauseDialogRef}
        className="kf-dialog kf-pause-dialog"
        aria-labelledby="pause-modal-title"
        onCancel={(e) => { e.preventDefault(); onResume(); }}
      >
        <div className="kf-modal-head">
          <h2 id="pause-modal-title" className="kf-modal-title">Paused</h2>
          <span className="kf-badge tabular">{progressPct.toFixed(0)}%</span>
        </div>
        <div className="kf-modal-body">
          <div className="kf-pause-stack">
            <button type="button" className="kf-btn-primary" style={{ height: 40, width: '100%' }} onClick={onResume}>
              Resume
            </button>
            <button type="button" className="kf-btn" style={{ height: 38, width: '100%' }} onClick={onRetry}>
              Retry
            </button>
            <button type="button" className="kf-btn" style={{ height: 38, width: '100%' }} onClick={onOpenCalibration}>
              Offset Calibration
            </button>
            <button type="button" className="kf-btn kf-btn--ghost" style={{ height: 38, width: '100%' }} onClick={onExit}>
              Exit to Song Select
            </button>
          </div>
        </div>
      </dialog>
    </main>
  );
}
