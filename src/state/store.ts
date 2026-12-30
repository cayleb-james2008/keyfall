import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_MODS, type ModFlags } from '../types/beatmap';
import type { GameResult, GradeType, ReplayData } from '../types/replay';
import type { HitsoundPackId, SkinConfig, VisualMode } from '../types/skin';

export interface LocalScoreEntry {
  songId: string;
  difficultyId: string;
  score: number;
  accuracy: number;
  grade: GradeType;
  maxCombo: number;
  unstableRate: number;
  completedAt: number;
  replay?: ReplayData;
}

export interface KeyfallState {
  keybinds: [string, string, string, string];
  stdKeybinds: [string, string];
  scrollSpeed: number; // 10..40, default 24
  upscroll: boolean;
  audioOffsetMs: number; // -250..250
  laneCoverPct: number; // 0..60
  bgDimPct: number; // 0..95, default 60
  visualMode: VisualMode;
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  hitsoundVolume: number; // 0..1
  muted: boolean;
  hitsoundPack: HitsoundPackId;
  activeSkinId: string;
  customSkins: SkinConfig[];
  circuitEnabled: boolean;
  useMapSkins: boolean;
  mods: ModFlags;
  reduceMotion: boolean;
  bestScores: Record<string, LocalScoreEntry>;
  lastResult: GameResult | null;

  setKeybind: (lane: 0 | 1 | 2 | 3, code: string) => void;
  resetKeybinds: () => void;
  setStdKeybind: (slot: 0 | 1, code: string) => void;
  resetStdKeybinds: () => void;
  setScrollSpeed: (speed: number) => void;
  setUpscroll: (upscroll: boolean) => void;
  setAudioOffsetMs: (offsetMs: number) => void;
  setLaneCoverPct: (pct: number) => void;
  setBgDimPct: (pct: number) => void;
  setVisualMode: (mode: VisualMode) => void;
  setVolumes: (partial: Partial<{ masterVolume: number; musicVolume: number; hitsoundVolume: number; muted: boolean }>) => void;
  setHitsoundPack: (pack: HitsoundPackId) => void;
  setActiveSkinId: (id: string) => void;
  setCircuitEnabled: (enabled: boolean) => void;
  setUseMapSkins: (enabled: boolean) => void;
  upsertCustomSkin: (skin: SkinConfig) => void;
  removeCustomSkin: (id: string) => void;
  setMods: (partial: Partial<ModFlags>) => void;
  resetMods: () => void;
  setReduceMotion: (reduce: boolean) => void;
  recordResult: (result: GameResult) => void;
  setLastResult: (result: GameResult | null) => void;
}

export const DFJK_DEFAULTS: [string, string, string, string] = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
export const STD_KEYBIND_DEFAULTS: [string, string] = ['KeyW', 'KeyE'];

function scoreKey(songId: string, difficultyId: string): string {
  return `${songId}::${difficultyId}`;
}

