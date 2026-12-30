import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameResult } from '../types/replay';
import { classifyAccomplishment } from '../core/accomplishment';
import { AccomplishmentCrest } from './AccomplishmentCrest';
import { SovereignHologram } from './SovereignHologram';
import { SOVEREIGN_ASSETS, tierToSovereignMood } from '../lore/sovereignSpeech';
import { formatAccuracy, formatScore } from './format';
import { createOutroPool, drawOutroFrame } from './outroCanvasDraw';

export interface SongOutroOverlayProps {
  result: GameResult;
  coverUrl?: string;
  duelSummary?: { won: boolean; ko: boolean; rivalName?: string } | null;
  reduceMotion?: boolean;
  onComplete: () => void;
}

const EXIT_FADE_MS = 220;
const SKIP_GRACE_MS = 180;

export function SongOutroOverlay({
  result, coverUrl, duelSummary, reduceMotion = false, onComplete,
}: SongOutroOverlayProps) {
  const acc = classifyAccomplishment(result);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const mountAtRef = useRef(0);
  const exitTimerRef = useRef<number | null>(null);
  const [exiting, setExiting] = useState(false);
  const [subChars, setSubChars] = useState(reduceMotion ? acc.subline.length : 0);

  useEffect(() => {
    if (reduceMotion) { setSubChars(acc.subline.length); return; }
    setSubChars(0);
    let idx = 0;
    const id = window.setInterval(() => {
      idx += 1; setSubChars(idx);
      if (idx >= acc.subline.length) window.clearInterval(id);
    }, 28);
    return () => window.clearInterval(id);
  }, [acc.subline, reduceMotion]);
  const isSpeaking = !reduceMotion && subChars < acc.subline.length;

  const triggerExit = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => onComplete(), EXIT_FADE_MS);
  }, [onComplete]);

  useEffect(() => {
    mountAtRef.current = performance.now();
    const autoTimer = window.setTimeout(triggerExit, reduceMotion ? 480 : acc.durationMs);
    const onKey = (e: KeyboardEvent) => {
      if ((e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'Escape') || performance.now() - mountAtRef.current < SKIP_GRACE_MS) return;
      e.preventDefault(); triggerExit();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(autoTimer);
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      window.removeEventListener('keydown', onKey);
    };
  }, [acc.durationMs, reduceMotion, triggerExit]);

  useEffect(() => {
    if (reduceMotion) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pool = createOutroPool();
    let raf = 0, w = 0, h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr)); canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    const start = performance.now();
    const loop = (now: number) => {
      drawOutroFrame(ctx, w, h, Math.min(1, (now - start) / acc.durationMs), acc.tier, pool);
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => { window.cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [acc.durationMs, acc.tier, reduceMotion]);

  const handleClick = () => { if (performance.now() - mountAtRef.current >= SKIP_GRACE_MS) triggerExit(); };

  return (
    <div
      className={`kf-outro${exiting ? ' kf-outro--exiting' : ''}`}
      data-testid="song-outro" data-tier={acc.tier} data-reduce-motion={reduceMotion ? 'true' : 'false'}
      onClick={handleClick} role="status" aria-live="polite"
    >
      {coverUrl && <div className="kf-outro-cover" style={{ backgroundImage: `url(${coverUrl})` }} aria-hidden="true" />}
      <div className="kf-outro-vignette" aria-hidden="true" />
      <canvas ref={canvasRef} className="kf-outro-canvas" aria-hidden="true" />
      <div className="kf-sovereign-watermark" aria-hidden="true"><img src={SOVEREIGN_ASSETS.emblem} alt="" /></div>
      <div className="kf-outro-card">
        <div className="kf-outro-meta">
          <span>{result.mode === 'mania' ? '4K' : 'Std'}</span><span className="kf-outro-dot">·</span>
          <span className="kf-outro-song">{result.songTitle}</span><span className="kf-outro-dot">·</span>
          <span>{result.difficultyName}</span>
          {result.mods.auto && <span className="kf-badge kf-badge--warn">AUTO</span>}
          {duelSummary && (
            <span className={duelSummary.won ? 'kf-badge kf-badge--ok' : 'kf-badge kf-badge--accent'}>
              {duelSummary.ko ? 'DUEL KO' : duelSummary.won ? 'DUEL WON' : 'DUEL LOST'}
            </span>
          )}
        </div>
        <div className="kf-outro-crest-wrap" style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
          <SovereignHologram
            size="compact"
            mood={tierToSovereignMood(acc.tier)}
            speaking={isSpeaking}
            speakingChar={acc.subline[subChars - 1]}
            charIndex={subChars}
            reduceMotion={reduceMotion}
          />
          <AccomplishmentCrest tier={acc.tier} size="hero" animated={!reduceMotion} />
        </div>
        <div className="kf-outro-stamp">{acc.stamp}</div>
        <h2 className="kf-outro-headline">{acc.headline}</h2>
        <p className="kf-outro-subline">{acc.subline}</p>
        <div className="kf-outro-stats tabular">
          <div><span className="kf-outro-stat-k">GRADE</span><span className="kf-outro-stat-v">{result.grade}</span></div>
          <div><span className="kf-outro-stat-k">ACCURACY</span><span className="kf-outro-stat-v">{formatAccuracy(result.accuracy)}</span></div>
          <div><span className="kf-outro-stat-k">MAX COMBO</span><span className="kf-outro-stat-v">{result.maxCombo}x</span></div>
          <div><span className="kf-outro-stat-k">SCORE</span><span className="kf-outro-stat-v">{formatScore(result.score)}</span></div>
        </div>
      </div>
      <div className="kf-outro-hint">Click or press Space / Enter to continue</div>
    </div>
  );
}
