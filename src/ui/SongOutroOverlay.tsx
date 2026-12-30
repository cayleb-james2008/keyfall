import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameResult } from '../types/replay';
import { classifyAccomplishment, type AccomplishmentTier } from '../core/accomplishment';
import { AccomplishmentCrest } from './AccomplishmentCrest';
import { SovereignHologram } from './SovereignHologram';
import { SOVEREIGN_ASSETS, tierToSovereignMood } from '../lore/sovereignSpeech';
import { formatAccuracy, formatScore } from './format';

export interface SongOutroOverlayProps {
  result: GameResult;
  coverUrl?: string;
  duelSummary?: { won: boolean; ko: boolean; rivalName?: string } | null;
  reduceMotion?: boolean;
  onComplete: () => void;
}

const PARTICLE_COUNT = 56;
const EXIT_FADE_MS = 220;
const SKIP_GRACE_MS = 180;

interface ParticlePool {
  angle: Float32Array; speed: Float32Array; size: Float32Array; phase: Float32Array; kind: Float32Array;
}

function createPool(): ParticlePool {
  const angle = new Float32Array(PARTICLE_COUNT);
  const speed = new Float32Array(PARTICLE_COUNT);
  const size = new Float32Array(PARTICLE_COUNT);
  const phase = new Float32Array(PARTICLE_COUNT);
  const kind = new Float32Array(PARTICLE_COUNT);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    angle[i] = (i / PARTICLE_COUNT) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.28;
    speed[i] = 0.28 + (((i * 73) % 100) / 100) * 0.72;
    size[i] = 3 + (((i * 37) % 100) / 100) * 6;
    phase[i] = ((i * 53) % 100) / 100;
    kind[i] = i % 3;
  }
  return { angle, speed, size, phase, kind };
}

function strokePoly(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, sides: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function drawAllPerfect(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, ease: number, p: ParticlePool) {
  const cx = w * 0.5, cy = h * 0.5, md = Math.min(w, h);
  for (let r = 0; r < 3; r++) {
    const q = Math.max(0, Math.min(1, (t - r * 0.12) * 1.4));
    ctx.globalAlpha = (1 - q * 0.65) * 0.55;
    ctx.strokeStyle = r % 2 === 0 ? '#FDE047' : '#F4F2ED';
    ctx.lineWidth = r === 0 ? 2 : 1.1;
    strokePoly(ctx, cx, cy, md * (0.14 + q * 0.44), r === 1 ? 6 : 4, t * 0.3 + r * 0.52);
  }
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.25); ctx.strokeStyle = '#F4F2ED';
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, inner = md * 0.32, outer = inner + (i % 4 === 0 ? 16 : 7);
    ctx.globalAlpha = i % 4 === 0 ? 0.52 : 0.2; ctx.lineWidth = i % 4 === 0 ? 1.5 : 1;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner); ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer); ctx.stroke();
  }
  ctx.restore();
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const dist = md * (0.08 + ease * p.speed[i] * 0.52), sz = p.size[i] * (1 - t * 0.45);
    ctx.save(); ctx.translate(cx + Math.cos(p.angle[i]) * dist, cy + Math.sin(p.angle[i]) * dist);
    ctx.rotate(p.angle[i] + t * 2.1);
    ctx.globalAlpha = (1 - t * 0.58) * (0.45 + 0.5 * p.phase[i]);
    ctx.fillStyle = p.kind[i] === 0 ? '#FDE047' : p.kind[i] === 1 ? '#F4F2ED' : '#38BDF8';
    ctx.beginPath(); ctx.moveTo(0, -sz); ctx.lineTo(sz * 0.6, 0); ctx.lineTo(0, sz); ctx.lineTo(-sz * 0.6, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = '#FDE047'; ctx.globalAlpha = 0.28 * (1 - t * 0.35); ctx.lineWidth = 1.4; ctx.beginPath();
  for (let x = 0; x <= w; x += 18) {
    const y = cy + Math.sin(x * 0.014 + t * 6.5) * (18 * (1 - ease * 0.55));
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  const sx = -w * 0.3 + t * w * 1.65;
  ctx.globalAlpha = Math.max(0, 0.14 * (1 - t)); ctx.fillStyle = '#F4F2ED';
  ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx + 90, 0); ctx.lineTo(sx - 110, h); ctx.lineTo(sx - 200, h); ctx.closePath(); ctx.fill();
}

