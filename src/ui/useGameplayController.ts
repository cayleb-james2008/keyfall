import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Application } from 'pixi.js';
import type { GameSnapshot } from '../types/replay';
import type { VisualMode } from '../types/skin';
import { ManiaEngine } from '../core/maniaEngine';
import { StdEngine } from '../core/stdEngine';
import { SvTimeline, TimingClock } from '../core/timingClock';
import { effectiveRate } from '../core/scoring';
import { classifyAccomplishment } from '../core/accomplishment';
import { HitsoundEngine } from '../audio/hitsoundEngine';
import { createManiaRenderer, type ManiaRenderer, type ManiaRenderFrame } from '../render/maniaRenderer';
import { createStdRenderer, type StdRenderer, type StdRenderFrame } from '../render/stdRenderer';
import { keyCodeToLabel } from './format';
import { syncVideoToClock } from './videoSyncController';
import { attachGameplayInput, buildGoldNoteIds, createGameplayCallbacks } from './gameplayInput';
import { useResumeCountdown } from './useBridgeAndKeys';
import {
  computeLeadInMs, createHudDomCache, DEFAULT_LIVE_MODIFIERS, EMPTY_LIVE_HUD, EMPTY_SNAPSHOT, paintHudDom,
  type ExtManiaRenderer, type ExtStdEngine, type ExtStdRenderer, type GameplayControllerOptions,
  type HitsoundExt, type HudDomRefs, type LiveGameplayModifiers, type LiveIncrementalHudState,
} from './gameplayTypes';

export type { GameplaySession, HudDomRefs, LiveGameplayModifiers, LiveIncrementalHudState, RivalBossConfig } from './gameplayTypes';
type ExtManiaFrame = ManiaRenderFrame & {
  goldNoteIds?: ReadonlySet<number>; feverIntensity?: number;
  fftBins?: Uint8Array; midEnergy?: number; highEnergy?: number; startIdx?: number;
};
type ExtStdFrame = StdRenderFrame & {
  goldNoteIds?: ReadonlySet<number>; feverIntensity?: number;
  fftBins?: Uint8Array; midEnergy?: number; highEnergy?: number;
};

