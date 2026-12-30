import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DifficultyStats, GameMode, ModFlags, SongSummary } from './types/beatmap';
import type { GameResult, GradeType } from './types/replay';
import type { HitsoundPackId, NoteShape, SkinConfig } from './types/skin';
import type { StageLookId } from './scenes/sceneTypes';
import { audioEngine } from './audio/audioEngine';
import { computeDifficultyStats } from './core/difficultyStats';
import { parseOsu } from './core/osuParser';
import { SKIN_PRESETS } from './skins/presets';
import { buildCustomSkinFromReference } from './skins/paletteExtractor';
import { useKeyfallStore } from './state/store';
import { checkHealth, fetchBeatmapText, loadLibrary, type BackendHealth } from './api/client';
import { SongSelect } from './ui/SongSelect';
import { GameplayView } from './ui/GameplayView';
import { ResultsView } from './ui/ResultsView';
import { AiMapModal } from './ui/AiMapModal';
import { SkinForgeModal } from './ui/SkinForgeModal';
import { SettingsModal } from './ui/SettingsModal';
import { useGameplayController, type GameplaySession } from './ui/useGameplayController';
import { applySettingsPatch, useBridgeAndKeys } from './ui/useBridgeAndKeys';
import { buildSceneSongData, computeLaneWeights } from './ui/format';

type Phase = 'menu' | 'playing' | 'paused' | 'results';
const LOOK_HOTKEYS: Record<string, StageLookId> = { '1': 'topography', '2': 'orbit', '3': 'synapse' };

