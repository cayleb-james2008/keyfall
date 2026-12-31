import { useEffect, useRef, useState } from 'react';
import type { GameSnapshot } from '../types/replay';
import type { VisualMode } from '../types/skin';
import type { EditChapter, EditCrescendo, EditSubtitle } from '../types/beatmap';
import type { TimingClock } from '../core/timingClock';
import { formatPulse } from '../incremental/economyMath';
import { EditCinemaOverlay } from './EditCinemaOverlay';
import { formatAccuracy, formatScore, gradeColor } from './format';
import { RivalBossHud } from './RivalBossHud';
import { releaseVideoElement } from './videoSyncController';
import type { HudDomRefs, LiveIncrementalHudState, RivalBossConfig } from './gameplayTypes';

interface GameplayViewProps {
  snapshot: GameSnapshot;
  liveHud?: LiveIncrementalHudState;
  hudDomRefs?: HudDomRefs;
  videoUrl?: string;
  videoSynced?: boolean;
  videoOffsetMs?: number;
  visualMode?: VisualMode;
  rivalBoss?: RivalBossConfig | null;
  circuitEnabled?: boolean;
  reduceMotion?: boolean;
  isEditMix?: boolean;
  chapters?: readonly EditChapter[];
  subtitles?: readonly EditSubtitle[];
  crescendos?: readonly EditCrescendo[];
  clockRef?: React.RefObject<TimingClock | null>;
  songTitle: string; difficultyName: string; offsetToast: string | null; paused: boolean;
  stdKeyLabels?: [string, string]; resumeCountdown?: number | null;
  canvasHostRef: React.RefObject<HTMLDivElement | null>;
  onPause: () => void; onResume: () => void; onRetry: () => void;
  onOpenCalibration: () => void; onExit: () => void;
}

