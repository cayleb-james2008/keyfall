import { useCallback, useEffect, useRef, useState } from 'react';
import type { ModFlags, SongSummary } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { VisualMode } from '../types/skin';
import type { TimingClock } from '../core/timingClock';
import { installGameBridge } from '../testBridge';
import type { GameplaySession } from './gameplayTypes';

interface UseBridgeAndKeysOpts {
  phase: 'menu' | 'playing' | 'paused' | 'outro' | 'results';
  session: GameplaySession | null;
  activeSkinId: string;
  aiOpen: boolean; skinOpen: boolean; settingsOpen: boolean;
  selectedSong: SongSummary | null; selectedDiffId: string | null;
  fpsRef: React.RefObject<number>; jitterRef: React.RefObject<number>; clockRef: React.RefObject<TimingClock | null>;
  getLiveSnapshot: () => GameSnapshot;
  triggerKey: (key: string, down: boolean) => void;
  triggerPointer: (type: 'move' | 'down' | 'up', x: number, y: number) => void;
  getUpcomingNotes: (windowMs?: number) => Array<{ lane: number; timeMs: number; endTimeMs: number | null }>;
  setAuto: (enabled: boolean) => void;
  startSong: (songId: string, diffId?: string, auto?: boolean) => Promise<boolean>;
  pause: () => void; resume: () => void; retry: () => void;
  previewOutro?: (tier?: string) => void;
}

