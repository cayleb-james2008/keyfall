import { useCallback, useEffect, useRef, useState } from 'react';
import { Application } from 'pixi.js';
import type { GameSnapshot } from '../types/replay';
import { ManiaEngine } from '../core/maniaEngine';
import { StdEngine } from '../core/stdEngine';
import { SvTimeline, TimingClock } from '../core/timingClock';
import { effectiveRate } from '../core/scoring';
import { HitsoundEngine } from '../audio/hitsoundEngine';
import { createManiaRenderer, type ManiaRenderer, type ManiaRenderFrame } from '../render/maniaRenderer';
import { createStdRenderer, type StdRenderer, type StdRenderFrame } from '../render/stdRenderer';
import { keyCodeToLabel } from './format';
import { attachGameplayInput, buildGoldNoteIds, createGameplayCallbacks } from './gameplayInput';
import { useResumeCountdown } from './useBridgeAndKeys';
import {
  computeLeadInMs, DEFAULT_LIVE_MODIFIERS, EMPTY_LIVE_HUD, EMPTY_SNAPSHOT,
  type ExtStdEngine, type ExtStdRenderer, type GameplayControllerOptions,
  type HitsoundExt, type LiveIncrementalHudState,
} from './gameplayTypes';

export type { GameplaySession, LiveGameplayModifiers, LiveIncrementalHudState, RivalBossConfig } from './gameplayTypes';
type ExtManiaFrame = ManiaRenderFrame & { goldNoteIds?: ReadonlySet<number>; feverIntensity?: number };
type ExtStdFrame = StdRenderFrame & { goldNoteIds?: ReadonlySet<number>; feverIntensity?: number };