export const useKeyfallStore = create<KeyfallState>()(
  persist(
    (set) => ({
      keybinds: [...DFJK_DEFAULTS] as [string, string, string, string],
      stdKeybinds: [...STD_KEYBIND_DEFAULTS] as [string, string],
      scrollSpeed: 24,
      upscroll: false,
      audioOffsetMs: 0,
      laneCoverPct: 0,
      bgDimPct: 60,
      visualMode: 'video',
      masterVolume: 0.85,
      musicVolume: 0.8,
      hitsoundVolume: 0.7,
      muted: false,
      hitsoundPack: 'soft-thock',
      activeSkinId: 'obsidian-diamond',
      customSkins: [],
      circuitEnabled: true,
      useMapSkins: true,
      mods: { ...DEFAULT_MODS },
      reduceMotion: false,
      bestScores: {},
      lastResult: null,

      setKeybind: (lane, code) =>
        set((s) => {
          const next = [...s.keybinds] as [string, string, string, string];
          const existingIdx = next.findIndex((k) => k === code);
          if (existingIdx !== -1 && existingIdx !== lane) {
            next[existingIdx] = next[lane];
          }
          next[lane] = code;
          return { keybinds: next };
        }),

      resetKeybinds: () => set({ keybinds: [...DFJK_DEFAULTS] as [string, string, string, string] }),

      setStdKeybind: (slot, code) =>
        set((s) => {
          const next = [...s.stdKeybinds] as [string, string];
          const other: 0 | 1 = slot === 0 ? 1 : 0;
          if (next[other] === code) next[other] = next[slot];
          next[slot] = code;
          return { stdKeybinds: next };
        }),

      resetStdKeybinds: () => set({ stdKeybinds: [...STD_KEYBIND_DEFAULTS] as [string, string] }),

      setScrollSpeed: (speed) => set({ scrollSpeed: Math.max(10, Math.min(40, Math.round(speed))) }),
      setUpscroll: (upscroll) => set({ upscroll }),
      setAudioOffsetMs: (offsetMs) => set({ audioOffsetMs: Math.max(-250, Math.min(250, Math.round(offsetMs))) }),
      setLaneCoverPct: (pct) => set({ laneCoverPct: Math.max(0, Math.min(60, Math.round(pct))) }),
      setBgDimPct: (pct) => set({ bgDimPct: Math.max(0, Math.min(95, Math.round(pct))) }),
      setVisualMode: (visualMode) => set({ visualMode }),

      setVolumes: (partial) => set((s) => ({ ...s, ...partial })),
      setHitsoundPack: (pack) => set({ hitsoundPack: pack }),
      setActiveSkinId: (id) => set({ activeSkinId: id }),
      setCircuitEnabled: (circuitEnabled) => set({ circuitEnabled }),
      setUseMapSkins: (useMapSkins) => set({ useMapSkins }),

      upsertCustomSkin: (skin) =>
        set((s) => {
          const idx = s.customSkins.findIndex((k) => k.id === skin.id);
          const next = idx >= 0 ? s.customSkins.map((k, i) => (i === idx ? skin : k)) : [skin, ...s.customSkins];
          return { customSkins: next, activeSkinId: skin.id };
        }),

      removeCustomSkin: (id) =>
        set((s) => ({
          customSkins: s.customSkins.filter((k) => k.id !== id),
          activeSkinId: s.activeSkinId === id ? 'obsidian-diamond' : s.activeSkinId,
        })),

      setMods: (partial) =>
        set((s) => {
          const next: ModFlags = { ...s.mods, ...partial };
          if (partial.doubleTime) {
            next.halfTime = false;
            next.nightcore = false;
            next.rate = 1.5;
          } else if (partial.nightcore) {
            next.halfTime = false;
            next.doubleTime = false;
            next.rate = 1.5;
          } else if (partial.halfTime) {
            next.doubleTime = false;
            next.nightcore = false;
            next.rate = 0.75;
          } else if (partial.rate !== undefined) {
            next.doubleTime = false;
            next.nightcore = false;
            next.halfTime = false;
          }
          if (partial.hardRock) next.easy = false;
          if (partial.easy) next.hardRock = false;
          return { mods: next };
        }),

      resetMods: () => set({ mods: { ...DEFAULT_MODS } }),
      setReduceMotion: (reduce) => set({ reduceMotion: reduce }),

      recordResult: (result) =>
        set((s) => {
          if (result.mods.auto) return { lastResult: result };
          const key = scoreKey(result.songId, result.difficultyId);
          const prev = s.bestScores[key];
          if (!prev || result.score > prev.score) {
            return {
              lastResult: result,
              bestScores: {
                ...s.bestScores,
                [key]: {
                  songId: result.songId,
                  difficultyId: result.difficultyId,
                  score: result.score,
                  accuracy: result.accuracy,
                  grade: result.grade,
                  maxCombo: result.maxCombo,
                  unstableRate: result.unstableRate,
                  completedAt: result.completedAt,
                  replay: result.replay,
                },
              },
            };
          }
          return { lastResult: result };
        }),

      setLastResult: (result) => set({ lastResult: result }),
    }),
    {
      name: 'keyfall-store-v1',
      partialize: (s) => ({
        keybinds: s.keybinds,
        stdKeybinds: s.stdKeybinds,
        scrollSpeed: s.scrollSpeed,
        upscroll: s.upscroll,
        audioOffsetMs: s.audioOffsetMs,
        laneCoverPct: s.laneCoverPct,
        bgDimPct: s.bgDimPct,
        visualMode: s.visualMode,
        masterVolume: s.masterVolume,
        musicVolume: s.musicVolume,
        hitsoundVolume: s.hitsoundVolume,
        muted: s.muted,
        hitsoundPack: s.hitsoundPack,
        activeSkinId: s.activeSkinId,
        customSkins: s.customSkins,
        circuitEnabled: s.circuitEnabled,
        useMapSkins: s.useMapSkins,
        reduceMotion: s.reduceMotion,
        bestScores: s.bestScores,
      }),
    }
  )
);
