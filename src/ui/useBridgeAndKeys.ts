import { useEffect } from 'react';
import type { ModFlags, SongSummary } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { TimingClock } from '../core/timingClock';
import type { StageLookId } from '../state/store';
import { installGameBridge } from '../testBridge';
import type { GameplaySession } from './gameplayTypes';

interface UseBridgeAndKeysOpts {
  phase: 'menu' | 'playing' | 'paused' | 'results';
  session: GameplaySession | null;
  activeSkinId: string;
  aiOpen: boolean;
  skinOpen: boolean;
  settingsOpen: boolean;
  selectedSong: SongSummary | null;
  selectedDiffId: string | null;
  fpsRef: React.RefObject<number>;
  jitterRef: React.RefObject<number>;
  clockRef: React.RefObject<TimingClock | null>;
  getLiveSnapshot: () => GameSnapshot;
  triggerKey: (key: string, down: boolean) => void;
  triggerPointer: (type: 'move' | 'down' | 'up', x: number, y: number) => void;
  getUpcomingNotes: (windowMs?: number) => Array<{ lane: number; timeMs: number; endTimeMs: number | null }>;
  setAuto: (enabled: boolean) => void;
  startSong: (songId: string, diffId?: string, auto?: boolean) => Promise<boolean>;
  pause: () => void;
  resume: () => void;
  retry: () => void;
}

export function useBridgeAndKeys(opts: UseBridgeAndKeysOpts) {
  useEffect(() => {
    return installGameBridge({
      getState: () => {
        const snap = opts.getLiveSnapshot();
        return {
          ...snap,
          phase: opts.phase,
          songId: opts.session?.song.id ?? null,
          difficultyId: opts.session?.diffId ?? null,
          activeSkinId: opts.activeSkinId,
          isAuto: Boolean(opts.session?.mods.auto),
          isReplay: false,
          fps: opts.fpsRef.current,
          frameJitterMs: opts.jitterRef.current,
        };
      },
      getMetrics: () => ({
        fps: opts.fpsRef.current,
        frameJitterMs: opts.jitterRef.current,
        clockMs: opts.clockRef.current?.nowMs() ?? 0,
        audioDriftMs: 0,
        activeObjects:
          opts.session?.beatmap.maniaNotes.length ||
          opts.session?.beatmap.stdObjects.length ||
          0,
      }),
      triggerKey: opts.triggerKey,
      triggerPointer: opts.triggerPointer,
      setAuto: opts.setAuto,
      startSong: opts.startSong,
      pause: opts.pause,
      resume: opts.resume,
      retry: opts.retry,
      getUpcomingNotes: opts.getUpcomingNotes,
    });
  }, [opts]);

  useEffect(() => {
    if (opts.phase !== 'menu' || opts.aiOpen || opts.skinOpen || opts.settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && opts.selectedSong && opts.selectedDiffId) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        void opts.startSong(opts.selectedSong.id, opts.selectedDiffId, false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts.phase, opts.aiOpen, opts.skinOpen, opts.settingsOpen, opts.selectedSong, opts.selectedDiffId, opts.startSong]);
}

export function applySettingsPatch(
  store: {
    masterVolume: number;
    musicVolume: number;
    hitsoundVolume: number;
    setKeybind: (lane: 0 | 1 | 2 | 3, code: string) => void;
    setScrollSpeed: (v: number) => void;
    setUpscroll: (v: boolean) => void;
    setLaneCoverPct: (v: number) => void;
    setBgDimPct: (v: number) => void;
    setAudioOffsetMs: (v: number) => void;
    setReduceMotion: (v: boolean) => void;
    setStageLook?: (look: StageLookId) => void;
    setVolumes: (p: { masterVolume: number; musicVolume: number; hitsoundVolume: number }) => void;
  },
  patch: Partial<{
    keybinds: [string, string, string, string];
    scrollSpeed: number;
    downscroll: boolean;
    laneCoverPct: number;
    bgDimPct: number;
    audioOffsetMs: number;
    masterVolume: number;
    musicVolume: number;
    hitsoundVolume: number;
    reduceMotion: boolean;
    stageLook: StageLookId;
  }>
) {
  if (patch.keybinds) {
    patch.keybinds.forEach((k, i) => store.setKeybind(i as 0 | 1 | 2 | 3, k));
  }
  if (patch.scrollSpeed !== undefined) store.setScrollSpeed(patch.scrollSpeed);
  if (patch.downscroll !== undefined) store.setUpscroll(!patch.downscroll);
  if (patch.laneCoverPct !== undefined) store.setLaneCoverPct(patch.laneCoverPct);
  if (patch.bgDimPct !== undefined) store.setBgDimPct(patch.bgDimPct);
  if (patch.audioOffsetMs !== undefined) store.setAudioOffsetMs(patch.audioOffsetMs);
  if (patch.reduceMotion !== undefined) store.setReduceMotion(patch.reduceMotion);
  if (patch.stageLook !== undefined) store.setStageLook?.(patch.stageLook);
  if (patch.masterVolume !== undefined || patch.musicVolume !== undefined || patch.hitsoundVolume !== undefined) {
    store.setVolumes({
      masterVolume: patch.masterVolume ?? store.masterVolume,
      musicVolume: patch.musicVolume ?? store.musicVolume,
      hitsoundVolume: patch.hitsoundVolume ?? store.hitsoundVolume,
    });
  }
}

export type ModToggle = (key: keyof ModFlags) => void;
