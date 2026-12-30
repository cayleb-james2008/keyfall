import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine';
import type {
  PreviewBeatmapData,
  PreviewManiaNote,
  PreviewStdPoint,
  SoundfieldStageProps,
  StageFrameContext,
} from './sceneTypes';
import { createHighwayPreview } from './highwayPreview';
import { createStdPreview } from './stdPreview';
import { createSpectrumCurtain } from './spectrumCurtain';

export type {
  SoundfieldStageProps,
  PreviewBeatmapData,
  PreviewManiaNote,
  PreviewStdPoint,
};

const PREVIEW_WINDOW_MS = 24000;

function sampleDensity(data: PreviewBeatmapData | null, clockMs: number): number {
  if (!data || data.npsBins.length === 0) return 0.35;
  const dur = Math.max(1000, data.durationMs || 120000);
  const idx = Math.min(data.npsBins.length - 1, Math.max(0, Math.floor((clockMs / dur) * data.npsBins.length)));
  const peak = Math.max(data.peakNps || 6, 1);
  const v = data.npsBins[idx] / peak;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Full-viewport pitch-black anechoic centerpiece canvas for Keyfall Song Select.
 * Smoothly crossfades between 4K perspective highway (Mania) and flow-aim
 * constellation (Std) layered with the live FFT stereo spectrum curtain.
 */
export function SoundfieldStage({
  data,
  previewTimeMs,
  reduceMotion = false,
  className,
}: SoundfieldStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dataRef = useRef<PreviewBeatmapData | null>(data);
  const previewPropRef = useRef<number | undefined>(previewTimeMs);
  const reduceMotionRef = useRef<boolean>(reduceMotion);
  const syncDataRef = useRef<(() => void) | null>(null);
  const syncPropTimeRef = useRef<((ms: number | undefined) => void) | null>(null);

  dataRef.current = data;
  previewPropRef.current = previewTimeMs;
  reduceMotionRef.current = reduceMotion;

  useEffect(() => { syncDataRef.current?.(); }, [data]);
  useEffect(() => { syncPropTimeRef.current?.(previewTimeMs); }, [previewTimeMs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const highway = createHighwayPreview();
    const stdScene = createStdPreview();
    const curtain = createSpectrumCurtain();
    highway.setData(dataRef.current);
    stdScene.setData(dataRef.current);

    const frame: StageFrameContext = {
      width: 1280,
      height: 720,
      dpr: 1,
      dt: 0.016,
      elapsedSec: 0,
      clockMs: previewPropRef.current ?? audioEngine.getPreviewTimeMs(),
      reduceMotion: false,
      audio: audioEngine.getAudioSpectrum(),
      bpm: dataRef.current?.bpm || 128,
      beatPhase: 0,
      beatPulse: 0,
      localDensity: 0.35,
    };

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let cssW = 1280;
    let cssH = 720;
    let dpr = 1;
    let leftFade: CanvasGradient | null = null;
    let rightFade: CanvasGradient | null = null;
    let topFade: CanvasGradient | null = null;

    let maniaMix = dataRef.current?.mode === 'std' ? 0 : 1;
    let anchorMs = previewPropRef.current ?? audioEngine.getPreviewTimeMs();
    let virtualClockMs = anchorMs;
    let lastEngineMs = audioEngine.getPreviewTimeMs();
    let lastNow = performance.now();
    let lastDrawNow = lastNow;
    const startNow = lastNow;
    let rafId = 0;
    let disposed = false;

    const buildVignettes = () => {
      leftFade = ctx.createLinearGradient(0, 0, cssW * 0.28, 0);
      leftFade.addColorStop(0, 'rgba(5, 5, 7, 0.56)');
      leftFade.addColorStop(1, 'rgba(5, 5, 7, 0)');

      rightFade = ctx.createLinearGradient(cssW, 0, cssW * 0.72, 0);
      rightFade.addColorStop(0, 'rgba(5, 5, 7, 0.62)');
      rightFade.addColorStop(1, 'rgba(5, 5, 7, 0)');

      topFade = ctx.createLinearGradient(0, 0, 0, cssH * 0.20);
      topFade.addColorStop(0, 'rgba(5, 5, 7, 0.75)');
      topFade.addColorStop(1, 'rgba(5, 5, 7, 0)');
    };

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(320, Math.round(rect.width || window.innerWidth || 1280));
      cssH = Math.max(240, Math.round(rect.height || window.innerHeight || 720));
      dpr = 1;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      highway.resize(ctx, cssW, cssH);
      stdScene.resize(ctx, cssW, cssH);
      buildVignettes();
    };

    const drawOneFrame = (now: number) => {
      const reduced = reduceMotionRef.current || Boolean(mediaQuery?.matches);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const curData = dataRef.current;
      const audio = audioEngine.getAudioSpectrum();
      const engineMs = audioEngine.getPreviewTimeMs();

      // Synchronize clock: lock to live audio when playing, track scrubs immediately,
      // and glide smoothly at 60 FPS when muted or before browser audio unlocks.
      if (audio.playing) {
        virtualClockMs = engineMs;
        lastEngineMs = engineMs;
      } else {
        if (Math.abs(engineMs - lastEngineMs) > 25) {
          anchorMs = engineMs;
          virtualClockMs = engineMs;
          lastEngineMs = engineMs;
        } else if (!reduced) {
          virtualClockMs += dt * 1000;
          const dur = Math.max(PREVIEW_WINDOW_MS, curData?.durationMs || 120000);
          const loopEnd = Math.min(dur, anchorMs + PREVIEW_WINDOW_MS);
          const loopStart = loopEnd - anchorMs >= 4000 ? anchorMs : Math.max(0, loopEnd - 16000);
          if (virtualClockMs >= loopEnd) virtualClockMs = loopStart;
        }
      }

      const targetMania = curData?.mode === 'std' ? 0 : 1;
      maniaMix = reduced
        ? targetMania
        : maniaMix + (targetMania - maniaMix) * Math.min(1, dt * 6.5);
      if (Math.abs(maniaMix - targetMania) < 0.004) maniaMix = targetMania;

      const safeBpm = Math.max(60, Math.min(260, curData?.bpm || 128));
      const beatPos = (virtualClockMs / 1000) * (safeBpm / 60);
      const beatPhase = beatPos - Math.floor(beatPos);
      const synthPulse = Math.exp(-beatPhase * 5.0);

      frame.width = cssW;
      frame.height = cssH;
      frame.dpr = dpr;
      frame.dt = dt;
      frame.elapsedSec = reduced ? 0 : (now - startNow) / 1000;
      frame.clockMs = virtualClockMs;
      frame.reduceMotion = reduced;
      frame.audio = audio;
      frame.bpm = safeBpm;
      frame.beatPhase = beatPhase;
      frame.beatPulse = Math.min(1, Math.max(synthPulse * 0.65, audio.bass * 1.15));
      frame.localDensity = sampleDensity(curData, virtualClockMs);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, cssW, cssH);

      if (maniaMix > 0.01) {
        ctx.save();
        ctx.globalAlpha = maniaMix;
        highway.render(ctx, frame);
        ctx.restore();
      }
      if (maniaMix < 0.99) {
        ctx.save();
        ctx.globalAlpha = 1 - maniaMix;
        stdScene.render(ctx, frame);
        ctx.restore();
      }

      const horizonY = highway.getStrikeY() * maniaMix + cssH * 0.885 * (1 - maniaMix);
      curtain.render(ctx, frame, horizonY, highway.getCenterX(), highway.getStrikeHalfW(), maniaMix);

      // Subtle legibility vignette framing left editorial hero, right song wheel & top bar
      ctx.globalAlpha = 1;
      if (leftFade) { ctx.fillStyle = leftFade; ctx.fillRect(0, 0, cssW * 0.28, cssH); }
      if (rightFade) { ctx.fillStyle = rightFade; ctx.fillRect(cssW * 0.72, 0, cssW * 0.28, cssH); }
      if (topFade) { ctx.fillStyle = topFade; ctx.fillRect(0, 0, cssW, cssH * 0.20); }
    };

    syncDataRef.current = () => {
      highway.setData(dataRef.current);
      stdScene.setData(dataRef.current);
      if (!disposed && rafId === 0) drawOneFrame(performance.now());
    };

    syncPropTimeRef.current = (ms: number | undefined) => {
      if (ms !== undefined && Number.isFinite(ms)) {
        anchorMs = ms;
        virtualClockMs = ms;
        if (!disposed && rafId === 0) drawOneFrame(performance.now());
      }
    };

    syncSize();
    drawOneFrame(lastNow);

    const tick = (now: number) => {
      if (disposed) return;
      const reduced = reduceMotionRef.current || Boolean(mediaQuery?.matches);
      if (!document.hidden && (reduced || now - lastDrawNow >= 15.5)) {
        lastDrawNow = now;
        drawOneFrame(now);
      }
      rafId = reduced ? 0 : window.requestAnimationFrame(tick);
    };

    if (!(reduceMotionRef.current || Boolean(mediaQuery?.matches))) {
      rafId = window.requestAnimationFrame(tick);
    }

    const onResize = () => { syncSize(); drawOneFrame(performance.now()); };
    window.addEventListener('resize', onResize, { passive: true });

    const onMotionChange = () => {
      const reduced = reduceMotionRef.current || Boolean(mediaQuery?.matches);
      if (reduced && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        drawOneFrame(performance.now());
      } else if (!reduced && !rafId) {
        lastNow = performance.now();
        lastDrawNow = lastNow;
        rafId = window.requestAnimationFrame(tick);
      }
    };
    mediaQuery?.addEventListener?.('change', onMotionChange);

    return () => {
      disposed = true;
      syncDataRef.current = null;
      syncPropTimeRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      mediaQuery?.removeEventListener?.('change', onMotionChange);
    };
  }, [reduceMotion]);

  return (
    <div
      className={className}
      data-soundfield-mode={data?.mode ?? 'mania'}
      data-scene-ready="true"
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
        backgroundColor: 'transparent',
        overflow: 'hidden',
      }}
    >
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
    </div>
  );
}
