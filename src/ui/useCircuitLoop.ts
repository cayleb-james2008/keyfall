import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DifficultySummary, ModFlags, SongSummary } from '../types/beatmap';
import type { GameResult, GradeType } from '../types/replay';
import type { BuilderRating } from '../builder/builderTypes';
import type { EraNumber } from '../incremental/types';
import { parseOsu } from '../core/osuParser';
import { useCircuitStore } from '../incremental/circuitStore';
import { formatPulse, safeDecimal } from '../incremental/economyMath';
import { getEraDefinition } from '../incremental/upgrades';
import { resolveEraTrack } from '../incremental/rivalTracks';
import type { GameplaySession, RivalBossConfig } from './gameplayTypes';
import type { CircuitRewardSummary } from './ResultsView';

export interface CustomPlayMeta {
  songId: string; diffId: string; version: string; rating: BuilderRating;
}

const GRADE_ORDER: GradeType[] = ['SS', 'S', 'A', 'B', 'C', 'D'];

export function computeBestGrades(bestScores: Record<string, { songId: string; grade: GradeType }>): Record<string, GradeType> {
  const map: Record<string, GradeType> = {};
  for (const entry of Object.values(bestScores)) {
    const prev = map[entry.songId];
    if (!prev || GRADE_ORDER.indexOf(entry.grade) < GRADE_ORDER.indexOf(prev)) map[entry.songId] = entry.grade;
  }
  return map;
}

function pickRivalTrack(songs: SongSummary[], selectedSong: SongSummary | null, selectedDiff: DifficultySummary | null) {
  if (selectedSong && selectedDiff) return { songId: selectedSong.id, diffId: selectedDiff.id };
  const candidate =
    selectedSong ??
    songs.find((s) => s.source === 'soundcloud' && s.difficulties.length > 0) ??
    songs.find((s) => s.difficulties.length > 0);
  if (!candidate) return null;
  const diff = candidate.difficulties.find((d) => d.mode === 'mania') ?? candidate.difficulties[0];
  return diff ? { songId: candidate.id, diffId: diff.id } : null;
}

