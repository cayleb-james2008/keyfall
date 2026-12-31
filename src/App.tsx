import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DifficultyStats, GameMode, ModFlags, ParsedBeatmap, SongSummary } from './types/beatmap';
import type { GameResult } from './types/replay';
import type { HitsoundPackId, NoteShape, SkinConfig } from './types/skin';
import type { BuilderRating } from './builder/builderTypes';
import type { EraNumber } from './incremental/types';
import { useCircuitStore } from './incremental/circuitStore';
import { audioEngine } from './audio/audioEngine';
import { computeDifficultyStats } from './core/difficultyStats';
import { buildPreviewOutroResult, type AccomplishmentTier } from './core/accomplishment';
import { parseOsu } from './core/osuParser';
import { SKIN_PRESETS } from './skins/presets';
import { resolveEffectiveSkin } from './skins/mapSkinResolver';
import { buildCustomSkinFromReference } from './skins/paletteExtractor';
import { useKeyfallStore } from './state/store';
import { checkHealth, fetchBeatmapText, loadLibrary, type BackendHealth } from './api/client';
import { SongSelect } from './ui/SongSelect';
import { GameplayView } from './ui/GameplayView';
import { ResultsView, type CircuitRewardSummary } from './ui/ResultsView';
import { SongOutroOverlay } from './ui/SongOutroOverlay';
import { CircuitHubView } from './ui/CircuitHubView';
import { ChartBuilderView } from './ui/ChartBuilderView';
import { EditsHubView } from './ui/EditsHubView';
import { CutsceneOverlay } from './ui/CutsceneOverlay';
import { AiMapModal } from './ui/AiMapModal';
import { StitchEditsModal } from './ui/StitchEditsModal';
import { SkinForgeModal } from './ui/SkinForgeModal';
import { SettingsModal } from './ui/SettingsModal';
import { SovereignCodexModal } from './ui/SovereignCodexModal';
import { useGameplayController, type GameplaySession } from './ui/useGameplayController';
import { applySettingsPatch, useBridgeAndKeys } from './ui/useBridgeAndKeys';
import { computeBestGrades, useCircuitLoop, type CustomPlayMeta } from './ui/useCircuitLoop';
import { OfflineCatchupToast, type StudioView } from './ui/TopbarCircuitPill';
import { buildPreviewBeatmapData, keyCodeToLabel, scrollSpeedToMs } from './ui/format';
import './styles/circuit.css';
import './styles/gameNav.css';

type Phase = 'menu' | 'playing' | 'paused' | 'outro' | 'results';
const OUTRO_TIERS: AccomplishmentTier[] = ['all-perfect', 'full-combo-s', 'full-combo', 'clear-high', 'clear-pass', 'failed'];
interface CachedBeatmap { parsed: ParsedBeatmap; stats: DifficultyStats; }