export function GameplayView({
  snapshot, liveHud, hudDomRefs, videoUrl, videoSynced = false, visualMode = 'video', rivalBoss, circuitEnabled = true, reduceMotion = false,
  isEditMix = false, chapters, subtitles, crescendos, clockRef, songTitle, difficultyName, offsetToast,
  paused, stdKeyLabels, resumeCountdown, canvasHostRef, onPause, onResume, onRetry, onOpenCalibration, onExit,
}: GameplayViewProps) {
  const pauseDialogRef = useRef<HTMLDialogElement | null>(null);
  const fallbackVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = hudDomRefs?.videoRef ?? fallbackVideoRef;
  const showVideo = visualMode === 'video' && Boolean(videoUrl);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!showVideo || !videoUrl) {
      releaseVideoElement(vid);
      return;
    }
    vid.src = videoUrl;
    vid.load();
    return () => {
      releaseVideoElement(vid);
    };
  }, [showVideo, videoUrl, videoRef]);

  useEffect(() => {
    const dialog = pauseDialogRef.current;
    if (!dialog) return;
    if (paused && !dialog.open) dialog.showModal();
    else if (!paused && dialog.open) dialog.close();
  }, [paused]);

  const progressPct = Math.max(0, Math.min(100, snapshot.progress * 100));
  const hpPct = Math.max(0, Math.min(100, snapshot.hp));
  const feverPct = Math.max(0, Math.min(100, liveHud?.feverPct ?? 0));
  const feverActive = Boolean(liveHud?.feverActive);
  const showFever = circuitEnabled && Boolean(liveHud && (liveHud.feverUnlocked || feverActive || feverPct > 0));
  const shieldMax = circuitEnabled ? (liveHud?.shieldMax ?? 0) : 0;
  const shieldLeft = liveHud?.shieldLeft ?? 0;
  const liveRunPulse = circuitEnabled ? (liveHud?.liveRunPulse ?? 0) : 0;
  const pulseStr = formatPulse(liveRunPulse);
  const prevPulseRef = useRef(pulseStr);
  const [pulsePopKey, setPulsePopKey] = useState(0);
  useEffect(() => {
    if (prevPulseRef.current !== pulseStr) {
      prevPulseRef.current = pulseStr;
      if (liveRunPulse > 0) setPulsePopKey((k) => k + 1);
    }
  }, [pulseStr, liveRunPulse]);

  return (
    <main className="kf-gameplay-shell" aria-label="Active rhythm gameplay">
      <div className="kf-hud-progress" aria-hidden="true">
        <div ref={hudDomRefs?.progressFillRef} className="kf-hud-progress-fill" style={{ width: '100%', transformOrigin: 'left center', transform: `scaleX(${(progressPct / 100).toFixed(3)})` }} />
      </div>

      {showFever && (
        <div className="kf-hud-fever-rail" data-active={feverActive} data-testid="hud-fever-rail" role="progressbar" aria-label="Fever gauge" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(feverPct)}>
          <div ref={hudDomRefs?.feverFillRef} className="kf-hud-fever-fill" data-active={feverActive} style={{ width: '100%', transformOrigin: 'left center', transform: `scaleX(${(feverPct / 100).toFixed(3)})` }} />
        </div>
      )}

      {showVideo && (
        <video
          ref={videoRef}
          className="kf-gameplay-video"
          muted
          loop={!videoSynced}
          playsInline
          preload="auto"
          aria-hidden="true"
        />
      )}

      <div ref={canvasHostRef} className="kf-gameplay-canvas" />

      {isEditMix && clockRef && (
        <EditCinemaOverlay
          active={isEditMix}
          chapters={chapters}
          subtitles={subtitles}
          crescendos={crescendos}
          clockRef={clockRef}
          reduceMotion={reduceMotion}
        />
      )}

      {circuitEnabled && rivalBoss && liveHud && (
        <RivalBossHud
          era={rivalBoss.era} name={rivalBoss.name} plateUrl={rivalBoss.plateUrl}
          hp={liveHud.rivalHp} maxHp={liveHud.rivalMaxHp || rivalBoss.maxHp}
          broken={liveHud.rivalBroken} playerCombo={snapshot.combo} duel={liveHud.duel}
          reduceMotion={reduceMotion}
        />
      )}

      <header className="kf-hud-top">
        <div className="kf-hud-left">
          <div className="kf-hud-hp-row">
            <div className="kf-hud-hp-track" role="progressbar" aria-valuenow={Math.round(hpPct)} aria-valuemin={0} aria-valuemax={100} aria-label="Health">
              <div ref={hudDomRefs?.hpFillRef} className="kf-hud-hp-fill" data-low={hpPct < 30} style={{ width: '100%', transformOrigin: 'left center', transform: `scaleX(${(hpPct / 100).toFixed(3)})` }} />
            </div>
            <span ref={hudDomRefs?.hpValRef} className="kf-hud-hp-val tabular" data-low={hpPct < 30}>{Math.round(hpPct)}%</span>
            {shieldMax > 0 && (
              <div className="kf-hud-shields" data-testid="hud-shield-pips" aria-label={`Combo Shield: ${shieldLeft} of ${shieldMax}`}>
                <span className="kf-hud-shield-lbl">SHIELD</span>
                {Array.from({ length: shieldMax }).map((_, i) => (
                  <span key={i} className="kf-hud-shield-pip" data-ready={i < shieldLeft} aria-hidden="true" />
                ))}
              </div>
            )}
          </div>

          <div className="kf-hud-track">
            <span className="kf-badge">{snapshot.mode === 'mania' ? '4K' : 'Std'}</span>
            <span>{songTitle}</span>
            <span className="kf-hud-diff">{snapshot.mode === 'mania' ? difficultyName.replace(/\s*\b4K\b/i, '').trim() : difficultyName}</span>
            {snapshot.mods.auto && <span className="kf-badge kf-badge--accent">Auto</span>}
            <span ref={hudDomRefs?.fpsRef} className="kf-hud-fps tabular" data-testid="hud-fps">— FPS</span>
          </div>
        </div>

        <div className="kf-hud-score-wrap">
          <div ref={hudDomRefs?.scoreRef} className="kf-hud-score tabular">{formatScore(snapshot.score)}</div>
          <div className="kf-hud-acc">
            <span ref={hudDomRefs?.accRef} className="tabular">{formatAccuracy(snapshot.accuracy)}</span>
            <span className="kf-badge" style={{ borderColor: gradeColor(snapshot.grade), color: gradeColor(snapshot.grade) }}>
              {snapshot.grade}
            </span>
          </div>
          {(liveRunPulse > 0 || feverActive) && (
            <div className="kf-hud-live-row">
              {feverActive && (
                <span className="kf-hud-fever-pill tabular" data-testid="hud-fever-badge">
                  FEVER {(liveHud?.feverMult ?? 1).toFixed(1)}×
                </span>
              )}
              {liveRunPulse > 0 && (
                <span ref={hudDomRefs?.pulseRef} key={reduceMotion ? 0 : pulsePopKey} className="kf-hud-pulse tabular" data-pop={!reduceMotion && pulsePopKey > 0} data-testid="hud-live-pulse">
                  +{pulseStr} Pulse
                </span>
              )}
            </div>
          )}
        </div>
      </header>

      {offsetToast && <div className="kf-hud-toast tabular" role="status" aria-live="polite">{offsetToast}</div>}

      {resumeCountdown != null && (
        <div className="kf-hud-countdown" role="status" aria-live="assertive" data-testid="resume-countdown">
          <span key={resumeCountdown} className="kf-hud-countdown-num tabular">{resumeCountdown}</span>
          <span className="kf-hud-countdown-label">RESUMING</span>
        </div>
      )}

      <div className="kf-hud-tips" aria-hidden="true">
        <kbd className="kf-keycap">ESC</kbd> <span>Pause</span>
        <span>·</span>
        <kbd className="kf-keycap">~</kbd> <span>Retry</span>
        <span>·</span>
        <kbd className="kf-keycap">-</kbd>
        <kbd className="kf-keycap">=</kbd> <span>Offset</span>
        {snapshot.mode === 'mania' ? (
          <>
            <span>·</span>
            <kbd className="kf-keycap">F3</kbd>
            <kbd className="kf-keycap">F4</kbd> <span>Speed</span>
          </>
        ) : (
          <>
            <span>·</span>
            <kbd className="kf-keycap">{stdKeyLabels?.[0] ?? 'W'}</kbd>
            <kbd className="kf-keycap">{stdKeyLabels?.[1] ?? 'E'}</kbd> <span>Click</span>
          </>
        )}
      </div>

      <button type="button" className="kf-btn kf-btn--sm kf-hud-pause" onClick={onPause} aria-label="Pause gameplay">
        Pause
      </button>

      <dialog
        ref={pauseDialogRef} className="kf-dialog kf-pause-dialog" aria-labelledby="pause-modal-title"
        onCancel={(e) => { e.preventDefault(); onResume(); }}
      >
        <div className="kf-modal-head">
          <h2 id="pause-modal-title" className="kf-modal-title">Paused</h2>
          <span className="kf-badge tabular">{progressPct.toFixed(0)}%</span>
        </div>
        <div className="kf-modal-body">
          <div className="kf-pause-stack">
            <button type="button" className="kf-btn-primary" style={{ height: 40, width: '100%' }} onClick={onResume}>Resume</button>
            <button type="button" className="kf-btn" style={{ height: 38, width: '100%' }} onClick={onRetry}>Retry</button>
            <button type="button" className="kf-btn" style={{ height: 38, width: '100%' }} onClick={onOpenCalibration}>Offset Calibration</button>
            <button type="button" className="kf-btn kf-btn--ghost" style={{ height: 38, width: '100%' }} onClick={onExit}>Exit to Song Select</button>
          </div>
        </div>
      </dialog>
    </main>
  );
}