export function useGameplayController(opts: GameplayControllerOptions) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null), hpFillRef = useRef<HTMLDivElement | null>(null);
  const hpValRef = useRef<HTMLSpanElement | null>(null), scoreRef = useRef<HTMLDivElement | null>(null);
  const accRef = useRef<HTMLSpanElement | null>(null), fpsDomRef = useRef<HTMLSpanElement | null>(null);
  const pulseRef = useRef<HTMLSpanElement | null>(null), feverFillRef = useRef<HTMLDivElement | null>(null), videoRef = useRef<HTMLVideoElement | null>(null);
  const hudDomRefs = useMemo<HudDomRefs>(() => ({ progressFillRef, hpFillRef, hpValRef, scoreRef, accRef, fpsRef: fpsDomRef, pulseRef, feverFillRef, videoRef }), []);
  const [snapshot, setSnapshot] = useState<GameSnapshot>(EMPTY_SNAPSHOT);
  const [liveHud, setLiveHud] = useState<LiveIncrementalHudState>(EMPTY_LIVE_HUD);
  const liveHudRef = useRef<LiveIncrementalHudState>(EMPTY_LIVE_HUD);
  const maniaRef = useRef<ManiaEngine | null>(null); const maniaRendererRef = useRef<ManiaRenderer | null>(null);
  const stdRef = useRef<StdEngine | null>(null); const stdRendererRef = useRef<StdRenderer | null>(null);
  const clockRef = useRef<TimingClock | null>(null); const hitsoundRef = useRef(new HitsoundEngine());
  const rateRef = useRef(1); const fpsRef = useRef(60); const jitterRef = useRef(0);
  const optsRef = useRef(opts); optsRef.current = opts;

  const hsExt = () => hitsoundRef.current as unknown as HitsoundExt;
  const playAudio = useCallback((offsetMs: number, rate: number, fadeInMs: number, delaySec: number) => {
    const eng = optsRef.current.audioEngine;
    (eng.play as (o?: number, r?: number, f?: number, d?: number) => void).call(eng, offsetMs, rate, fadeInMs, delaySec);
  }, []);
  const resumeClockAndAudio = useCallback(() => {
    const clock = clockRef.current; if (!clock || clock.isRunning()) return;
    const nowMs = clock.nowMs(); clock.resume();
    if (nowMs < 0) playAudio(0, rateRef.current, 0, Math.max(0, -nowMs) / (1000 * rateRef.current));
    else optsRef.current.audioEngine.resume();
  }, [playAudio]);
  const { resumeCountdown, countdownRef, pausedRef, clearCountdown, pauseNow, requestResume, resumeImmediate } = useResumeCountdown({
    paused: opts.paused,
    onSetPaused: (p) => (optsRef.current.onSetPaused ? optsRef.current.onSetPaused(p) : optsRef.current.onTogglePause()),
    onTick: (final) => hsExt().playCountdownTick?.(final),
    onPauseEngine: () => { if (clockRef.current?.isRunning()) { clockRef.current.pause(); optsRef.current.audioEngine.pause(); } },
    onResumeEngine: resumeClockAndAudio,
  });

  useEffect(() => {
    hitsoundRef.current.setPack(opts.skin.hitsoundPack); hitsoundRef.current.setVolume(opts.hitsoundVolume * opts.masterVolume);
  }, [opts.skin.hitsoundPack, opts.hitsoundVolume, opts.masterVolume]);
  useEffect(() => { clockRef.current?.setOffsetMs(opts.audioOffsetMs); }, [opts.audioOffsetMs]);
  useEffect(() => { maniaRendererRef.current?.setOptions({ scrollSpeed: opts.scrollSpeed }); }, [opts.scrollSpeed]);
  useEffect(() => { maniaRendererRef.current?.setOptions({ keyLabels: opts.keybinds.map(keyCodeToLabel) as [string, string, string, string] }); }, [opts.keybinds]);
  useEffect(() => { (stdRendererRef.current as unknown as ExtStdRenderer | null)?.setOptions({ stdKeyLabels: opts.stdKeybinds.map(keyCodeToLabel) as [string, string] }); }, [opts.stdKeybinds]);
  useEffect(() => {
    const mode: VisualMode = opts.visualMode ?? 'video', videoActive = mode === 'video' && Boolean(opts.session?.song.videoUrl);
    for (const r of [maniaRendererRef.current as unknown as ExtManiaRenderer | null, stdRendererRef.current as unknown as ExtStdRenderer | null]) { r?.setVisualMode?.(mode); r?.setVideoActive?.(videoActive); }
  }, [opts.visualMode, opts.session?.song.videoUrl]);

  useEffect(() => {
    const session = opts.session; const host = hostRef.current;
    if (!session || !host) return;
    let cancelled = false; let finished = false; let rafId = 0; let app: Application | null = null;
    let maniaRenderer: ManiaRenderer | null = null; let stdRenderer: StdRenderer | null = null;
    let lastManiaFrame: ExtManiaFrame | null = null; let lastStdFrame: ExtStdFrame | null = null;
    let lastFrameMs = performance.now(); let lastFpsPaint = 0; let lastSpecMs = -1000; let lastVideoSyncMs = -1000; let videoWasPaused = false;
    let cachedSpec: ReturnType<typeof opts.audioEngine.getAudioSpectrum> | null = null;
    let lastGrade = EMPTY_SNAPSHOT.grade; let lastShield = -1; let lastBroken = false;
    let lastFeverActive = false; let lastShowFever = false; let lastHasPulse = false; let lastDuelKey = '';
    const hudCache = createHudDomCache();
    const frameTimes = new Float32Array(60); let ftIdx = 0; let ftCount = 0;

    const rate = effectiveRate(session.mods); rateRef.current = rate;
    const clock = new TimingClock(opts.audioEngine.getClockSource());
    clock.setRate(rate); clock.setOffsetMs(opts.audioOffsetMs); clockRef.current = clock;
    const svTimeline = new SvTimeline(session.beatmap.timingPoints);
    const scrollPosFn = (t: number) => svTimeline.timeToScrollPosition(t);
    const modsScratch: LiveGameplayModifiers = { ...DEFAULT_LIVE_MODIFIERS };
    const initMods = Object.assign(modsScratch, DEFAULT_LIVE_MODIFIERS, optsRef.current.gameplayModifiers);
    const goldNoteIds = buildGoldNoteIds(session.beatmap, initMods.goldNoteChance);
    const callbacks = createGameplayCallbacks({
      beatmap: session.beatmap, skin: opts.skin, getHs: hsExt,
      getManiaEngine: () => maniaRef.current, getStdEngine: () => stdRef.current,
      getManiaRenderer: () => maniaRenderer, getStdRenderer: () => stdRenderer,
      goldNoteIds, getModifiers: () => Object.assign(modsScratch, DEFAULT_LIVE_MODIFIERS, optsRef.current.gameplayModifiers),
      rivalBoss: optsRef.current.rivalBoss ?? null,
      onLivePulse: (amt) => optsRef.current.onLivePulse?.(amt),
      onRivalDamage: (dmg, rem) => optsRef.current.onRivalDamage?.(dmg, rem),
      onRivalBroken: (era) => optsRef.current.onRivalBroken?.(era),
    });
    const initHud = callbacks.getLiveHud(); liveHudRef.current = initHud; setLiveHud(initHud);

    const maniaEngine = session.beatmap.mode === 'mania'
      ? new ManiaEngine(session.beatmap, session.mods, { songId: session.song.id, difficultyId: session.diffId, callbacks }) : null;
    const stdEngine = session.beatmap.mode === 'std'
      ? new StdEngine(session.beatmap, session.mods, { songId: session.song.id, difficultyId: session.diffId, stdKeybinds: optsRef.current.stdKeybinds, callbacks }) : null;
    maniaRef.current = maniaEngine; stdRef.current = stdEngine;
    const maniaNotes = maniaEngine ? maniaEngine.notes.map((n) => n.note) : [];
    const stdObjects = stdEngine ? stdEngine.objects.map((o) => o.obj) : [];
    const heldLanesScratch: number[] = []; const completedIds = new Set<number>();

    const onResize = () => {
      if (!app || !host) return;
      const w = host.clientWidth || window.innerWidth; const h = host.clientHeight || window.innerHeight;
      app.renderer.resize(w, h); maniaRenderer?.resize(w, h); stdRenderer?.resize(w, h);
    };

    const boot = async () => {
      hitsoundRef.current.attachContext?.(opts.audioEngine.ensureContext());
      hsExt().warmup?.();
      let buf = await opts.audioEngine.loadUrl(session.song.audioUrl);
      if (!buf && !cancelled) buf = await opts.audioEngine.loadUrl(session.song.audioUrl);
      if (cancelled || !host || !buf) { if (!cancelled && !buf) console.error('[keyfall] Audio load failed:', session.song.audioUrl); return; }
      const w = host.clientWidth || window.innerWidth; const h = host.clientHeight || window.innerHeight;
      app = new Application();
      await app.init({
        width: w, height: h, backgroundAlpha: 0, antialias: false,
        powerPreference: 'high-performance', resolution: Math.min(window.devicePixelRatio || 1, w >= 2560 ? 1 : 1.5), autoDensity: true,
      });
      if (cancelled) { app.destroy(true); return; }
      host.innerHTML = ''; host.appendChild(app.canvas);
      const mode: VisualMode = optsRef.current.visualMode ?? 'video';
      const videoActive = mode === 'video' && Boolean(session.song.videoUrl);
      if (maniaEngine) {
        maniaRenderer = createManiaRenderer({
          skin: opts.skin, keyLabels: optsRef.current.keybinds.map(keyCodeToLabel) as [string, string, string, string],
          upscroll: opts.upscroll, scrollSpeed: opts.scrollSpeed, laneCoverPct: opts.laneCoverPct,
          bgDim: session.song.category === 'edit-mix' ? Math.min(opts.bgDimPct / 100, 0.36) : opts.bgDimPct / 100, reduceMotion: opts.reduceMotion, coverUrl: session.song.coverUrl,
          timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm,
          duelMode: Boolean(optsRef.current.rivalBoss), rivalName: optsRef.current.rivalBoss?.name, visuals: session.song.visuals,
        });
        const extM = maniaRenderer as unknown as ExtManiaRenderer;
        extM.setVisualMode?.(mode); extM.setVideoActive?.(videoActive);
        maniaRenderer.resize(app.screen.width, app.screen.height); maniaRendererRef.current = maniaRenderer;
        app.stage.addChild(maniaRenderer.root);
      } else if (stdEngine) {
        stdRenderer = createStdRenderer({
          skin: opts.skin, bgDim: session.song.category === 'edit-mix' ? Math.min(opts.bgDimPct / 100, 0.36) : opts.bgDimPct / 100, reduceMotion: opts.reduceMotion,
          ar: session.beatmap.ar, cs: session.beatmap.cs, coverUrl: session.song.coverUrl,
          timingPoints: session.beatmap.timingPoints, bpm: session.beatmap.bpm,
          stdKeyLabels: optsRef.current.stdKeybinds.map(keyCodeToLabel) as [string, string],
        });
        const extS = stdRenderer as unknown as ExtStdRenderer;
        extS.setVisualMode?.(mode); extS.setVideoActive?.(videoActive);
        stdRenderer.resize(app.screen.width, app.screen.height); stdRendererRef.current = stdRenderer;
        app.stage.addChild(stdRenderer.root);
      }

      const leadInMs = computeLeadInMs(session.beatmap);
      opts.audioEngine.setVolumes(opts.masterVolume, opts.musicVolume, false);
      playAudio(0, rate, 0, leadInMs > 0 ? leadInMs / (1000 * rate) : 0);
      clock.start(leadInMs > 0 ? -leadInMs : 0);
      let errLogged = false;
      const logOnce = (tag: string, err: unknown) => { if (!errLogged) { errLogged = true; console.error(tag, err); } };
      const pushHud = (snap: GameSnapshot, now: number, avgMs: number) => {
        const hud = callbacks.getLiveHud(); liveHudRef.current = hud;
        const updateFps = now - lastFpsPaint > 120; if (updateFps) lastFpsPaint = now;
        paintHudDom(hudDomRefs, snap, fpsRef.current, avgMs, updateFps, hudCache, hud);
        const duelKey = hud.duel ? `${hud.duel.won}:${hud.duel.rivalBroken}:${Math.round(hud.duel.clashRemainingSec)}` : '';
        const showFever = hud.feverUnlocked || hud.feverActive || hud.feverPct > 0, hasPulse = hud.liveRunPulse > 0;
        if (snap.grade === lastGrade && hud.shieldLeft === lastShield && hud.rivalBroken === lastBroken && hud.feverActive === lastFeverActive && showFever === lastShowFever && hasPulse === lastHasPulse && duelKey === lastDuelKey) return;
        lastGrade = snap.grade; lastShield = hud.shieldLeft; lastBroken = hud.rivalBroken;
        lastFeverActive = hud.feverActive; lastShowFever = showFever; lastHasPulse = hasPulse; lastDuelKey = duelKey;
        setSnapshot({ ...snap }); setLiveHud({ ...hud, duel: hud.duel ? { ...hud.duel } : null });
      };

      const tick = (now: number) => {
        if (cancelled) return;
        const tickStart = performance.now();
        const frameMs = now - lastFrameMs; const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000)); lastFrameMs = now;
        frameTimes[ftIdx] = frameMs; ftIdx = (ftIdx + 1) % 60; if (ftCount < 60) ftCount++;
        let sum = 0; for (let i = 0; i < ftCount; i++) sum += frameTimes[i];
        const avg = ftCount > 0 ? sum / ftCount : 16.6;
        let varSum = 0; for (let i = 0; i < ftCount; i++) { const d = frameTimes[i] - avg; varSum += d * d; }
        fpsRef.current = avg > 0 ? 1000 / avg : 60; jitterRef.current = ftCount > 0 ? Math.sqrt(varSum / ftCount) : 0;

        try {
          if (finished) {
            if (maniaRenderer && lastManiaFrame) { lastManiaFrame.dtSeconds = dt; try { maniaRenderer.update(lastManiaFrame); } catch (err) { logOnce('[keyfall] mania render error:', err); } }
            else if (stdRenderer && lastStdFrame) { lastStdFrame.dtSeconds = dt; try { stdRenderer.update(lastStdFrame); } catch (err) { logOnce('[keyfall] std render error:', err); } }
          } else if (pausedRef.current || countdownRef.current !== null) {
            if (clock.isRunning()) { clock.pause(); opts.audioEngine.pause(); }
            if (videoRef.current && !videoRef.current.paused) videoRef.current.pause(); videoWasPaused = true;
          } else {
            if (!clock.isRunning()) resumeClockAndAudio();
            const songMs = clock.nowMs();
            if (videoWasPaused || now - lastVideoSyncMs >= 100) { lastVideoSyncMs = now; videoWasPaused = false; syncVideoToClock(videoRef.current, songMs, rate, session.song.videoOffsetMs ?? 0, Boolean(session.song.videoSynced), false); }
            if (now - lastSpecMs >= 16.0 && typeof opts.audioEngine.getAudioSpectrum === 'function') { lastSpecMs = now; cachedSpec = opts.audioEngine.getAudioSpectrum(); }
            const spec = cachedSpec, bassEnergy = spec?.bass ?? 0, midEnergy = spec?.mid ?? 0, highEnergy = spec?.high ?? 0;
            if (maniaEngine && maniaRenderer) {
              maniaEngine.update(songMs);
              const snap = maniaEngine.getFastSnapshot(), startIdx = maniaEngine.getRenderStartIndex(), notesArr = maniaEngine.notes, maxVisMs = songMs + 2500;
              heldLanesScratch.length = 0;
              for (let i = startIdx; i < notesArr.length; i++) {
                const ns = notesArr[i]; if (ns.note.timeMs > maxVisMs && ns.state !== 'holding') break;
                if (ns.state === 'holding') heldLanesScratch.push(ns.note.lane);
              }
              callbacks.stepFrame(dt, heldLanesScratch, null, false, songMs);
              const frame: ExtManiaFrame = {
                notes: maniaNotes, noteStates: notesArr, snapshot: snap, scrollPosFn, dtSeconds: dt,
                bassEnergy, midEnergy, highEnergy, fftBins: spec?.bins, startIdx, timingPoints: session.beatmap.timingPoints,
                bpm: session.beatmap.bpm, hidden: session.mods.hidden, goldNoteIds, feverIntensity: callbacks.getFeverIntensity(), duelState: callbacks.getLiveHud().duel,
              };
              try { maniaRenderer.update(frame); } catch (err) { logOnce('[keyfall] mania render error:', err); }
              hudCache.tickWorkMs = performance.now() - tickStart; pushHud(snap, now, avg);
              if (maniaEngine.isFinished(songMs)) {
                finished = true; lastManiaFrame = frame; liveHudRef.current = callbacks.getLiveHud();
                const res = maniaEngine.buildResult(), acc = classifyAccomplishment(res);
                opts.audioEngine.fadeOutAndStop(res.passed ? 750 : 280); hsExt().playOutroStinger?.(acc.tier); optsRef.current.onFinish(res);
              }
            } else if (stdEngine && stdRenderer) {
              stdEngine.update(songMs); const snap = stdEngine.getSnapshot(); completedIds.clear();
              for (const os of stdEngine.objects) if (os.state === 'hit' || os.state === 'missed') completedIds.add(os.obj.id);
              const extStd = stdEngine as ExtStdEngine, spin = extStd.getActiveSpinnerState?.() ?? null, tracking = extStd.isTrackingSlider?.() ?? false;
              callbacks.stepFrame(dt, heldLanesScratch, stdEngine.cursor, tracking, songMs);
              const stdFrame: ExtStdFrame = {
                objects: stdObjects, completedIds, snapshot: snap, cursor: stdEngine.cursor, dtSeconds: dt,
                bassEnergy, midEnergy, highEnergy, fftBins: spec?.bins, spinnerRpm: spin?.rpm ?? 0, spinnerProgress: spin?.progress ?? 0,
                activeSliderTracking: tracking, cursorPressed: stdEngine.pointerDown, timingPoints: session.beatmap.timingPoints,
                bpm: session.beatmap.bpm, hidden: session.mods.hidden, goldNoteIds, feverIntensity: callbacks.getFeverIntensity(),
              };
              try { stdRenderer.update(stdFrame); } catch (err) { logOnce('[keyfall] std render error:', err); }
              hudCache.tickWorkMs = performance.now() - tickStart; pushHud(snap, now, avg);
              if (stdEngine.isFinished(songMs)) {
                finished = true; lastStdFrame = stdFrame; liveHudRef.current = callbacks.getLiveHud();
                const res = stdEngine.buildResult(), acc = classifyAccomplishment(res);
                opts.audioEngine.fadeOutAndStop(res.passed ? 750 : 280); hsExt().playOutroStinger?.(acc.tier); optsRef.current.onFinish(res);
              }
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
      isBlocked: () => pausedRef.current || countdownRef.current !== null || Boolean(optsRef.current.outroActive),
      onEscape: () => { if (pausedRef.current) requestResume(); else pauseNow(); },
      onRetry: () => optsRef.current.onRetry(), onAdjustOffset: (d) => optsRef.current.onAdjustOffset(d),
      onAdjustScrollSpeed: (d) => optsRef.current.onAdjustScrollSpeed(d),
    });
    void boot();
    return () => {
      cancelled = true; clearCountdown(); cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize); detachInput(); opts.audioEngine.stop();
      maniaRenderer?.destroy(); stdRenderer?.destroy(); app?.destroy(true);
      maniaRendererRef.current = null; stdRendererRef.current = null; maniaRef.current = null; stdRef.current = null; clockRef.current = null;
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
  const getUpcomingNotes = useCallback((windowMs = 2000) => (
    maniaRef.current && clockRef.current ? maniaRef.current.getUpcomingNotes(clockRef.current.nowMs(), windowMs) : []
  ), []);

  return {
    hostRef, hudDomRefs, snapshot, liveHud, liveHudRef, resumeCountdown, requestResume, resumeImmediate, pauseNow,
    fpsRef, jitterRef, clockRef, triggerKey, triggerPointer, getUpcomingNotes,
    getLiveSnapshot: () => maniaRef.current?.getSnapshot() ?? stdRef.current?.getSnapshot() ?? snapshot,
  };
}
