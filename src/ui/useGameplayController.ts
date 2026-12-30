import { useCallback, useEffect, useRef, useState } from 'react';
import { Application } from 'pixi.js';
import type { GameSnapshot } from '../types/replay';
import { ManiaEngine } from '../core/maniaEngine';
import { StdEngine } from '../core/stdEngine';
import { SvTimeline, TimingClock } from '../core/timingClock';
import { effectiveRate } from '../core/scoring';
import { HitsoundEngine } from '../audio/hitsoundEngine';
import { createManiaRenderer, type ManiaRenderer } from '../render/maniaRenderer';
import { createStdRenderer, type StdRenderer } from '../render/stdRenderer';
import { keyCodeToLabel } from './format';
import { EMPTY_SNAPSHOT, type GameplayControllerOptions } from './gameplayTypes';

export type { GameplaySession } from './gameplayTypes';

export function useGameplayController(opts: GameplayControllerOptions) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot>(EMPTY_SNAPSHOT);
  const maniaRef = useRef<ManiaEngine | null>(null);
  const maniaRendererRef = useRef<ManiaRenderer | null>(null);
  const stdRef = useRef<StdEngine | null>(null);
  const clockRef = useRef<TimingClock | null>(null);
  const pausedRef = useRef(opts.paused);
  const fpsRef = useRef(60);
  const jitterRef = useRef(0);
  const hitsoundRef = useRef(new HitsoundEngine());

  pausedRef.current = opts.paused;

  useEffect(() => {
    hitsoundRef.current.setPack(opts.skin.hitsoundPack);
    hitsoundRef.current.setVolume(opts.hitsoundVolume * opts.masterVolume);
  }, [opts.skin.hitsoundPack, opts.hitsoundVolume, opts.masterVolume]);

  useEffect(() => {
    clockRef.current?.setOffsetMs(opts.audioOffsetMs);
  }, [opts.audioOffsetMs]);

  useEffect(() => {
    maniaRendererRef.current?.setOptions({ scrollSpeed: opts.scrollSpeed });
  }, [opts.scrollSpeed]);

  useEffect(() => {
    const session = opts.session;
    const host = hostRef.current;
    if (!session || !host) return;

    let cancelled = false;
    let rafId = 0;
    let app: Application | null = null;
    let maniaRenderer: ManiaRenderer | null = null;
    let stdRenderer: StdRenderer | null = null;
    let lastFrameMs = performance.now();
    let lastHudPush = 0;
    const frameTimes: number[] = [];

    const rate = effectiveRate(session.mods);
    const clock = new TimingClock(opts.audioEngine.getClockSource());
    clock.setRate(rate);
    clock.setOffsetMs(opts.audioOffsetMs);
    clockRef.current = clock;
    const svTimeline = new SvTimeline(session.beatmap.timingPoints);
    const scrollPosFn = (t: number) => svTimeline.timeToScrollPosition(t);

    const onJudge = (ev: { judgment: string }) => {
      if (ev.judgment !== 'MISS') hitsoundRef.current.playHit();
      else hitsoundRef.current.playComboBreak();
    };
    const engOpts = { songId: session.song.id, difficultyId: session.diffId, callbacks: { onJudgment: onJudge } };
    const maniaEngine = session.beatmap.mode === 'mania' ? new ManiaEngine(session.beatmap, session.mods, engOpts) : null;
    const stdEngine = session.beatmap.mode === 'std' ? new StdEngine(session.beatmap, session.mods, engOpts) : null;
    maniaRef.current = maniaEngine;
    stdRef.current = stdEngine;

    const maniaNotes = maniaEngine ? maniaEngine.notes.map((n) => n.note) : [];
    const stdObjects = stdEngine ? stdEngine.objects.map((o) => o.obj) : [];
    const activeNoteIds = new Set<number>();
    const heldNoteIds = new Set<number>();
    const completedIds = new Set<number>();

    const onResize = () => {
      if (!app || !host) return;
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight;
      app.renderer.resize(w, h);
      maniaRenderer?.resize(w, h);
      stdRenderer?.resize(w, h);
    };

    const boot = async () => {
      await opts.audioEngine.loadUrl(session.song.audioUrl);
      if (cancelled || !host) return;

      app = new Application();
      await app.init({
        width: host.clientWidth || window.innerWidth,
        height: host.clientHeight || window.innerHeight,
        backgroundColor: 0x050507,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      });
      if (cancelled) { app.destroy(true); return; }
      host.innerHTML = '';
      host.appendChild(app.canvas);

      if (maniaEngine) {
        maniaRenderer = createManiaRenderer({
          skin: opts.skin, keyLabels: opts.keybinds.map(keyCodeToLabel) as [string, string, string, string],
          upscroll: opts.upscroll, scrollSpeed: opts.scrollSpeed, laneCoverPct: opts.laneCoverPct,
          bgDim: opts.bgDimPct / 100, reduceMotion: opts.reduceMotion, coverUrl: session.song.coverUrl,
          timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm,
        });
        maniaRenderer.resize(app.screen.width, app.screen.height);
        maniaRendererRef.current = maniaRenderer;
        app.stage.addChild(maniaRenderer.root);
      } else if (stdEngine) {
        stdRenderer = createStdRenderer({
          skin: opts.skin, bgDim: opts.bgDimPct / 100, reduceMotion: opts.reduceMotion,
          ar: session.beatmap.ar, cs: session.beatmap.cs, coverUrl: session.song.coverUrl,
          timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm,
        });
        stdRenderer.resize(app.screen.width, app.screen.height);
        app.stage.addChild(stdRenderer.root);
      }

      opts.audioEngine.setVolumes(opts.masterVolume, opts.musicVolume, false);
      opts.audioEngine.play(0, rate, 0);
      clock.start(0);

      let renderErrorLogged = false;
      const logOnce = (tag: string, err: unknown) => {
        if (!renderErrorLogged) { renderErrorLogged = true; console.error(tag, err); }
      };

      const tick = (now: number) => {
        if (cancelled) return;
        const frameMs = now - lastFrameMs;
        const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
        lastFrameMs = now;
        frameTimes.push(frameMs);
        if (frameTimes.length > 60) frameTimes.shift();
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        fpsRef.current = avg > 0 ? 1000 / avg : 60;
        jitterRef.current = Math.sqrt(frameTimes.reduce((s, x) => s + (x - avg) ** 2, 0) / frameTimes.length);

        try {
          if (pausedRef.current) {
            if (clock.isRunning()) { clock.pause(); opts.audioEngine.pause(); }
          } else {
            if (!clock.isRunning()) { clock.resume(); opts.audioEngine.resume(); }
            const songMs = clock.nowMs();
            const bassEnergy = typeof opts.audioEngine.getAudioSpectrum === 'function'
              ? opts.audioEngine.getAudioSpectrum().bass
              : 0;

            if (maniaEngine && maniaRenderer) {
              maniaEngine.update(songMs);
              const snap = maniaEngine.getSnapshot();
              activeNoteIds.clear();
              heldNoteIds.clear();
              for (const ns of maniaEngine.notes) {
                if (ns.state === 'pending' || ns.state === 'holding') activeNoteIds.add(ns.note.id);
                if (ns.state === 'holding') heldNoteIds.add(ns.note.id);
              }
              try {
                maniaRenderer.update({
                  notes: maniaNotes, activeNoteIds, heldNoteIds, snapshot: snap, scrollPosFn, dtSeconds: dt, bassEnergy,
                  timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm, hidden: session.mods.hidden,
                });
              } catch (err) { logOnce('[keyfall] mania render error:', err); }
              if (now - lastHudPush > 50) { lastHudPush = now; setSnapshot(snap); }
              if (maniaEngine.isFinished(songMs)) { opts.audioEngine.stop(); opts.onFinish(maniaEngine.buildResult()); return; }
            } else if (stdEngine && stdRenderer) {
              stdEngine.update(songMs);
              const snap = stdEngine.getSnapshot();
              completedIds.clear();
              for (const os of stdEngine.objects) {
                if (os.state === 'hit' || os.state === 'missed') completedIds.add(os.obj.id);
              }
              try {
                stdRenderer.update({
                  objects: stdObjects, completedIds, snapshot: snap, cursor: stdEngine.cursor, dtSeconds: dt,
                  bassEnergy, timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm, hidden: session.mods.hidden,
                });
              } catch (err) { logOnce('[keyfall] std render error:', err); }
              if (now - lastHudPush > 50) { lastHudPush = now; setSnapshot(snap); }
              if (stdEngine.isFinished(songMs)) { opts.audioEngine.stop(); opts.onFinish(stdEngine.buildResult()); return; }
            }
          }
        } catch (err) { logOnce('[keyfall] tick error:', err); }
        if (!cancelled) rafId = requestAnimationFrame(tick);
      };

      window.addEventListener('resize', onResize);
      rafId = requestAnimationFrame(tick);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Escape') { e.preventDefault(); opts.onTogglePause(); return; }
      if (e.code === 'Backquote') { e.preventDefault(); opts.onRetry(); return; }
      if (e.code === 'Minus') { e.preventDefault(); opts.onAdjustOffset(-5); return; }
      if (e.code === 'Equal') { e.preventDefault(); opts.onAdjustOffset(5); return; }
      if (e.code === 'F3' && maniaRef.current) { e.preventDefault(); opts.onAdjustScrollSpeed(-1); return; }
      if (e.code === 'F4' && maniaRef.current) { e.preventDefault(); opts.onAdjustScrollSpeed(1); return; }
      if (pausedRef.current || !clockRef.current) return;
      const nowMs = clockRef.current.nowMs();
      if (maniaRef.current) {
        const lane = opts.keybinds.indexOf(e.code);
        if (lane !== -1) maniaRef.current.handleLaneDown(lane, nowMs);
      } else if (stdRef.current && ['KeyZ', 'KeyX', 'KeyD', 'KeyF'].includes(e.code)) {
        stdRef.current.handleClickDown(e.code, nowMs);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!clockRef.current) return;
      const nowMs = clockRef.current.nowMs();
      if (maniaRef.current) {
        const lane = opts.keybinds.indexOf(e.code);
        if (lane !== -1) maniaRef.current.handleLaneUp(lane, nowMs);
      } else if (stdRef.current && ['KeyZ', 'KeyX', 'KeyD', 'KeyF'].includes(e.code)) {
        stdRef.current.handleClickUp(e.code, nowMs);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!stdRef.current || !stdRenderer || !clockRef.current || !host) return;
      const rect = host.getBoundingClientRect();
      const pt = stdRenderer.screenToPlayfield(e.clientX - rect.left, e.clientY - rect.top);
      stdRef.current.handlePointerMove(pt.x, pt.y, clockRef.current.nowMs());
    };
    const onPointerDown = (e: PointerEvent) => {
      if (stdRef.current && clockRef.current) stdRef.current.handleClickDown(`mouse-${e.button}`, clockRef.current.nowMs());
    };
    const onPointerUp = (e: PointerEvent) => {
      if (stdRef.current && clockRef.current) stdRef.current.handleClickUp(`mouse-${e.button}`, clockRef.current.nowMs());
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    void boot();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      opts.audioEngine.stop();
      maniaRenderer?.destroy();
      stdRenderer?.destroy();
      app?.destroy(true);
      maniaRendererRef.current = null;
      maniaRef.current = null;
      stdRef.current = null;
      clockRef.current = null;
    };
  }, [opts.session]);

  const triggerKey = useCallback((code: string, down: boolean) => {
    if (!clockRef.current) return;
    const nowMs = clockRef.current.nowMs();
    if (maniaRef.current) {
      const lane = opts.keybinds.indexOf(code);
      if (lane !== -1) { if (down) maniaRef.current.handleLaneDown(lane, nowMs); else maniaRef.current.handleLaneUp(lane, nowMs); }
    } else if (stdRef.current) {
      if (down) stdRef.current.handleClickDown(code, nowMs); else stdRef.current.handleClickUp(code, nowMs);
    }
  }, [opts.keybinds]);

  const triggerPointer = useCallback((type: 'move' | 'down' | 'up', x: number, y: number) => {
    if (!stdRef.current || !clockRef.current) return;
    const nowMs = clockRef.current.nowMs();
    if (type === 'move') stdRef.current.handlePointerMove(x, y, nowMs);
    else if (type === 'down') { stdRef.current.handlePointerMove(x, y, nowMs); stdRef.current.handleClickDown('bridge', nowMs); }
    else stdRef.current.handleClickUp('bridge', nowMs);
  }, []);

  const getUpcomingNotes = useCallback((windowMs = 2000) => {
    if (!maniaRef.current || !clockRef.current) return [];
    return maniaRef.current.getUpcomingNotes(clockRef.current.nowMs(), windowMs);
  }, []);

  return {
    hostRef, snapshot, fpsRef, jitterRef, clockRef, triggerKey, triggerPointer, getUpcomingNotes,
    getLiveSnapshot: () => maniaRef.current?.getSnapshot() ?? stdRef.current?.getSnapshot() ?? snapshot,
  };
}
