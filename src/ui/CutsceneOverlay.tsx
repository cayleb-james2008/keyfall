import { useCallback, useEffect, useRef, useState } from 'react';
import type { SongSummary } from '../types/beatmap';
import type { EraNumber } from '../incremental/types';
import { getCutsceneScript } from '../incremental/cutscenes';
import { resolveEraTrack } from '../incremental/rivalTracks';
import { cutsceneAudio } from '../audio/cutsceneAudio';
import { SOVEREIGN_ASSETS, speakerToHoloCharacter } from '../lore/sovereignSpeech';
import { SovereignHologram } from './SovereignHologram';
import '../styles/cutscene.css';

export interface CutsceneOverlayProps {
  era: EraNumber | null;
  songs?: readonly SongSummary[];
  reduceMotion?: boolean;
  volume?: number;
  onClose: () => void;
}

const CHARS_PER_SEC = 42;

function drawOscilloscope(
  ctx: CanvasRenderingContext2D, w: number, h: number, tSec: number, accent: string, staticMode: boolean
): void {
  ctx.clearRect(0, 0, w, h);
  const mid = h * 0.5;
  ctx.strokeStyle = 'rgba(244, 242, 237, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, mid);
  ctx.lineTo(w, mid);
  ctx.stroke();

  const trace = (color: string, amp: number, freq: number, phase: number, lw: number, alpha: number) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    const steps = Math.max(80, Math.floor(w / 6));
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const env = Math.sin(u * Math.PI);
      const wave = Math.sin(u * freq * Math.PI * 2 + phase) * 0.65 + Math.sin(u * freq * 2.7 * Math.PI * 2 - phase * 1.4) * 0.35;
      const y = mid + env * amp * wave;
      if (i === 0) ctx.moveTo(u * w, y);
      else ctx.lineTo(u * w, y);
    }
    ctx.stroke();
    ctx.restore();
  };

  if (staticMode) {
    trace(accent, h * 0.24, 4.5, 0.4, 1.6, 0.8);
    trace('#38BDF8', h * 0.14, 7.0, 1.2, 1.0, 0.35);
    return;
  }
  trace('#38BDF8', h * 0.18, 6.5, -tSec * 2.3, 1.1, 0.38);
  trace(accent, h * 0.32, 4.2, tSec * 3.1, 1.8, 0.9);
}