export function useGameplayController(opts: GameplayControllerOptions) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot>(EMPTY_SNAPSHOT);
  const [liveHud, setLiveHud] = useState<LiveIncrementalHudState>(EMPTY_LIVE_HUD);
  const liveHudRef = useRef<LiveIncrementalHudState>(EMPTY_LIVE_HUD);
  const maniaRef = useRef<ManiaEngine | null>(null);
  const maniaRendererRef = useRef<ManiaRenderer | null>(null);
  const stdRef = useRef<StdEngine | null>(null);
  const stdRendererRef = useRef<StdRenderer | null>(null);
  const clockRef = useRef<TimingClock | null>(null);
  const rateRef = useRef(1); const fpsRef = useRef(60); const jitterRef = useRef(0);
  const hitsoundRef = useRef(new HitsoundEngine());
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const hsExt = () => hitsoundRef.current as unknown as HitsoundExt;
  const playAudio = useCallback((offsetMs: number, rate: number, fadeInMs: number, delaySec: number) => {
    const eng = optsRef.current.audioEngine;
    (eng.play as (o?: number, r?: number, f?: number, d?: number) => void).call(eng, offsetMs, rate, fadeInMs, delaySec);
  }, []);

  const resumeClockAndAudio = useCallback(() => {
    const clock = clockRef.current;
    if (!clock || clock.isRunning()) return;
    const nowMs = clock.nowMs();
    clock.resume();
    if (nowMs < 0) playAudio(0, rateRef.current, 0, Math.max(0, -nowMs) / (1000 * rateRef.current));
    else optsRef.current.audioEngine.resume();
  }, [playAudio]);

  const {
    resumeCountdown, countdownRef, pausedRef, clearCountdown, pauseNow, requestResume, resumeImmediate,
  } = useResumeCountdown({
    paused: opts.paused,
    onSetPaused: (p) => (optsRef.current.onSetPaused ? optsRef.current.onSetPaused(p) : optsRef.current.onTogglePause()),
    onTick: (final) => hsExt().playCountdownTick?.(final),
    onPauseEngine: () => { if (clockRef.current?.isRunning()) { clockRef.current.pause(); optsRef.current.audioEngine.pause(); } },
    onResumeEngine: resumeClockAndAudio,
  });

  useEffect(() => {
    hitsoundRef.current.setPack(opts.skin.hitsoundPack);
    hitsoundRef.current.setVolume(opts.hitsoundVolume * opts.masterVolume);
  }, [opts.skin.hitsoundPack, opts.hitsoundVolume, opts.masterVolume]);
  useEffect(() => { clockRef.current?.setOffsetMs(opts.audioOffsetMs); }, [opts.audioOffsetMs]);
  useEffect(() => { maniaRendererRef.current?.setOptions({ scrollSpeed: opts.scrollSpeed }); }, [opts.scrollSpeed]);
  useEffect(() => {
    maniaRendererRef.current?.setOptions({ keyLabels: opts.keybinds.map(keyCodeToLabel) as [string, string, string, string] });
  }, [opts.keybinds]);
  useEffect(() => {
    (stdRendererRef.current as unknown as ExtStdRenderer | null)?.setOptions({
      stdKeyLabels: opts.stdKeybinds.map(keyCodeToLabel) as [string, string],
    });
  }, [opts.stdKeybinds]);

  useEffect(() => {
    const session = opts.session;
    const host = hostRef.current;
    if (!session || !host) return;

    let cancelled = false; let rafId = 0; let app: Application | null = null;
    let maniaRenderer: ManiaRenderer | null = null; let stdRenderer: StdRenderer | null = null;
    let lastFrameMs = performance.now(); let lastHudPush = 0;
    const frameTimes: number[] = [];

    const rate = effectiveRate(session.mods);
    rateRef.current = rate;
    const clock = new TimingClock(opts.audioEngine.getClockSource());
    clock.setRate(rate); clock.setOffsetMs(opts.audioOffsetMs); clockRef.current = clock;
    const svTimeline = new SvTimeline(session.beatmap.timingPoints);
    const scrollPosFn = (t: number) => svTimeline.timeToScrollPosition(t);

    const initMods = { ...DEFAULT_LIVE_MODIFIERS, ...optsRef.current.gameplayModifiers };
    const goldNoteIds = buildGoldNoteIds(session.beatmap, initMods.goldNoteChance);
    const callbacks = createGameplayCallbacks({
      beatmap: session.beatmap, skin: opts.skin, getHs: hsExt,
      getManiaEngine: () => maniaRef.current, getStdEngine: () => stdRef.current,
      getManiaRenderer: () => maniaRenderer, getStdRenderer: () => stdRenderer,
      goldNoteIds, getModifiers: () => ({ ...DEFAULT_LIVE_MODIFIERS, ...optsRef.current.gameplayModifiers }),
      rivalBoss: optsRef.current.rivalBoss ?? null,
      onLivePulse: (amt) => optsRef.current.onLivePulse?.(amt),
      onRivalDamage: (dmg, rem) => optsRef.current.onRivalDamage?.(dmg, rem),
      onRivalBroken: (era) => optsRef.current.onRivalBroken?.(era),
    });
    const initHud = callbacks.getLiveHud();
    liveHudRef.current = initHud; setLiveHud(initHud);

    const maniaEngine = session.beatmap.mode === 'mania'
      ? new ManiaEngine(session.beatmap, session.mods, { songId: session.song.id, difficultyId: session.diffId, callbacks }) : null;
    const stdEngine = session.beatmap.mode === 'std'
      ? new StdEngine(session.beatmap, session.mods, { songId: session.song.id, difficultyId: session.diffId, stdKeybinds: optsRef.current.stdKeybinds, callbacks }) : null;
    maniaRef.current = maniaEngine; stdRef.current = stdEngine;

    const maniaNotes = maniaEngine ? maniaEngine.notes.map((n) => n.note) : [];
    const stdObjects = stdEngine ? stdEngine.objects.map((o) => o.obj) : [];
    const activeNoteIds = new Set<number>(); const heldNoteIds = new Set<number>();
    const heldLanesScratch: number[] = []; const completedIds = new Set<number>();

    const onResize = () => {
      if (!app || !host) return;
      const w = host.clientWidth || window.innerWidth; const h = host.clientHeight || window.innerHeight;
      app.renderer.resize(w, h); maniaRenderer?.resize(w, h); stdRenderer?.resize(w, h);
    };

    const boot = async () => {
      hsExt().warmup?.();
      await opts.audioEngine.loadUrl(session.song.audioUrl);
      if (cancelled || !host) return;
      app = new Application();
      await app.init({
        width: host.clientWidth || window.innerWidth, height: host.clientHeight || window.innerHeight,
        backgroundColor: 0x050507, antialias: true, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true,
      });
      if (cancelled) { app.destroy(true); return; }
      host.innerHTML = ''; host.appendChild(app.canvas);

      if (maniaEngine) {
        maniaRenderer = createManiaRenderer({
          skin: opts.skin, keyLabels: optsRef.current.keybinds.map(keyCodeToLabel) as [string, string, string, string],
          upscroll: opts.upscroll, scrollSpeed: opts.scrollSpeed, laneCoverPct: opts.laneCoverPct,
          bgDim: opts.bgDimPct / 100, reduceMotion: opts.reduceMotion,
          coverUrl: session.song.coverUrl, timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm,
          duelMode: Boolean(optsRef.current.rivalBoss), rivalName: optsRef.current.rivalBoss?.name,
          visuals: session.song.visuals,
        });
        maniaRenderer.resize(app.screen.width, app.screen.height); maniaRendererRef.current = maniaRenderer;
        app.stage.addChild(maniaRenderer.root);
      } else if (stdEngine) {
        stdRenderer = createStdRenderer({
          skin: opts.skin, bgDim: opts.bgDimPct / 100, reduceMotion: opts.reduceMotion,
          ar: session.beatmap.ar, cs: session.beatmap.cs, coverUrl: session.song.coverUrl,
          timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm,
          stdKeyLabels: optsRef.current.stdKeybinds.map(keyCodeToLabel) as [string, string],
        });
        stdRenderer.resize(app.screen.width, app.screen.height); stdRendererRef.current = stdRenderer;
        app.stage.addChild(stdRenderer.root);
      }

      const leadInMs = computeLeadInMs(session.beatmap);
      opts.audioEngine.setVolumes(opts.masterVolume, opts.musicVolume, false);
      playAudio(0, rate, 0, leadInMs > 0 ? leadInMs / (1000 * rate) : 0);
      clock.start(leadInMs > 0 ? -leadInMs : 0);

      let errLogged = false;
      const logOnce = (tag: string, err: unknown) => { if (!errLogged) { errLogged = true; console.error(tag, err); } };
      const pushHud = (snap: GameSnapshot, now: number) => {
        if (now - lastHudPush <= 50) return;
        lastHudPush = now; const hud = callbacks.getLiveHud();
        liveHudRef.current = hud; setSnapshot(snap); setLiveHud(hud);
      };

      const tick = (now: number) => {
        if (cancelled) return;
        const frameMs = now - lastFrameMs;
        const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
        lastFrameMs = now;
        frameTimes.push(frameMs); if (frameTimes.length > 60) frameTimes.shift();
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        fpsRef.current = avg > 0 ? 1000 / avg : 60;
        jitterRef.current = Math.sqrt(frameTimes.reduce((s, x) => s + (x - avg) ** 2, 0) / frameTimes.length);

        try {
          if (pausedRef.current || countdownRef.current !== null) {
            if (clock.isRunning()) { clock.pause(); opts.audioEngine.pause(); }
          } else {
            if (!clock.isRunning()) resumeClockAndAudio();
            const songMs = clock.nowMs();
            const bassEnergy = typeof opts.audioEngine.getAudioSpectrum === 'function' ? opts.audioEngine.getAudioSpectrum().bass : 0;
            if (maniaEngine && maniaRenderer) {
              maniaEngine.update(songMs);
              const snap = maniaEngine.getSnapshot();
              activeNoteIds.clear(); heldNoteIds.clear(); heldLanesScratch.length = 0;
              for (const ns of maniaEngine.notes) {
                if (ns.state === 'pending' || ns.state === 'holding') activeNoteIds.add(ns.note.id);
                if (ns.state === 'holding') { heldNoteIds.add(ns.note.id); heldLanesScratch.push(ns.note.lane); }
              }
              callbacks.stepFrame(dt, heldLanesScratch, null, false, songMs);
              const frame: ExtManiaFrame = {
                notes: maniaNotes, activeNoteIds, heldNoteIds, snapshot: snap, scrollPosFn, dtSeconds: dt, bassEnergy,
                timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm, hidden: session.mods.hidden,
                goldNoteIds, feverIntensity: callbacks.getFeverIntensity(), duelState: callbacks.getLiveHud().duel,
              };
              try { maniaRenderer.update(frame); } catch (err) { logOnce('[keyfall] mania render error:', err); }
              pushHud(snap, now);
              if (maniaEngine.isFinished(songMs)) { liveHudRef.current = callbacks.getLiveHud(); opts.audioEngine.stop(); optsRef.current.onFinish(maniaEngine.buildResult()); return; }
            } else if (stdEngine && stdRenderer) {
              stdEngine.update(songMs);
              const snap = stdEngine.getSnapshot();
              completedIds.clear();
              for (const os of stdEngine.objects) if (os.state === 'hit' || os.state === 'missed') completedIds.add(os.obj.id);
              const extStd = stdEngine as ExtStdEngine;
              const spin = extStd.getActiveSpinnerState?.() ?? null;
              const tracking = extStd.isTrackingSlider?.() ?? false;
              callbacks.stepFrame(dt, heldLanesScratch, stdEngine.cursor, tracking, songMs);
              const stdFrame: ExtStdFrame = {
                objects: stdObjects, completedIds, snapshot: snap, cursor: stdEngine.cursor, dtSeconds: dt, bassEnergy,
                spinnerRpm: spin?.rpm ?? 0, spinnerProgress: spin?.progress ?? 0, activeSliderTracking: tracking,
                cursorPressed: stdEngine.pointerDown, timingPoints: session.beatmap.timingPoints,
                bpm: session.beatmap.bpm, hidden: session.mods.hidden, goldNoteIds, feverIntensity: callbacks.getFeverIntensity(),
              };
              try { stdRenderer.update(stdFrame); } catch (err) { logOnce('[keyfall] std render error:', err); }
              pushHud(snap, now);
              if (stdEngine.isFinished(songMs)) { liveHudRef.current = callbacks.getLiveHud(); opts.audioEngine.stop(); optsRef.current.onFinish(stdEngine.buildResult()); return; }
            }
          }
        } catch (err) { logOnce('[keyfall] tick error:', err); }
        if (!cancelled) rafId = requestAnimationFrame(tick);
      };
      window.addEventListener('resize', onResize); rafId = requestAnimationFrame(tick);
    };

    const detachInput = attachGameplayInput({
      host, clockRef, maniaRef, stdRef, stdRendererRef,
      getKeybinds: () => optsRef.current.keybinds, getStdKeybinds: () => optsRef.current.stdKeybinds,
      isBlocked: () => pausedRef.current || countdownRef.current !== null,
      onEscape: () => { if (pausedRef.current) requestResume(); else pauseNow(); },
      onRetry: () => optsRef.current.onRetry(),
      onAdjustOffset: (d) => optsRef.current.onAdjustOffset(d),
      onAdjustScrollSpeed: (d) => optsRef.current.onAdjustScrollSpeed(d),
    });
    void boot();

    return () => {
      cancelled = true; clearCountdown(); cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize); detachInput(); opts.audioEngine.stop();
      maniaRenderer?.destroy(); stdRenderer?.destroy(); app?.destroy(true);
      maniaRendererRef.current = null; stdRendererRef.current = null;
      maniaRef.current = null; stdRef.current = null; clockRef.current = null;
    };
  }, [opts.session]);

  const triggerKey = useCallback((code: string, down: boolean) => {
    if (!clockRef.current) return;
    const nowMs = clockRef.current.nowMs();
    if (maniaRef.current) {
      const lane = optsRef.current.keybinds.indexOf(code);
      if (lane !== -1) { if (down) maniaRef.current.handleLaneDown(lane, nowMs); else maniaRef.current.handleLaneUp(lane, nowMs); }
    } else if (stdRef.current) {
      if (down) stdRef.current.handleClickDown(code, nowMs); else stdRef.current.handleClickUp(code, nowMs);
    }
  }, []);

  const triggerPointer = useCallback((type: 'move' | 'down' | 'up', x: number, y: number) => {
    if (!stdRef.current || !clockRef.current) return;
    const nowMs = clockRef.current.nowMs();
    if (type === 'move') stdRef.current.handlePointerMove(x, y, nowMs);
    else if (type === 'down') { stdRef.current.handlePointerMove(x, y, nowMs); stdRef.current.handleClickDown('bridge', nowMs); }
    else stdRef.current.handleClickUp('bridge', nowMs);
  }, []);

  const getUpcomingNotes = useCallback((windowMs = 2000) => {
    return maniaRef.current && clockRef.current ? maniaRef.current.getUpcomingNotes(clockRef.current.nowMs(), windowMs) : [];
  }, []);

  return {
    hostRef, snapshot, liveHud, liveHudRef, resumeCountdown, requestResume, resumeImmediate, pauseNow,
    fpsRef, jitterRef, clockRef, triggerKey, triggerPointer, getUpcomingNotes,
    getLiveSnapshot: () => maniaRef.current?.getSnapshot() ?? stdRef.current?.getSnapshot() ?? snapshot,
  };
}