export function useBridgeAndKeys(opts: UseBridgeAndKeysOpts) {
  useEffect(() => installGameBridge({
    getState: () => ({
      ...opts.getLiveSnapshot(),
      phase: opts.phase, songId: opts.session?.song.id ?? null, difficultyId: opts.session?.diffId ?? null,
      activeSkinId: opts.activeSkinId, isAuto: Boolean(opts.session?.mods.auto), isReplay: false,
      fps: opts.fpsRef.current, frameJitterMs: opts.jitterRef.current,
    }),
    getMetrics: () => ({
      fps: opts.fpsRef.current, frameJitterMs: opts.jitterRef.current,
      clockMs: opts.clockRef.current?.nowMs() ?? 0, audioDriftMs: 0,
      activeObjects: opts.session?.beatmap.maniaNotes.length || opts.session?.beatmap.stdObjects.length || 0,
    }),
    triggerKey: opts.triggerKey, triggerPointer: opts.triggerPointer, setAuto: opts.setAuto,
    startSong: opts.startSong, pause: opts.pause, resume: opts.resume, retry: opts.retry,
    getUpcomingNotes: opts.getUpcomingNotes, previewOutro: opts.previewOutro,
  }), [opts]);

  useEffect(() => {
    if (opts.phase !== 'menu' || opts.aiOpen || opts.skinOpen || opts.settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !opts.selectedSong || !opts.selectedDiffId) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      void opts.startSong(opts.selectedSong.id, opts.selectedDiffId, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts.phase, opts.aiOpen, opts.skinOpen, opts.settingsOpen, opts.selectedSong, opts.selectedDiffId, opts.startSong]);
}

export function applySettingsPatch(
  store: {
    masterVolume: number; musicVolume: number; hitsoundVolume: number;
    setKeybind: (lane: 0 | 1 | 2 | 3, code: string) => void;
    setStdKeybind: (slot: 0 | 1, code: string) => void;
    setScrollSpeed: (v: number) => void; setUpscroll: (v: boolean) => void;
    setLaneCoverPct: (v: number) => void; setBgDimPct: (v: number) => void;
    setAudioOffsetMs: (v: number) => void; setReduceMotion: (v: boolean) => void;
    setCircuitEnabled?: (v: boolean) => void; setUseMapSkins?: (v: boolean) => void;
    setVisualMode?: (v: VisualMode) => void;
    setVolumes: (p: { masterVolume: number; musicVolume: number; hitsoundVolume: number }) => void;
  },
  patch: Partial<{
    keybinds: [string, string, string, string]; stdKeybinds: [string, string];
    scrollSpeed: number; downscroll: boolean; laneCoverPct: number; bgDimPct: number;
    audioOffsetMs: number; masterVolume: number; musicVolume: number; hitsoundVolume: number; reduceMotion: boolean;
    circuitEnabled: boolean; useMapSkins: boolean; visualMode: VisualMode;
  }>
) {
  if (patch.keybinds) patch.keybinds.forEach((k, i) => store.setKeybind(i as 0 | 1 | 2 | 3, k));
  if (patch.stdKeybinds) patch.stdKeybinds.forEach((k, i) => store.setStdKeybind(i as 0 | 1, k));
  if (patch.scrollSpeed !== undefined) store.setScrollSpeed(patch.scrollSpeed);
  if (patch.downscroll !== undefined) store.setUpscroll(!patch.downscroll);
  if (patch.laneCoverPct !== undefined) store.setLaneCoverPct(patch.laneCoverPct);
  if (patch.bgDimPct !== undefined) store.setBgDimPct(patch.bgDimPct);
  if (patch.audioOffsetMs !== undefined) store.setAudioOffsetMs(patch.audioOffsetMs);
  if (patch.reduceMotion !== undefined) store.setReduceMotion(patch.reduceMotion);
  if (patch.circuitEnabled !== undefined) store.setCircuitEnabled?.(patch.circuitEnabled);
  if (patch.useMapSkins !== undefined) store.setUseMapSkins?.(patch.useMapSkins);
  if (patch.visualMode !== undefined) store.setVisualMode?.(patch.visualMode);
  if (patch.masterVolume !== undefined || patch.musicVolume !== undefined || patch.hitsoundVolume !== undefined) {
    store.setVolumes({
      masterVolume: patch.masterVolume ?? store.masterVolume,
      musicVolume: patch.musicVolume ?? store.musicVolume,
      hitsoundVolume: patch.hitsoundVolume ?? store.hitsoundVolume,
    });
  }
}

export type ModToggle = (key: keyof ModFlags) => void;

export function useResumeCountdown(args: {
  paused: boolean;
  onSetPaused: (paused: boolean) => void;
  onTick: (final: boolean) => void;
  onPauseEngine: () => void;
  onResumeEngine: () => void;
}) {
  const [resumeCountdown, setResumeCountdown] = useState<number | null>(null);
  const countdownRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const pausedRef = useRef(args.paused);
  const argsRef = useRef(args);
  pausedRef.current = args.paused;
  argsRef.current = args;

  const clearCountdown = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    countdownRef.current = null;
    setResumeCountdown(null);
  }, []);

  const pauseNow = useCallback(() => {
    clearCountdown();
    pausedRef.current = true;
    argsRef.current.onSetPaused(true);
    argsRef.current.onPauseEngine();
  }, [clearCountdown]);

  const requestResume = useCallback(() => {
    if (countdownRef.current !== null) return;
    pausedRef.current = false;
    argsRef.current.onSetPaused(false);
    countdownRef.current = 3;
    setResumeCountdown(3);
    argsRef.current.onTick(false);
    timersRef.current = [
      window.setTimeout(() => { countdownRef.current = 2; setResumeCountdown(2); argsRef.current.onTick(false); }, 300),
      window.setTimeout(() => { countdownRef.current = 1; setResumeCountdown(1); argsRef.current.onTick(false); }, 600),
      window.setTimeout(() => {
        clearCountdown();
        argsRef.current.onTick(true);
        if (!pausedRef.current) argsRef.current.onResumeEngine();
      }, 900),
    ];
  }, [clearCountdown]);

  const resumeImmediate = useCallback(() => {
    clearCountdown();
    pausedRef.current = false;
    argsRef.current.onSetPaused(false);
    argsRef.current.onResumeEngine();
  }, [clearCountdown]);

  useEffect(() => { if (args.paused) clearCountdown(); }, [args.paused, clearCountdown]);
  return { resumeCountdown, countdownRef, pausedRef, clearCountdown, pauseNow, requestResume, resumeImmediate };
}
