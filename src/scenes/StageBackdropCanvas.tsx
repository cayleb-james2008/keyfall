import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine';
import type {
  SceneFrameState,
  SceneRenderer,
  SceneSongData,
  StageBackdropCanvasProps,
  StageBounds,
  StageLookId,
} from './sceneTypes';
import { computeStageBounds } from './sceneMath';
import { applyCalloutStyle } from './sceneSprites';
import { createTopographyScene } from './topographyScene';
import { createOrbitScene } from './orbitScene';
import { createSynapseScene } from './synapseScene';

export type { StageBackdropCanvasProps, StageLookId, SceneSongData };

const MAX_CALLOUTS = 6;
const MONO_STACK = '"Share Tech Mono", ui-monospace, SFMono-Regular, monospace';

function createRendererForLook(look: StageLookId): SceneRenderer {
  if (look === 'orbit') return createOrbitScene();
  if (look === 'synapse') return createSynapseScene();
  return createTopographyScene();
}

export function StageBackdropCanvas({
  look,
  song,
  reduceMotion = false,
  className,
}: StageBackdropCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const slotRefs = useRef<Array<HTMLDivElement | null>>([]);
  const titleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const subRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);
  const songRef = useRef<SceneSongData | null>(song);
  const reduceMotionRef = useRef<boolean>(reduceMotion);

  songRef.current = song;
  reduceMotionRef.current = reduceMotion;

  // Update active renderer on song change (and repaint immediately if reduced-motion static)
  useEffect(() => {
    rendererRef.current?.setSong(song);
    redrawRef.current?.();
  }, [song]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const renderer = createRendererForLook(look);
    renderer.setSong(songRef.current);
    rendererRef.current = renderer;

    const bounds: StageBounds = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, cx: 0, cy: 0 };
    const frame: SceneFrameState = {
      timeSec: 0,
      dt: 0,
      width: 0,
      height: 0,
      dpr: 1,
      reduceMotion: false,
      audio: audioEngine.getAudioSpectrum(),
      bounds,
    };

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let rafId = 0;
    let lastNow = performance.now();
    const startNow = lastNow;
    let disposed = false;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(320, Math.round(rect.width || window.innerWidth || 1280));
      cssH = Math.max(240, Math.round(rect.height || window.innerHeight || 720));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      computeStageBounds(cssW, cssH, bounds);
      renderer.resize(cssW, cssH, dpr);
    };

    const syncCallouts = () => {
      const list = renderer.getCallouts();
      for (let i = 0; i < MAX_CALLOUTS; i++) {
        const box = slotRefs.current[i];
        const titleEl = titleRefs.current[i];
        const subEl = subRefs.current[i];
        if (!box || !titleEl || !subEl) continue;
        const c = i < list.length ? list[i] : null;
        if (!c || !c.visible) {
          if (box.style.opacity !== '0') box.style.opacity = '0';
          continue;
        }
        applyCalloutStyle(box, titleEl, subEl, c);
      }
    };

    const drawOneFrame = (now: number) => {
      const reduced = reduceMotionRef.current || Boolean(mediaQuery?.matches);
      frame.dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      frame.timeSec = reduced ? 0 : (now - startNow) / 1000;
      frame.width = cssW;
      frame.height = cssH;
      frame.dpr = dpr;
      frame.reduceMotion = reduced;
      frame.audio = audioEngine.getAudioSpectrum();
      computeStageBounds(cssW, cssH, bounds);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderer.render(ctx, frame);
      syncCallouts();
    };

    redrawRef.current = () => {
      if (!disposed && rafId === 0) drawOneFrame(performance.now());
    };

    syncSize();
    drawOneFrame(lastNow);

    const tick = (now: number) => {
      if (disposed) return;
      const reduced = reduceMotionRef.current || Boolean(mediaQuery?.matches);
      drawOneFrame(now);
      rafId = reduced ? 0 : window.requestAnimationFrame(tick);
    };

    if (!(reduceMotionRef.current || Boolean(mediaQuery?.matches))) {
      rafId = window.requestAnimationFrame(tick);
    }

    const onResize = () => {
      syncSize();
      drawOneFrame(performance.now());
    };
    window.addEventListener('resize', onResize, { passive: true });

    const onMotionChange = () => {
      const reduced = reduceMotionRef.current || Boolean(mediaQuery?.matches);
      if (reduced && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        drawOneFrame(performance.now());
      } else if (!reduced && !rafId) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };
    mediaQuery?.addEventListener?.('change', onMotionChange);

    return () => {
      disposed = true;
      redrawRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      mediaQuery?.removeEventListener?.('change', onMotionChange);
      renderer.dispose();
      if (rendererRef.current === renderer) rendererRef.current = null;
    };
  }, [look, reduceMotion]);

  return (
    <div
      className={className}
      data-stage-look={look}
      data-scene-ready="true"
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
        backgroundColor: '#000000',
        overflow: 'hidden',
      }}
    >
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        {Array.from({ length: MAX_CALLOUTS }, (_, i) => (
          <div
            key={i}
            ref={(el) => { slotRefs.current[i] = el; }}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              opacity: 0,
              willChange: 'transform',
              fontFamily: MONO_STACK,
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1.2,
              textAlign: 'center',
              whiteSpace: 'nowrap',
              borderRadius: 0,
            }}
          >
            <div ref={(el) => { titleRefs.current[i] = el; }} />
            <div
              ref={(el) => { subRefs.current[i] = el; }}
              style={{ fontSize: '9.5px', letterSpacing: '0.04em', marginTop: '1px' }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
