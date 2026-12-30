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
    <main className="gameplay-shell" aria-label="Active rhythm gameplay">
      <div className="hud-progress-track" aria-hidden="true">
        <div className="hud-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <div ref={canvasHostRef} className="gameplay-canvas-host" />

      <header className="gameplay-hud-top">
        <div className="hud-hp-group" style={{ maxWidth: 560 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              className="hud-hp-track"
              role="progressbar"
              aria-valuenow={Math.round(hpPct)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Health"
            >
              <div className="hud-hp-fill" data-low={hpPct < 30} style={{ width: `${hpPct}%` }} />
            </div>
            <span className="tabular" style={{ fontSize: 11, color: hpPct < 30 ? 'var(--down)' : 'var(--dim)' }}>
              {Math.round(hpPct)}%
            </span>
          </div>

          <div className="hud-song-label" style={{ gap: 10 }}>
            <span className="k-badge">{snapshot.mode === 'mania' ? '4K' : 'STD'}</span>
            <span>{songTitle}</span>
            <span className="hud-song-diff">{difficultyName}</span>
            {snapshot.mods.auto && (
              <span className="k-plate k-plate--sm" style={{ marginLeft: 4 }}>
                AUTO
              </span>
            )}
          </div>
        </div>

        <div className="hud-score-cluster">
          <div className="hud-score tabular">{formatScore(snapshot.score)}</div>
          <div className="hud-acc-row">
            <span className="tabular">{formatAccuracy(snapshot.accuracy)}</span>
            <span className="k-plate k-plate--sm" style={{ borderColor: gradeColor(snapshot.grade) }}>
              {snapshot.grade}
            </span>
          </div>
        </div>
      </header>

      {offsetToast && (
        <div className="hud-offset-toast tabular" role="status" aria-live="polite">
          {offsetToast.toUpperCase()}
        </div>
      )}

      <div className="hud-bottom-tips" aria-hidden="true">
        <kbd className="k-keycap">ESC</kbd> <span>PAUSE</span>
        <span>·</span>
        <kbd className="k-keycap">~</kbd> <span>RETRY</span>
        <span>·</span>
        <kbd className="k-keycap">-</kbd>
        <kbd className="k-keycap">=</kbd> <span>OFFSET</span>
      </div>

      <button
        type="button"
        className="k-btn hud-pause-btn"
        onClick={onPause}
        aria-label="Pause gameplay"
      >
        PAUSE
      </button>

      <dialog
        ref={pauseDialogRef}
        className="kf-dialog"
        style={{ maxWidth: 380 }}
        aria-labelledby="pause-modal-title"
        onCancel={(e) => { e.preventDefault(); onResume(); }}
      >
        <div className="k-head" style={{ margin: '16px 20px 0' }}>
          <h2 id="pause-modal-title" className="modal-title">Paused</h2>
          <span className="k-badge tabular">{progressPct.toFixed(0)}%</span>
        </div>
        <div className="modal-body" style={{ gap: 8 }}>
          <button type="button" className="k-plate" style={{ height: 40, width: '100%' }} onClick={onResume}>
            Resume
          </button>
          <button type="button" className="k-btn" style={{ height: 38, width: '100%' }} onClick={onRetry}>
            Retry
          </button>
          <button type="button" className="k-btn" style={{ height: 38, width: '100%' }} onClick={onOpenCalibration}>
            Offset Calibration
          </button>
          <button type="button" className="k-btn k-btn--ghost" style={{ height: 38, width: '100%' }} onClick={onExit}>
            Exit to Song Select
          </button>
        </div>
      </dialog>
    </main>
  );
}