function drawOutroFrame(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, tier: AccomplishmentTier, p: ParticlePool) {
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.5, cy = h * 0.5, md = Math.min(w, h);
  const ease = 1 - Math.pow(1 - Math.min(1, t * 1.45), 3);

  if (tier === 'all-perfect') {
    drawAllPerfect(ctx, w, h, t, ease, p);
  } else if (tier === 'full-combo-s') {
    ctx.lineWidth = 1.8; ctx.globalAlpha = 0.45 * (1 - t * 0.4);
    ctx.strokeStyle = '#FBBF24'; strokePoly(ctx, cx, cy, md * (0.22 + ease * 0.18), 8, t * 0.65);
    ctx.strokeStyle = '#38BDF8'; strokePoly(ctx, cx, cy, md * (0.26 + ease * 0.22), 8, -t * 0.5);
    ctx.lineWidth = 2;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + t * 0.12, base = md * 0.24;
      const amp = (14 + 28 * Math.abs(Math.sin(i * 1.7 + t * 5.2))) * (1 - t * 0.4);
      ctx.globalAlpha = 0.35 + (i % 3 === 0 ? 0.25 : 0);
      ctx.strokeStyle = i % 2 === 0 ? '#FBBF24' : '#38BDF8';
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * base, cy + Math.sin(a) * base);
      ctx.lineTo(cx + Math.cos(a) * (base + amp), cy + Math.sin(a) * (base + amp)); ctx.stroke();
    }
    ctx.lineWidth = 1.6;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const x = p.phase[i] * w, y = h + 20 - ((t * 1.2 + p.speed[i]) % 1.25) * (h + 40);
      ctx.globalAlpha = (1 - t * 0.5) * 0.38; ctx.strokeStyle = i % 3 === 0 ? '#38BDF8' : '#FDE047';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + p.size[i] * 2.8); ctx.stroke();
    }
  } else if (tier === 'full-combo') {
    const flash = Math.max(0, 1 - t * 3.8);
    if (flash > 0.01) { ctx.globalAlpha = flash * 0.65; ctx.fillStyle = '#A5F3FC'; ctx.fillRect(0, cy - 2 - flash * 8, w, 4 + flash * 16); }
    ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 1.5;
    for (let r = 0; r < 3; r++) {
      const q = Math.max(0, Math.min(1, (t - r * 0.14) * 1.3));
      ctx.globalAlpha = (1 - q) * 0.45; ctx.beginPath(); ctx.arc(cx, cy, md * (0.1 + q * 0.48), 0, Math.PI * 2); ctx.stroke();
    }
    for (let i = 0; i < 24; i++) {
      const bh = md * (0.12 + 0.32 * p.speed[i]) * (1 - t * 0.62);
      ctx.globalAlpha = (1 - t * 0.55) * 0.24; ctx.fillStyle = i % 2 === 0 ? '#38BDF8' : '#A5F3FC';
      ctx.fillRect(((i + 0.5) / 24) * w - 1.5, cy - bh * 0.5, 3, bh);
    }
  } else if (tier === 'clear-high') {
    const settle = Math.max(0, 1 - ease * 0.96);
    ctx.strokeStyle = '#22C55E'; ctx.lineWidth = 2; ctx.globalAlpha = 0.58; ctx.beginPath();
    for (let x = 0; x <= w; x += 12) {
      const y = cy + Math.sin(x * 0.02 + t * 9) * 58 * settle * Math.exp(-Math.abs(x - cx) / (w * 0.38));
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const pad = md * (0.12 - ease * 0.03), len = 28;
    ctx.strokeStyle = '#86EFAC'; ctx.globalAlpha = 0.45 * ease; ctx.beginPath();
    ctx.moveTo(pad, pad + len); ctx.lineTo(pad, pad); ctx.lineTo(pad + len, pad);
    ctx.moveTo(w - pad - len, pad); ctx.lineTo(w - pad, pad); ctx.lineTo(w - pad, pad + len);
    ctx.moveTo(pad, h - pad - len); ctx.lineTo(pad, h - pad); ctx.lineTo(pad + len, h - pad);
    ctx.moveTo(w - pad - len, h - pad); ctx.lineTo(w - pad, h - pad); ctx.lineTo(w - pad, h - pad - len);
    ctx.stroke();
  } else if (tier === 'clear-pass') {
    ctx.globalAlpha = 0.22; ctx.fillStyle = '#F59E0B'; ctx.fillRect(0, ((t * 0.92) % 1) * h - 1, w, 2);
    ctx.globalAlpha = 0.38; ctx.strokeStyle = '#F59E0B'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, md * 0.28 * (1 + Math.sin(t * 4.4) * 0.06), -Math.PI * 0.8, Math.PI * 0.8); ctx.stroke();
  } else {
    const collapse = Math.max(0.03, 1 - ease * 0.96);
    ctx.strokeStyle = '#FF3D2E'; ctx.lineWidth = 2.2; ctx.globalAlpha = 0.72 * (1 - t * 0.45); ctx.beginPath();
    for (let x = 0; x <= w; x += 14) {
      const y = cy + Math.sin(x * 0.08 + t * 18) * 32 * collapse;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 0; i < 32; i++) {
      ctx.globalAlpha = 0.35 * (1 - t * 0.35); ctx.fillStyle = i % 2 === 0 ? '#FF3D2E' : '#7F1D1D';
      ctx.fillRect(p.phase[i] * w, ((p.speed[i] * 0.4 + t * (0.4 + p.speed[i] * 0.6)) % 1.05) * h, p.size[i] * 0.5, p.size[i] * 1.4);
    }
  }
  ctx.globalAlpha = 1;
}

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
    return () => { window.clearTimeout(autoTimer); if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current); window.removeEventListener('keydown', onKey); };
  }, [acc.durationMs, reduceMotion, triggerExit]);

  useEffect(() => {
    if (reduceMotion) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pool = createPool();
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