export function useCircuitLoop(enabled = true) {
  const [activeCutsceneEra, setActiveCutsceneEra] = useState<EraNumber | null>(null);
  const [rivalBossEra, setRivalBossEra] = useState<EraNumber | null>(null);
  const [rivalCoverUrl, setRivalCoverUrl] = useState<string | null>(null);
  const rivalBrokenEraRef = useRef<EraNumber | null>(null);
  const pendingCutsceneEraRef = useRef<EraNumber | null>(null);
  const offlineReport = useCircuitStore((s) => s.lastOfflineReport);
  const dismissOfflineReport = useCircuitStore((s) => s.dismissOfflineReport);
  const slottedCharts = useCircuitStore((s) => s.slottedCharts);
  const clearedCharts = useCircuitStore((s) => s.clearedCharts);
  const verifiedCustomCharts = useCircuitStore((s) => s.verifiedCustomCharts);
  const unverifiedCustomCharts = useCircuitStore((s) => s.unverifiedCustomCharts);

  useEffect(() => {
    if (!enabled) return;
    let lastTs = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dtSec = Math.min(5, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (dtSec > 0) useCircuitStore.getState().tick(dtSec);
    }, 100);
    return () => window.clearInterval(id);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const st = useCircuitStore.getState();
    if (!st.lastOfflineReport) st.applyOfflineCatchup(Date.now());
  }, [enabled]);

  const openCutscene = useCallback((era: EraNumber) => setActiveCutsceneEra(era), []);
  const closeCutscene = useCallback(() => {
    setActiveCutsceneEra((prev) => { if (prev) useCircuitStore.getState().markCutsceneSeen(prev); return null; });
  }, []);

  const rivalBoss: RivalBossConfig | null = useMemo(() => {
    if (!rivalBossEra) return null;
    const def = getEraDefinition(rivalBossEra);
    return { era: def.era, name: def.rival, plateUrl: rivalCoverUrl || def.plateUrl, maxHp: def.rivalHp };
  }, [rivalBossEra, rivalCoverUrl]);

  const clearRivalChallenge = useCallback(() => {
    const queued = pendingCutsceneEraRef.current;
    pendingCutsceneEraRef.current = null;
    rivalBrokenEraRef.current = null;
    setRivalBossEra(null);
    setRivalCoverUrl(null);
    if (queued) setActiveCutsceneEra(queued);
  }, []);

  const startRivalChallenge = useCallback(
    async (
      era: EraNumber, songs: SongSummary[], selectedSong: SongSummary | null, selectedDiff: DifficultySummary | null,
      launchSong: (songId: string, diffId?: string, auto?: boolean, keepRival?: boolean) => Promise<boolean>,
      overrideSongId?: string | null,
    ): Promise<boolean> => {
      const resolved = resolveEraTrack(era, songs, overrideSongId);
      const pick = resolved
        ? { songId: resolved.song.id, diffId: resolved.diff.id, coverUrl: resolved.coverUrl }
        : (() => {
            const fallback = pickRivalTrack(songs, selectedSong, selectedDiff);
            if (!fallback) return null;
            const s = songs.find((x) => x.id === fallback.songId);
            return { ...fallback, coverUrl: s?.coverUrl || null };
          })();
      if (!pick) { setActiveCutsceneEra(era); return false; }
      rivalBrokenEraRef.current = null; pendingCutsceneEraRef.current = null;
      setRivalCoverUrl(pick.coverUrl);
      setRivalBossEra(era);
      const ok = await launchSong(pick.songId, pick.diffId, false, true);
      if (!ok) { setRivalBossEra(null); setRivalCoverUrl(null); }
      return ok;
    },
    [],
  );

  const handleRivalBroken = useCallback((era: EraNumber) => {
    if (rivalBrokenEraRef.current === era) return;
    rivalBrokenEraRef.current = era;
    pendingCutsceneEraRef.current = era;
    useCircuitStore.getState().defeatRival(era);
  }, []);

  const handlePlayFinished = useCallback(
    (
      result: GameResult, song: SongSummary, diff: DifficultySummary | null,
      isCustom: boolean, customMeta?: CustomPlayMeta | null, liveRunPulse = 0,
      duelOutcome?: { won: boolean; ko: boolean } | null,
    ): CircuitRewardSummary => {
      const st = useCircuitStore.getState();
      const isFullCombo = !result.failed && (result.judgments.MISS ?? 0) === 0 && result.hitEvents.length > 0;
      const reward = st.recordPlayReward({
        songId: song.id, difficultyId: result.difficultyId, title: song.title,
        version: customMeta?.version ?? diff?.name ?? result.difficultyName, coverUrl: song.coverUrl,
        stars: customMeta?.rating.stars ?? diff?.starRating ?? 2.0,
        effectiveStars: customMeta?.rating.effectiveStars ?? diff?.starRating ?? 2.0,
        integrityScore: customMeta?.rating.integrityScore ?? 1.0,
        accuracy: result.accuracy, isFullCombo, isCustom, failed: result.failed, isAuto: result.mods.auto,
      });
      const activeEra = rivalBossEra;
      let brokenEra = rivalBrokenEraRef.current;
      let queuedCutscene = pendingCutsceneEraRef.current;
      const duelPlayed = Boolean(activeEra && duelOutcome);
      const duelWon = Boolean(duelOutcome?.won || brokenEra !== null);
      const duelKo = Boolean(duelOutcome?.ko || brokenEra !== null);
      if (duelPlayed && duelWon && !brokenEra && activeEra) {
        st.defeatRival(activeEra);
        brokenEra = activeEra;
        queuedCutscene = activeEra;
      }
      rivalBrokenEraRef.current = null; pendingCutsceneEraRef.current = null; setRivalBossEra(null); setRivalCoverUrl(null);
      if (queuedCutscene) setActiveCutsceneEra(queuedCutscene);

      const safeLive = result.mods.auto ? 0 : Math.max(0, liveRunPulse);
      const totalPulse = safeDecimal(reward.hzEarned).add(safeLive);
      const alreadySlotted = useCircuitStore.getState().slottedCharts.includes(reward.chartKey);
      return {
        pulseEarned: formatPulse(totalPulse), livePulse: formatPulse(safeLive), hzEarned: formatPulse(reward.hzEarned),
        shardsEarned: reward.shardsEarned, overdriveAfter: reward.overdriveAfter, customVerified: reward.customVerified,
        rivalBroken: brokenEra !== null,
        rivalName: (brokenEra ?? activeEra) ? getEraDefinition((brokenEra ?? activeEra) as EraNumber).rival : undefined,
        duelPlayed, duelWon, duelKo,
        canSlot: reward.canSlot, alreadySlotted,
        onSlotDeck: reward.canSlot ? () => { useCircuitStore.getState().slotChartAuto(reward.chartKey); } : undefined,
      };
    },
    [rivalBossEra],
  );

  const prepareCustomSession = useCallback(
    (
      songs: SongSummary[], songId: string, diffId: string, version: string,
      osuText: string, rating: BuilderRating, baseMods: ModFlags,
    ): { session: GameplaySession; customMeta: CustomPlayMeta } | null => {
      const song = songs.find((s) => s.id === songId);
      if (!song) return null;
      const beatmap = parseOsu(osuText);
      useCircuitStore.getState().registerCustomChart({
        songId: song.id, difficultyId: diffId, title: song.title, version, coverUrl: song.coverUrl,
        stars: rating.stars, effectiveStars: rating.effectiveStars, integrityScore: rating.integrityScore,
      });
      return {
        session: { song, diffId, diffName: version, beatmap, mods: { ...baseMods, auto: false } },
        customMeta: { songId: song.id, diffId, version, rating },
      };
    },
    [],
  );

  const slottedSongIds = useMemo(() => {
    const set = new Set<string>(); const all = { ...clearedCharts, ...verifiedCustomCharts };
    for (const key of slottedCharts) { const rec = key ? all[key] : undefined; if (rec) set.add(rec.songId); }
    return set;
  }, [slottedCharts, clearedCharts, verifiedCustomCharts]);

  const customSongIds = useMemo(() => {
    const set = new Set<string>();
    for (const rec of Object.values(verifiedCustomCharts)) set.add(rec.songId);
    for (const rec of Object.values(unverifiedCustomCharts)) set.add(rec.songId);
    return set;
  }, [verifiedCustomCharts, unverifiedCustomCharts]);

  const verifiedChartIds = useMemo(() => new Set(Object.keys(verifiedCustomCharts)), [verifiedCustomCharts]);

  return {
    activeCutsceneEra, openCutscene, closeCutscene, offlineReport, dismissOfflineReport,
    rivalBossEra, rivalBoss, startRivalChallenge, clearRivalChallenge, handleRivalBroken,
    handlePlayFinished, prepareCustomSession, slottedSongIds, customSongIds, verifiedChartIds,
  };
}
