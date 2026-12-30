import { useEffect, useRef } from 'react';
import { Pause, Play, RotateCcw, Sliders, ArrowLeft } from 'lucide-react';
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
        <div className="hud-hp-group">
          <div className="hud-hp-track" role="progressbar" aria-valuenow={Math.round(hpPct)} aria-valuemin={0} aria-valuemax={100} aria-label="Health">
            <div className="hud-hp-fill" data-low={hpPct < 30} style={{ width: `${hpPct}%` }} />
          </div>
          <div className="hud-song-label">
            {songTitle} · <span style={{ color: 'var(--accent-cyan-bright)' }}>{difficultyName}</span>
            {snapshot.mods.auto && <span className="pill pill-amber" style={{ marginLeft: 8 }}>AUTO</span>}
          </div>
        </div>

        <div className="hud-score-cluster">
          <div className="hud-score tabular">{formatScore(snapshot.score)}</div>
          <div className="hud-acc-row">
            <span className="tabular">{formatAccuracy(snapshot.accuracy)}</span>
            <span className="hud-grade-chip" style={{ color: gradeColor(snapshot.grade) }}>
              {snapshot.grade}
            </span>
          </div>
        </div>
      </header>

      {offsetToast && (
        <div className="hud-offset-toast tabular" role="status" aria-live="polite">
          {offsetToast}
        </div>
      )}

      <div className="hud-bottom-tips" aria-hidden="true">
        Esc Pause · ~ Retry · - / = Offset ms
      </div>

      <button
        type="button"
        className="hud-pause-btn"
        onClick={onPause}
        aria-label="Pause gameplay"
      >
        <Pause size={13} style={{ marginRight: 5, verticalAlign: 'middle' }} />
        Pause
      </button>

      <dialog
        ref={pauseDialogRef}
        className="kf-dialog"
        style={{ maxWidth: 380 }}
        aria-labelledby="pause-modal-title"
        onCancel={(e) => {
          e.preventDefault();
          onResume();
        }}
      >
        <div className="modal-header">
          <h2 id="pause-modal-title" className="modal-title">
            Paused
          </h2>
          <span className="pill tabular">{progressPct.toFixed(0)}%</span>
        </div>
        <div className="modal-body" style={{ gap: 10 }}>
          <button type="button" className="btn-primary" style={{ height: 42 }} onClick={onResume}>
            <Play size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Resume
          </button>
          <button type="button" style={{ height: 40 }} onClick={onRetry}>
            <RotateCcw size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Retry
          </button>
          <button type="button" style={{ height: 40 }} onClick={onOpenCalibration}>
            <Sliders size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Offset Calibration
          </button>
          <button type="button" className="btn-ghost" style={{ height: 40 }} onClick={onExit}>
            <ArrowLeft size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Exit to Song Select
          </button>
        </div>
      </dialog>
    </main>
  );
}