export function App() {
  const store = useKeyfallStore();
  const circuit = useCircuitLoop(store.circuitEnabled);
  const circuitUpgrades = useCircuitStore((s) => s.upgrades);
  const circuitCores = useCircuitStore((s) => s.cores);
  const beatmapCacheRef = useRef<Map<string, CachedBeatmap>>(new Map());
  const customMetaRef = useRef<CustomPlayMeta | null>(null);
  const toastTimerRef = useRef<number>(0); const startingRef = useRef(false);

  const [songs, setSongs] = useState<SongSummary[]>([]); const [health, setHealth] = useState<BackendHealth>({ online: false });
  const [activeView, setActiveView] = useState<StudioView>('play'); const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [selectedDiffId, setSelectedDiffId] = useState<string | null>(null); const [modeFilter, setModeFilter] = useState<'all' | GameMode>('all');
  const [search, setSearch] = useState(''); const [previewMuted, setPreviewMuted] = useState(false); const [previewTimeMs, setPreviewTimeMs] = useState(15000);
  const [stats, setStats] = useState<DifficultyStats | null>(null); const [parsedPreview, setParsedPreview] = useState<ParsedBeatmap | null>(null);
  const [phase, setPhase] = useState<Phase>('menu'); const [session, setSession] = useState<GameplaySession | null>(null);
  const [result, setResult] = useState<GameResult | null>(null); const [rewardSummary, setRewardSummary] = useState<CircuitRewardSummary | null>(null);
  const [offsetToast, setOffsetToast] = useState<string | null>(null); const [aiOpen, setAiOpen] = useState(false);
  const [stitchOpen, setStitchOpen] = useState(false); const [skinOpen, setSkinOpen] = useState(false); const [settingsOpen, setSettingsOpen] = useState(false); const [codexOpen, setCodexOpen] = useState(false);
  const baseSongs = useMemo(() => songs.filter((s) => s.category !== 'edit-mix'), [songs]);
  const editSongs = useMemo(() => songs.filter((s) => s.category === 'edit-mix'), [songs]);

  const allSkins = useMemo(() => [...SKIN_PRESETS, ...store.customSkins], [store.customSkins]);
  const activeSkin: SkinConfig = allSkins.find((s) => s.id === store.activeSkinId) ?? SKIN_PRESETS[0];
  const gameplayModifiers = useMemo(() => useCircuitStore.getState().getGameplayModifiers(), [circuitUpgrades, circuitCores]);

  const showToast = useCallback((msg: string) => {
    window.clearTimeout(toastTimerRef.current); setOffsetToast(msg);
    toastTimerRef.current = window.setTimeout(() => setOffsetToast(null), 1200);
  }, []);
  const handleChangeView = useCallback((next: StudioView) => {
    if (next !== 'play' && next !== 'edits') audioEngine.stop();
    if (next === 'edits' && editSongs.length > 0 && !editSongs.some((s) => s.id === selectedSongId)) {
      setSelectedSongId(editSongs[0].id); setSelectedDiffId(editSongs[0].difficulties[0]?.id ?? null);
    } else if (next === 'play' && baseSongs.length > 0 && !baseSongs.some((s) => s.id === selectedSongId)) {
      setSelectedSongId(baseSongs[0].id); setSelectedDiffId(baseSongs[0].difficulties[0]?.id ?? null);
    }
    setActiveView(next);
  }, [baseSongs, editSongs, selectedSongId]);

  const refreshLibrary = useCallback(async (focusSongId?: string) => {
    const [h, lib] = await Promise.all([checkHealth(), loadLibrary()]); setHealth(h); setSongs(lib.songs);
    if (focusSongId) {
      const target = lib.songs.find((s) => s.id === focusSongId);
      if (target) { setSelectedSongId(target.id); setSelectedDiffId(target.difficulties[0]?.id ?? null); return; }
    }
    setSelectedSongId((prev) => {
      if (prev && lib.songs.some((s) => s.id === prev)) return prev;
      const first = lib.songs[0]; if (first) setSelectedDiffId(first.difficulties[0]?.id ?? null); return first?.id ?? null;
    });
  }, []);
  useEffect(() => { void refreshLibrary(); }, [refreshLibrary]);

  const handleSongUpgraded = useCallback((songId: string) => {
    for (const key of Array.from(beatmapCacheRef.current.keys())) if (key.includes(`/library/${songId}/`)) beatmapCacheRef.current.delete(key);
    void refreshLibrary(songId);
  }, [refreshLibrary]);

  const activePool = activeView === 'edits' ? editSongs : baseSongs;
  const selectedSong = activePool.find((s) => s.id === selectedSongId) ?? activePool[0] ?? null;
  const selectedDiff = selectedSong?.difficulties.find((d) => d.id === selectedDiffId) ??
    (modeFilter !== 'all' ? selectedSong?.difficulties.find((d) => d.mode === modeFilter) : undefined) ??
    selectedSong?.difficulties[0] ?? null;

  useEffect(() => {
    if (activeView !== 'play' && activeView !== 'edits') return;
    if (!selectedSong || !selectedDiff || phase !== 'menu') return;
    const cached = beatmapCacheRef.current.get(selectedDiff.osuUrl);
    if (cached) { if (activeView === 'play') { setParsedPreview(cached.parsed); setStats(cached.stats); } return; }
    let active = true;
    void fetchBeatmapText(selectedDiff.osuUrl)
      .then((text) => {
        if (!active) return;
        const parsed = parseOsu(text); const computedStats = computeDifficultyStats(parsed);
        beatmapCacheRef.current.set(selectedDiff.osuUrl, { parsed, stats: computedStats });
        if (activeView === 'play') { setParsedPreview(parsed); setStats(computedStats); }
      })
      .catch(() => { if (active && activeView === 'play') { setParsedPreview(null); setStats(null); } });
    return () => { active = false; };
  }, [selectedSong, selectedDiff, phase, activeView]);

  useEffect(() => {
    if (phase !== 'menu' || (activeView !== 'play' && activeView !== 'edits')) { audioEngine.stopPreview(80); return; }
    if (!selectedSong) return;
    const startMs = selectedSong.previewTimeMs || 15000; setPreviewTimeMs(startMs);
    if (previewMuted) { audioEngine.stop(); return; }
    audioEngine.setVolumes(store.masterVolume, store.musicVolume * 0.65, false);
    void audioEngine.playPreview(selectedSong.audioUrl, startMs);
  }, [selectedSong?.id, selectedSong?.audioUrl, selectedSong?.previewTimeMs, phase, activeView, previewMuted, store.masterVolume, store.musicVolume]);

  const handleSeekPreview = useCallback((timeMs: number) => { setPreviewTimeMs(timeMs); audioEngine.seekPreview(timeMs); }, []);
  const handleModeFilter = useCallback((nextMode: 'all' | GameMode) => {
    setModeFilter(nextMode);
    if (nextMode === 'all' || !selectedSong) return;
    const match = selectedSong.difficulties.find((d) => d.mode === nextMode); if (match) setSelectedDiffId(match.id);
  }, [selectedSong]);
  const startSong = useCallback(async (songId: string, diffId?: string, auto = false, keepRival = false): Promise<boolean> => {
    if (startingRef.current) return false;
    const song = songs.find((s) => s.id === songId);
    const diff = song?.difficulties.find((d) => d.id === diffId) ?? song?.difficulties[0];
    if (!song || !diff) return false;
    startingRef.current = true; audioEngine.stopPreview(60);
    try {
      const cached = beatmapCacheRef.current.get(diff.osuUrl); const beatmap = cached ? cached.parsed : parseOsu(await fetchBeatmapText(diff.osuUrl));
      if (!cached) beatmapCacheRef.current.set(diff.osuUrl, { parsed: beatmap, stats: computeDifficultyStats(beatmap) });
      if (!keepRival) circuit.clearRivalChallenge(); customMetaRef.current = null;
      setSession({ song, diffId: diff.id, diffName: diff.name, beatmap, mods: auto ? { ...store.mods, auto: true } : { ...store.mods } });
      setResult(null); setRewardSummary(null); setPhase('playing'); return true;
    } catch (err) { console.error('[keyfall] startSong failed:', err); showToast('Could not load beatmap — try again'); return false; }
    finally { startingRef.current = false; }
  }, [songs, store.mods, circuit.clearRivalChallenge, showToast]);

  const handleChallengeRival = useCallback((era: EraNumber, overrideSongId?: string | null) => {
    void circuit.startRivalChallenge(era, songs, selectedSong, selectedDiff, startSong, overrideSongId);
  }, [circuit.startRivalChallenge, songs, selectedSong, selectedDiff, startSong]);
  const handleSaveAndPlayCustom = useCallback((songId: string, diffId: string, version: string, osuText: string, rating: BuilderRating) => {
    const prep = circuit.prepareCustomSession(songs, songId, diffId, version, osuText, rating, store.mods);
    if (!prep) return; circuit.clearRivalChallenge(); customMetaRef.current = prep.customMeta;
    setSession(prep.session); setResult(null); setRewardSummary(null); setPhase('playing'); if (prep.session.song.source !== 'starter') void refreshLibrary(songId);
  }, [circuit.prepareCustomSession, circuit.clearRivalChallenge, songs, store.mods, refreshLibrary]);
  const retrySession = useCallback((auto = false) => {
    if (!session) return;
    if (customMetaRef.current?.diffId === session.diffId) { setSession({ ...session, mods: auto ? { ...store.mods, auto: true } : { ...store.mods } }); setResult(null); setRewardSummary(null); setPhase('playing'); return; }
    void startSong(session.song.id, session.diffId, auto, circuit.rivalBossEra !== null && !auto);
  }, [session, store.mods, startSong, circuit.rivalBossEra]);
  const handleAdjustOffset = useCallback((deltaMs: number) => { const next = Math.max(-250, Math.min(250, store.audioOffsetMs + deltaMs)); store.setAudioOffsetMs(next); showToast(`Offset: ${next >= 0 ? `+${next}` : next} ms`); }, [store, showToast]);
  const handleAdjustScrollSpeed = useCallback((delta: number) => { const next = Math.max(10, Math.min(40, store.scrollSpeed + delta)); store.setScrollSpeed(next); showToast(`Scroll Speed: ${next} (~${scrollSpeedToMs(next)} ms)`); }, [store, showToast]);

  const sessionDiff = session?.song.difficulties.find((d) => d.id === session.diffId) ?? null;
  const effectivePlaySkin = useMemo(() => resolveEffectiveSkin(activeSkin, session?.song ?? selectedSong, sessionDiff ?? selectedDiff, store.useMapSkins).skin, [activeSkin, session?.song, selectedSong, sessionDiff, selectedDiff, store.useMapSkins]);
  const toggleCircuit = useCallback(() => { const next = !store.circuitEnabled; store.setCircuitEnabled(next); if (!next && activeView === 'circuit') setActiveView('play'); }, [store.circuitEnabled, store.setCircuitEnabled, activeView]);
  const controller = useGameplayController({
    session: phase === 'playing' || phase === 'paused' || phase === 'outro' ? session : null,
    skin: effectivePlaySkin, keybinds: store.keybinds, stdKeybinds: store.stdKeybinds,
    scrollSpeed: store.scrollSpeed, upscroll: store.upscroll, laneCoverPct: store.laneCoverPct,
    bgDimPct: store.bgDimPct, visualMode: store.visualMode, audioOffsetMs: store.audioOffsetMs, masterVolume: store.masterVolume,
    musicVolume: store.musicVolume, hitsoundVolume: store.hitsoundVolume, reduceMotion: store.reduceMotion,
    paused: phase === 'paused', outroActive: phase === 'outro', audioEngine,
    gameplayModifiers: store.circuitEnabled ? gameplayModifiers : undefined, rivalBoss: store.circuitEnabled ? circuit.rivalBoss : null,
    onLivePulse: (amt) => { if (store.circuitEnabled && !session?.mods.auto) useCircuitStore.getState().addLivePulse(amt); },
    onRivalBroken: (era) => { if (store.circuitEnabled && !session?.mods.auto) circuit.handleRivalBroken(era); },
    onFinish: (res) => {
      store.recordResult(res);
      if (session && store.circuitEnabled) {
        const diff = session.song.difficulties.find((d) => d.id === session.diffId) ?? null;
        const cm = customMetaRef.current?.diffId === session.diffId ? customMetaRef.current : null;
        const isCustom = Boolean(cm) || diff?.engine === 'Custom Builder' || session.diffId.startsWith('custom-');
        const duel = controller.liveHudRef.current.duel;
        setRewardSummary(circuit.handlePlayFinished(res, session.song, diff, isCustom, cm, controller.liveHudRef.current.liveRunPulse, duel ? { won: duel.won, ko: duel.rivalBroken } : null));
      } else setRewardSummary(null);
      setResult(res); setPhase('outro');
    },
    onTogglePause: () => setPhase((p) => (p === 'playing' ? 'paused' : p === 'paused' ? 'playing' : p)),
    onSetPaused: (p) => setPhase((cur) => (cur === 'playing' || cur === 'paused' ? (p ? 'paused' : 'playing') : cur)),
    onRetry: () => retrySession(Boolean(session?.mods.auto)),
    onAdjustOffset: handleAdjustOffset, onAdjustScrollSpeed: handleAdjustScrollSpeed,
  });
  const previewOutro = useCallback((tier?: string) => { setResult(buildPreviewOutroResult(OUTRO_TIERS.includes(tier as AccomplishmentTier) ? (tier as AccomplishmentTier) : 'all-perfect')); setPhase('outro'); }, []);
  useBridgeAndKeys({
    phase, session, activeSkinId: activeSkin.id, aiOpen: aiOpen || stitchOpen || codexOpen || (activeView !== 'play' && activeView !== 'edits') || circuit.activeCutsceneEra !== null,
    skinOpen, settingsOpen, selectedSong, selectedDiffId: selectedDiff?.id ?? null,
    fpsRef: controller.fpsRef, jitterRef: controller.jitterRef, clockRef: controller.clockRef,
    getLiveSnapshot: controller.getLiveSnapshot, triggerKey: controller.triggerKey,
    triggerPointer: controller.triggerPointer, getUpcomingNotes: controller.getUpcomingNotes,
    setAuto: (enabled) => store.setMods({ auto: enabled }), startSong,
    pause: controller.pauseNow, resume: controller.resumeImmediate,
    retry: () => retrySession(Boolean(session?.mods.auto)), previewOutro,
  });

  const bestGrades = useMemo(() => computeBestGrades(store.bestScores), [store.bestScores]);
  const previewData = useMemo(() => buildPreviewBeatmapData(selectedSong, selectedDiff, stats, parsedPreview), [selectedSong, selectedDiff, stats, parsedPreview]);
  const stdKeyLabels = useMemo(() => store.stdKeybinds.map(keyCodeToLabel) as [string, string], [store.stdKeybinds]);
  const settingsValues = {
    keybinds: store.keybinds, stdKeybinds: store.stdKeybinds, scrollSpeed: store.scrollSpeed, downscroll: !store.upscroll,
    laneCoverPct: store.laneCoverPct, bgDimPct: store.bgDimPct, audioOffsetMs: store.audioOffsetMs,
    masterVolume: store.masterVolume, musicVolume: store.musicVolume, hitsoundVolume: store.hitsoundVolume, reduceMotion: store.reduceMotion,
    circuitEnabled: store.circuitEnabled, useMapSkins: store.useMapSkins, visualMode: store.visualMode,
  };
  const extractSkin = useCallback((file: File, name: string, shape: NoteShape, hitsoundPack: HitsoundPackId) =>
    buildCustomSkinFromReference({ inputs: [file], name, shape, hitsoundPack }), []);

  return (
    <div className="app-shell">
      {phase === 'menu' && activeView === 'play' && (
        <SongSelect
          songs={baseSongs} selectedSongId={selectedSong?.id ?? null} selectedDiffId={selectedDiff?.id ?? null}
          modeFilter={modeFilter} search={search} mods={store.mods} scrollSpeed={store.scrollSpeed}
          activeSkinName={activeSkin.name} health={health} previewMuted={previewMuted}
          previewTimeMs={previewTimeMs} stats={stats} bestGrades={bestGrades} useMapSkins={store.useMapSkins} circuitEnabled={store.circuitEnabled} onToggleCircuit={toggleCircuit} previewData={previewData}
          reduceMotion={store.reduceMotion} modalsOpen={aiOpen || stitchOpen || skinOpen || settingsOpen || codexOpen || circuit.activeCutsceneEra !== null}
          activeView={activeView} slottedSongIds={circuit.slottedSongIds} customSongIds={circuit.customSongIds}
          onChangeView={handleChangeView}
          onSelectSong={(id) => { setSelectedSongId(id); const ns = baseSongs.find((x) => x.id === id); const m = modeFilter !== 'all' ? ns?.difficulties.find((d) => d.mode === modeFilter) : undefined; setSelectedDiffId(m?.id ?? ns?.difficulties[0]?.id ?? null); }}
          onSelectDiff={setSelectedDiffId} onModeFilter={handleModeFilter} onSearch={setSearch}
          onToggleMod={(key) => store.setMods({ [key]: !store.mods[key] } as Partial<ModFlags>)}
          onRateChange={(rate) => store.setMods({ rate })} onScrollSpeedChange={store.setScrollSpeed}
          onResetMods={store.resetMods} onSeekPreview={handleSeekPreview} onTogglePreviewMute={() => setPreviewMuted((m) => !m)}
          onPlay={(auto) => { if (selectedSong && selectedDiff) void startSong(selectedSong.id, selectedDiff.id, auto); }}
          onOpenAiModal={() => setAiOpen(true)} onOpenSkinModal={() => setSkinOpen(true)}
          onOpenSettingsModal={() => setSettingsOpen(true)} onOpenCodex={() => setCodexOpen(true)} onSongUpgraded={handleSongUpgraded}
        />
      )}
      {phase === 'menu' && activeView === 'edits' && (
        <EditsHubView
          songs={editSongs} selectedSong={selectedSong} selectedDiff={selectedDiff} previewTimeMs={previewTimeMs} previewMuted={previewMuted} bestGrades={bestGrades}
          circuitEnabled={store.circuitEnabled} onToggleCircuit={toggleCircuit} onChangeView={handleChangeView}
          onSelectSong={(id) => { setSelectedSongId(id); const ns = editSongs.find((x) => x.id === id); setSelectedDiffId(ns?.difficulties[0]?.id ?? null); }}
          onSelectDiff={setSelectedDiffId} onSeekPreview={handleSeekPreview} onTogglePreviewMute={() => setPreviewMuted((m) => !m)}
          onPlay={(auto) => { if (selectedSong && selectedDiff) void startSong(selectedSong.id, selectedDiff.id, auto); }}
          onOpenStitchModal={() => setStitchOpen(true)} onOpenSkinModal={() => setSkinOpen(true)} onOpenSettingsModal={() => setSettingsOpen(true)} onOpenCodex={() => setCodexOpen(true)}
        />
      )}
      {phase === 'menu' && activeView === 'circuit' && store.circuitEnabled && (
        <CircuitHubView
          songs={songs} reduceMotion={store.reduceMotion} onChangeView={handleChangeView} onOpenCutscene={circuit.openCutscene}
          onChallengeRival={handleChallengeRival} circuitEnabled={store.circuitEnabled} onToggleCircuit={toggleCircuit}
          onOpenSkinModal={() => setSkinOpen(true)} onOpenSettingsModal={() => setSettingsOpen(true)} onOpenCodex={() => setCodexOpen(true)}
        />
      )}
      {phase === 'menu' && activeView === 'builder' && (
        <ChartBuilderView
          songs={songs} initialSongId={selectedSong?.id ?? null} verifiedChartIds={circuit.verifiedChartIds} circuitEnabled={store.circuitEnabled}
          onSaveAndPlay={handleSaveAndPlayCustom} onChangeView={handleChangeView} onBack={() => handleChangeView('play')}
        />
      )}
      {(phase === 'playing' || phase === 'paused' || phase === 'outro') && session && (
        <GameplayView
          snapshot={controller.snapshot} liveHud={controller.liveHud} hudDomRefs={controller.hudDomRefs}
          videoUrl={session.song.videoUrl} videoSynced={session.song.videoSynced} videoOffsetMs={session.song.videoOffsetMs} visualMode={store.visualMode}
          rivalBoss={store.circuitEnabled ? circuit.rivalBoss : null} circuitEnabled={store.circuitEnabled}
          reduceMotion={store.reduceMotion} isEditMix={session.song.category === 'edit-mix'} chapters={session.song.chapters} subtitles={session.song.subtitles} crescendos={session.song.crescendos} clockRef={controller.clockRef}
          songTitle={session.song.title} difficultyName={session.diffName}
          offsetToast={offsetToast} paused={phase === 'paused'} stdKeyLabels={stdKeyLabels}
          resumeCountdown={controller.resumeCountdown} canvasHostRef={controller.hostRef}
          onPause={controller.pauseNow} onResume={controller.requestResume}
          onRetry={() => retrySession(Boolean(session.mods.auto))} onOpenCalibration={() => setSettingsOpen(true)}
          onExit={() => { circuit.clearRivalChallenge(); setPhase('menu'); }}
        />
      )}
      {phase === 'outro' && result && <SongOutroOverlay result={result} coverUrl={session?.song.coverUrl} duelSummary={rewardSummary?.duelPlayed ? { won: Boolean(rewardSummary.duelWon), ko: Boolean(rewardSummary.duelKo), rivalName: rewardSummary.rivalName } : null} reduceMotion={store.reduceMotion} onComplete={() => setPhase('results')} />}
      {phase === 'results' && result && (
        <ResultsView
          result={result} coverUrl={session?.song.coverUrl} rewardSummary={store.circuitEnabled ? rewardSummary : null} reduceMotion={store.reduceMotion}
          onRetry={() => retrySession(false)} onWatchReplay={() => retrySession(true)}
          onOpenCircuit={store.circuitEnabled ? () => { setPhase('menu'); handleChangeView('circuit'); } : undefined} onBack={() => { setPhase('menu'); handleChangeView(session?.song.category === 'edit-mix' ? 'edits' : 'play'); }}
        />
      )}
      {store.circuitEnabled && <CutsceneOverlay era={circuit.activeCutsceneEra} songs={songs} reduceMotion={store.reduceMotion} volume={store.masterVolume * store.musicVolume} onClose={circuit.closeCutscene} />}
      {phase === 'menu' && store.circuitEnabled && <OfflineCatchupToast report={circuit.offlineReport} onDismiss={circuit.dismissOfflineReport} />}
      <AiMapModal open={aiOpen} onClose={() => setAiOpen(false)} onSongAdded={(id) => void refreshLibrary(id)} />
      <StitchEditsModal open={stitchOpen} onClose={() => setStitchOpen(false)} onSongAdded={(id) => void refreshLibrary(id)} />
      <SkinForgeModal open={skinOpen} skins={allSkins} activeSkinId={activeSkin.id} reduceMotion={store.reduceMotion} extractFromImage={extractSkin} onSelectSkin={store.setActiveSkinId} onAddSkin={store.upsertCustomSkin} onClose={() => setSkinOpen(false)} />
      <SettingsModal open={settingsOpen} values={settingsValues} onChange={(patch) => applySettingsPatch(store, patch)} onClose={() => setSettingsOpen(false)} />
      <SovereignCodexModal open={codexOpen} onClose={() => setCodexOpen(false)} bestScores={store.bestScores} currentEra={useCircuitStore.getState().currentEra} reduceMotion={store.reduceMotion} />
    </div>
  );
}