export function CutsceneOverlay({ era, songs, reduceMotion = false, volume = 0.7, onClose }: CutsceneOverlayProps) {
  const script = era ? getCutsceneScript(era) : null;
  const boundTrack = era ? resolveEraTrack(era, songs ?? []) : null;
  const coverUrl = boundTrack?.coverUrl || script?.plateUrl || '/covers/overpass.jpg';
  const bgPlateUrl = era === 1 ? SOVEREIGN_ASSETS.throneBackdrop : coverUrl;
  const [beatIdx, setBeatIdx] = useState(0);
  const [visibleChars, setVisibleChars] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const scopeRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ tx: 0, ty: 0, x: 0, y: 0 });

  const beat = script ? script.beats[beatIdx] ?? script.beats[0] : null;
  const fullText = beat?.text ?? '';
  const isTyping = !reduceMotion && visibleChars < fullText.length;
  const isLastBeat = script ? beatIdx >= script.beats.length - 1 : true;
  const activeAccent = beat?.accent ?? script?.accent ?? '#38BDF8';

  useEffect(() => {
    if (!era) { cutsceneAudio.stop(); return; }
    setBeatIdx(0);
    setVisibleChars(reduceMotion ? getCutsceneScript(era).beats[0].text.length : 0);
    cutsceneAudio.startScene(era, volume, reduceMotion);
    return () => { cutsceneAudio.stop(); };
  }, [era, reduceMotion, volume]);

  useEffect(() => {
    if (!beat) return;
    if (reduceMotion) { setVisibleChars(beat.text.length); return; }
    setVisibleChars(0);
    let shown = 0;
    const timer = window.setInterval(() => {
      shown += 1;
      setVisibleChars(shown);
      if (beat.text[shown - 1] && beat.text[shown - 1] !== ' ') cutsceneAudio.playDialogueTick(activeAccent, beat.speaker);
      if (shown >= beat.text.length) window.clearInterval(timer);
    }, Math.max(16, Math.round(1000 / CHARS_PER_SEC)));
    return () => window.clearInterval(timer);
  }, [beat, reduceMotion, activeAccent]);

  useEffect(() => {
    if (!era || !script) return;
    let rafId = 0;
    const startTs = performance.now();

    const frame = (now: number) => {
      const tSec = (now - startTs) / 1000;
      const stage = stageRef.current;
      const p = pointerRef.current;
      if (stage) {
        if (reduceMotion) {
          stage.style.setProperty('--cs-px', '0px');
          stage.style.setProperty('--cs-py', '0px');
          stage.style.setProperty('--cs-scale', '1');
        } else {
          p.x += (p.tx - p.x) * 0.08;
          p.y += (p.ty - p.y) * 0.08;
          stage.style.setProperty('--cs-px', `${(Math.sin(tSec * 0.24) * 14 + p.x * 16).toFixed(2)}px`);
          stage.style.setProperty('--cs-py', `${(Math.cos(tSec * 0.19) * 8 + p.y * 10).toFixed(2)}px`);
          stage.style.setProperty('--cs-scale', (1.055 + Math.sin(tSec * 0.14) * 0.025).toFixed(4));
        }
      }

      const canvas = scopeRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssW = canvas.clientWidth || 640;
        const cssH = canvas.clientHeight || 26;
        if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawOscilloscope(ctx, cssW, cssH, tSec, activeAccent, reduceMotion);
        }
      }
      if (!reduceMotion) rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [era, script, reduceMotion, activeAccent]);

  const handleAdvance = useCallback(() => {
    if (!script || !beat) return;
    if (isTyping) { setVisibleChars(beat.text.length); return; }
    cutsceneAudio.playAdvanceChime();
    if (beatIdx < script.beats.length - 1) setBeatIdx((idx) => idx + 1);
    else onClose();
  }, [script, beat, isTyping, beatIdx, onClose]);

  const handleSkip = useCallback(() => { cutsceneAudio.stop(); onClose(); }, [onClose]);

  useEffect(() => {
    if (!era) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); handleSkip(); }
      else if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); handleAdvance(); }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [era, handleAdvance, handleSkip]);

  if (!era || !script || !beat) return null;

  const progressPct = ((beatIdx + 1) / script.beats.length) * 100;
  const shownText = reduceMotion ? fullText : fullText.slice(0, visibleChars);
  const holoChar = speakerToHoloCharacter(beat.speaker);

  return (
    <div
      ref={stageRef}
      className="kf-cs-root"
      role="dialog"
      aria-modal="true"
      aria-label={`Era ${script.era} Cutscene: ${script.title}`}
      data-testid="cutscene-overlay"
      style={{ '--cs-accent': activeAccent } as React.CSSProperties}
      onPointerMove={(e) => {
        if (reduceMotion) return;
        pointerRef.current.tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * -1;
        pointerRef.current.ty = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * -1;
      }}
    >
      <div className="kf-cs-plate-wrap" aria-hidden="true">
        <img className={`kf-cs-plate${era === 1 ? ' kf-cs-plate--crisp' : ''}`} src={bgPlateUrl} alt="" />
        <div className="kf-cs-vignette" />
        <div className="kf-cs-grid-accent" />
      </div>

      <header className="kf-cs-topbar">
        <div className="kf-cs-era-meta">
          <span className="kf-badge kf-badge--accent">STAGE 0{script.era}</span>
          <span className="kf-cs-era-title">{script.title}</span>
          <span className="kf-cs-era-sub">{script.subtitle}</span>
        </div>
        <div className="kf-cs-top-actions">
          <span className="kf-cs-counter tabular">
            {String(beatIdx + 1).padStart(2, '0')} / {String(script.beats.length).padStart(2, '0')}
          </span>
          <button type="button" className="kf-btn kf-btn--sm" data-testid="cutscene-skip" onClick={handleSkip}>
            <span>Skip</span>
            <kbd className="kf-keycap">ESC</kbd>
          </button>
        </div>
      </header>

      <div className="kf-cs-center">
        <div className="kf-cs-holo-stage">
          <SovereignHologram
            size="hero"
            character={holoChar}
            mood={isTyping ? 'speaking' : 'vigil'}
            speaking={isTyping}
            speakingChar={fullText[visibleChars - 1]}
            charIndex={visibleChars}
            showPedestal
            reduceMotion={reduceMotion}
          />
        </div>
        {boundTrack && (
          <div className="kf-cs-sleeve">
            <img className="kf-cs-sleeve-art" src={coverUrl} alt="" />
            <div className="kf-cs-sleeve-meta">
              <span className="kf-cs-sleeve-kicker tabular">
                STAGE 0{script.era} · {boundTrack.diffLabel}
              </span>
              <span className="kf-cs-sleeve-title">{boundTrack.trackTitle}</span>
              <span className="kf-cs-sleeve-artist">
                {boundTrack.song.artist} · {boundTrack.stars.toFixed(2)}★
              </span>
            </div>
          </div>
        )}
      </div>

      <section className="kf-cs-console" onClick={handleAdvance}>
        <div className="kf-cs-progress" aria-hidden="true">
          <div className="kf-cs-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <canvas ref={scopeRef} className="kf-cs-scope" aria-hidden="true" />
        <div className="kf-cs-speaker-row">
          <span className="kf-cs-speaker">{beat.speaker}</span>
          <span className="kf-cs-role">{beat.role}</span>
        </div>
        <p className="kf-cs-dialogue" data-testid="cutscene-dialogue">
          {shownText}
          {isTyping && <span className="kf-cs-caret" aria-hidden="true" />}
        </p>
        <footer className="kf-cs-footer">
          <span className="kf-cs-hints">
            <kbd className="kf-keycap">SPACE</kbd> / <kbd className="kf-keycap">ENTER</kbd> Advance
            <span className="kf-cs-sep">·</span>
            <kbd className="kf-keycap">ESC</kbd> Skip
          </span>
          <button
            type="button"
            className="kf-btn-primary kf-cs-continue"
            data-testid="cutscene-continue"
            onClick={(e) => { e.stopPropagation(); handleAdvance(); }}
          >
            {isTyping ? 'Reveal' : isLastBeat ? 'Continue' : 'Next'}
          </button>
        </footer>
      </section>
    </div>
  );
}