export function App() {
  const store = useKeyfallStore();

  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [health, setHealth] = useState<BackendHealth>({ online: false });
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [selectedDiffId, setSelectedDiffId] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<'all' | GameMode>('all');
  const [search, setSearch] = useState('');
  const [previewMuted, setPreviewMuted] = useState(false);
  const [stats, setStats] = useState<DifficultyStats | null>(null);
  const [laneWeights, setLaneWeights] = useState<[number, number, number, number] | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>('menu');
  const [session, setSession] = useState<GameplaySession | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [offsetToast, setOffsetToast] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [skinOpen, setSkinOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const allSkins = useMemo(() => [...SKIN_PRESETS, ...store.customSkins], [store.customSkins]);
  const activeSkin: SkinConfig = allSkins.find((s) => s.id === store.activeSkinId) ?? SKIN_PRESETS[0];

  const refreshLibrary = useCallback(async (focusSongId?: string) => {
    const [h, lib] = await Promise.all([checkHealth(), loadLibrary()]);
    setHealth(h);
    setSongs(lib.songs);
    if (focusSongId) {
      const target = lib.songs.find((s) => s.id === focusSongId);
      if (target) {
        setSelectedSongId(target.id);
        setSelectedDiffId(target.difficulties[0]?.id ?? null);
        return;
      }
    }
    setSelectedSongId((prev) => {
      if (prev && lib.songs.some((s) => s.id === prev)) return prev;
      const first = lib.songs[0];
      if (first) setSelectedDiffId(first.difficulties[0]?.id ?? null);
      return first?.id ?? null;
    });
  }, []);

  useEffect(() => { void refreshLibrary(); }, [refreshLibrary]);

  const selectedSong = songs.find((s) => s.id === selectedSongId) ?? songs[0] ?? null;
  const selectedDiff = selectedSong?.difficulties.find((d) => d.id === selectedDiffId) ?? selectedSong?.difficulties[0] ?? null;

  useEffect(() => {
    if (!selectedSong || !selectedDiff || phase !== 'menu') return;
    let active = true;
    void fetchBeatmapText(selectedDiff.osuUrl)
      .then((text) => {
        if (!active) return;
        const parsed = parseOsu(text);
        setStats(computeDifficultyStats(parsed));
        setLaneWeights(computeLaneWeights(parsed.maniaNotes));
      })
      .catch(() => {
        if (!active) return;
        setStats(null);
        setLaneWeights(undefined);
      });
    return () => { active = false; };
  }, [selectedSong, selectedDiff, phase]);

  useEffect(() => {
    if (!selectedSong || phase !== 'menu' || previewMuted) {
      if (phase === 'menu') audioEngine.stop();
      return;
    }
    audioEngine.setVolumes(store.masterVolume, store.musicVolume * 0.65, false);
    void audioEngine.playPreview(selectedSong.audioUrl, selectedSong.previewTimeMs || 15000);
  }, [selectedSong?.id, selectedSong?.audioUrl, selectedSong?.previewTimeMs, phase, previewMuted, store.masterVolume, store.musicVolume]);

  useEffect(() => {
    if (phase !== 'menu' || aiOpen || skinOpen || settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const look = LOOK_HOTKEYS[e.key];
      if (!look || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.classList.contains('look-btn')) activeEl.blur();
      store.setStageLook(look);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, aiOpen, skinOpen, settingsOpen, store.setStageLook]);

  const startSong = useCallback(async (songId: string, diffId?: string, auto = false): Promise<boolean> => {
    const song = songs.find((s) => s.id === songId);
    const diff = song?.difficulties.find((d) => d.id === diffId) ?? song?.difficulties[0];
    if (!song || !diff) return false;
    try {
      const beatmap = parseOsu(await fetchBeatmapText(diff.osuUrl));
      const mods: ModFlags = auto ? { ...store.mods, auto: true } : { ...store.mods };
      setSession({ song, diffId: diff.id, diffName: diff.name, beatmap, mods });
      setResult(null);
      setPhase('playing');
      return true;
    } catch {
      return false;
    }
  }, [songs, store.mods]);

  const handleAdjustOffset = useCallback((deltaMs: number) => {
    const next = Math.max(-250, Math.min(250, store.audioOffsetMs + deltaMs));
    store.setAudioOffsetMs(next);
    setOffsetToast(`Offset: ${next >= 0 ? `+${next}` : next} ms`);
    window.setTimeout(() => setOffsetToast(null), 1200);
  }, [store]);

  const controller = useGameplayController({
    session: phase === 'playing' || phase === 'paused' ? session : null,
    skin: activeSkin,
    keybinds: store.keybinds,
    scrollSpeed: store.scrollSpeed,
    upscroll: store.upscroll,
    laneCoverPct: store.laneCoverPct,
    bgDimPct: store.bgDimPct,
    audioOffsetMs: store.audioOffsetMs,
    masterVolume: store.masterVolume,
    musicVolume: store.musicVolume,
    hitsoundVolume: store.hitsoundVolume,
    reduceMotion: store.reduceMotion,
    paused: phase === 'paused',
    audioEngine,
    onFinish: (res) => { store.recordResult(res); setResult(res); setPhase('results'); },
    onTogglePause: () => setPhase((p) => (p === 'playing' ? 'paused' : p === 'paused' ? 'playing' : p)),
    onRetry: () => { if (session) void startSong(session.song.id, session.diffId, session.mods.auto); },
    onAdjustOffset: handleAdjustOffset,
  });

  useBridgeAndKeys({
    phase,
    session,
    activeSkinId: activeSkin.id,
    aiOpen,
    skinOpen,
    settingsOpen,
    selectedSong,
    selectedDiffId: selectedDiff?.id ?? null,
    fpsRef: controller.fpsRef,
    jitterRef: controller.jitterRef,
    clockRef: controller.clockRef,
    getLiveSnapshot: controller.getLiveSnapshot,
    triggerKey: controller.triggerKey,
    triggerPointer: controller.triggerPointer,
    getUpcomingNotes: controller.getUpcomingNotes,
    setAuto: (enabled) => store.setMods({ auto: enabled }),
    startSong,
    pause: () => setPhase((p) => (p === 'playing' ? 'paused' : p)),
    resume: () => setPhase((p) => (p === 'paused' ? 'playing' : p)),
    retry: () => { if (session) void startSong(session.song.id, session.diffId, session.mods.auto); },
  });

  const bestGrades = useMemo(() => {
    const map: Record<string, GradeType> = {};
    const order: GradeType[] = ['SS', 'S', 'A', 'B', 'C', 'D'];
    Object.values(store.bestScores).forEach((entry) => {
      const prev = map[entry.songId];
      if (!prev || order.indexOf(entry.grade) < order.indexOf(prev)) map[entry.songId] = entry.grade;
    });
    return map;
  }, [store.bestScores]);

  const sceneSong = useMemo(
    () => buildSceneSongData(selectedSong, selectedDiff, stats, laneWeights),
    [selectedSong, selectedDiff, stats, laneWeights]
  );

  const extractSkin = useCallback(
    (file: File, name: string, shape: NoteShape, hitsoundPack: HitsoundPackId) =>
      buildCustomSkinFromReference({ inputs: [file], name, shape, hitsoundPack }),
    []
  );

  return (
    <div className="app-shell">
      {phase === 'menu' && (
        <SongSelect
          songs={songs}
          selectedSongId={selectedSong?.id ?? null}
          selectedDiffId={selectedDiff?.id ?? null}
          modeFilter={modeFilter}
          search={search}
          mods={store.mods}
          activeSkinName={activeSkin.name}
          health={health}
          previewMuted={previewMuted}
          stats={stats}
          bestGrades={bestGrades}
          stageLook={store.stageLook}
          sceneSong={sceneSong}
          reduceMotion={store.reduceMotion}
          onStageLook={store.setStageLook}
          onSelectSong={(id) => {
            setSelectedSongId(id);
            setSelectedDiffId(songs.find((x) => x.id === id)?.difficulties[0]?.id ?? null);
          }}
          onSelectDiff={setSelectedDiffId}
          onModeFilter={setModeFilter}
          onSearch={setSearch}
          onToggleMod={(key) => store.setMods({ [key]: !store.mods[key] } as Partial<ModFlags>)}
          onRateChange={(rate) => store.setMods({ rate })}
          onTogglePreviewMute={() => setPreviewMuted((m) => !m)}
          onPlay={(auto) => { if (selectedSong && selectedDiff) void startSong(selectedSong.id, selectedDiff.id, auto); }}
          onOpenAiModal={() => setAiOpen(true)}
          onOpenSkinModal={() => setSkinOpen(true)}
          onOpenSettingsModal={() => setSettingsOpen(true)}
        />
      )}

      {(phase === 'playing' || phase === 'paused') && session && (
        <GameplayView
          snapshot={controller.snapshot}
          songTitle={session.song.title}
          difficultyName={session.diffName}
          offsetToast={offsetToast}
          paused={phase === 'paused'}
          canvasHostRef={controller.hostRef}
          onPause={() => setPhase('paused')}
          onResume={() => setPhase('playing')}
          onRetry={() => void startSong(session.song.id, session.diffId, session.mods.auto)}
          onOpenCalibration={() => setSettingsOpen(true)}
          onExit={() => setPhase('menu')}
        />
      )}

      {phase === 'results' && result && (
        <ResultsView
          result={result}
          onRetry={() => { if (session) void startSong(session.song.id, session.diffId, false); }}
          onWatchReplay={() => { if (session) void startSong(session.song.id, session.diffId, true); }}
          onBack={() => setPhase('menu')}
        />
      )}

      <AiMapModal open={aiOpen} onClose={() => setAiOpen(false)} onSongAdded={(id) => void refreshLibrary(id)} />
      <SkinForgeModal
        open={skinOpen}
        skins={allSkins}
        activeSkinId={activeSkin.id}
        reduceMotion={store.reduceMotion}
        extractFromImage={extractSkin}
        onSelectSkin={store.setActiveSkinId}
        onAddSkin={store.upsertCustomSkin}
        onClose={() => setSkinOpen(false)}
      />
      <SettingsModal
        open={settingsOpen}
        values={{
          keybinds: store.keybinds, scrollSpeed: store.scrollSpeed, downscroll: !store.upscroll,
          laneCoverPct: store.laneCoverPct, bgDimPct: store.bgDimPct, audioOffsetMs: store.audioOffsetMs,
          masterVolume: store.masterVolume, musicVolume: store.musicVolume, hitsoundVolume: store.hitsoundVolume,
          reduceMotion: store.reduceMotion, stageLook: store.stageLook,
        }}
        onChange={(patch) => applySettingsPatch(store, patch)}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
