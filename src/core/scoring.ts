import type { GameMode, ModFlags } from '../types/beatmap';
import type { GameResult, GameSnapshot, GradeType, HitEvent, JudgmentCounts, JudgmentType } from '../types/replay';
import type { ReplayRecorder } from './replayCodec';

export function emptyJudgments(): JudgmentCounts {
  return { MAX: 0, '300': 0, '200': 0, '100': 0, '50': 0, MISS: 0 };
}

export function effectiveRate(mods: ModFlags): number {
  if (mods.nightcore || mods.doubleTime) return 1.5;
  if (mods.halfTime) return 0.75;
  return Math.max(0.5, Math.min(2.0, mods.rate || 1.0));
}

export function computeManiaAccuracy(j: JudgmentCounts): number {
  const total = j.MAX + j['300'] + j['200'] + j['100'] + j['50'] + j.MISS;
  if (total === 0) return 100;
  const weighted = j.MAX * 305 + j['300'] * 300 + j['200'] * 200 + j['100'] * 100 + j['50'] * 50;
  return Math.round((weighted / (total * 305)) * 10000) / 100;
}

export function computeStdAccuracy(j: JudgmentCounts): number {
  const total = j.MAX + j['300'] + j['200'] + j['100'] + j['50'] + j.MISS;
  if (total === 0) return 100;
  const weighted = (j.MAX + j['300']) * 300 + j['100'] * 100 + j['50'] * 50;
  return Math.round((weighted / (total * 300)) * 10000) / 100;
}

export function computeScoreV2(
  accuracy: number,
  maxCombo: number,
  totalPossibleCombo: number,
  isMania: boolean,
  totalJudged?: number
): number {
  if (totalJudged === 0) return 0;
  const accNorm = Math.max(0, Math.min(1, accuracy / 100));
  const comboNorm = totalPossibleCombo > 0 ? Math.max(0, Math.min(1, maxCombo / totalPossibleCombo)) : 0;
  if (isMania) {
    return Math.round(900000 * accNorm + 100000 * comboNorm);
  }
  return Math.round(700000 * accNorm + 300000 * comboNorm);
}

export function computeGrade(accuracy: number, j: JudgmentCounts, isMania: boolean): GradeType {
  const total = j.MAX + j['300'] + j['200'] + j['100'] + j['50'] + j.MISS;
  if (total === 0) return 'SS';
  if (isMania) {
    if (accuracy >= 100) return 'SS';
    if (accuracy >= 95) return 'S';
    if (accuracy >= 90) return 'A';
    if (accuracy >= 80) return 'B';
    if (accuracy >= 70) return 'C';
    return 'D';
  }
  const ratio300 = (j.MAX + j['300']) / total;
  const ratio50 = j['50'] / total;
  if (ratio300 >= 1 && j.MISS === 0) return 'SS';
  if (ratio300 >= 0.9 && ratio50 <= 0.01 && j.MISS === 0) return 'S';
  if ((ratio300 >= 0.8 && j.MISS === 0) || ratio300 >= 0.9) return 'A';
  if ((ratio300 >= 0.7 && j.MISS === 0) || ratio300 >= 0.8) return 'B';
  if (ratio300 >= 0.6) return 'C';
  return 'D';
}

export class TimingStatsAccumulator {
  private count = 0;
  private mean = 0;
  private m2 = 0;

  push(errorMs: number): void {
    if (!Number.isFinite(errorMs)) return;
    this.count += 1;
    const delta = errorMs - this.mean;
    this.mean += delta / this.count;
    const delta2 = errorMs - this.mean;
    this.m2 += delta * delta2;
  }

  reset(): void {
    this.count = 0;
    this.mean = 0;
    this.m2 = 0;
  }

  getUnstableRate(): number {
    if (this.count === 0) return 0;
    return Math.round(Math.sqrt(this.m2 / this.count) * 10 * 100) / 100;
  }

  getMeanErrorMs(): number {
    if (this.count === 0) return 0;
    return Math.round(this.mean * 100) / 100;
  }
}

export function computeTimingStats(events: HitEvent[]): { unstableRate: number; meanErrorMs: number } {
  const timed = events.filter((e) => e.judgment !== 'MISS' && Number.isFinite(e.errorMs));
  if (timed.length === 0) return { unstableRate: 0, meanErrorMs: 0 };
  const mean = timed.reduce((sum, e) => sum + e.errorMs, 0) / timed.length;
  const variance = timed.reduce((sum, e) => sum + (e.errorMs - mean) ** 2, 0) / timed.length;
  return {
    unstableRate: Math.round(Math.sqrt(variance) * 10 * 100) / 100,
    meanErrorMs: Math.round(mean * 100) / 100,
  };
}

export function hpDeltaForJudgment(judgment: JudgmentType, hpRate: number): number {
  const scale = Math.max(0.5, Math.min(2.0, hpRate / 5));
  switch (judgment) {
    case 'MAX':
      return 2.6;
    case '300':
      return 2.0;
    case '200':
      return 0.9;
    case '100':
      return -1.2 * scale;
    case '50':
      return -3.0 * scale;
    case 'MISS':
      return -6.0 * scale;
  }
}

export function seededShuffle(seed: number): number[] {
  const arr = [0, 1, 2, 3];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface SnapshotInput {
  mode: GameMode;
  songTimeMs: number;
  lengthMs: number;
  totalPossibleCombo: number;
  combo: number;
  maxCombo: number;
  hp: number;
  failed: boolean;
  kps: number;
  lanePressed: [boolean, boolean, boolean, boolean];
  lanePressCounts: [number, number, number, number];
  judgments: JudgmentCounts;
  hitEvents: HitEvent[];
  lastJudgment: JudgmentType | null;
  lastErrorMs: number | null;
  lastJudgmentTimeMs: number;
  mods: ModFlags;
}

export function buildGameSnapshot(input: SnapshotInput): GameSnapshot {
  const isMania = input.mode === 'mania';
  const j = input.judgments;
  const totalJudged = j.MAX + j['300'] + j['200'] + j['100'] + j['50'] + j.MISS;
  const accuracy = isMania ? computeManiaAccuracy(j) : computeStdAccuracy(j);
  const score = computeScoreV2(accuracy, input.maxCombo, input.totalPossibleCombo, isMania, totalJudged);
  const grade = computeGrade(accuracy, j, isMania);
  const { unstableRate, meanErrorMs } = computeTimingStats(input.hitEvents);
  const lengthMs = Math.max(1, input.lengthMs);

  return {
    phase: 'playing',
    mode: input.mode,
    songTimeMs: input.songTimeMs,
    lengthMs,
    progress: Math.max(0, Math.min(1, input.songTimeMs / lengthMs)),
    score,
    accuracy,
    grade,
    combo: input.combo,
    maxCombo: input.maxCombo,
    hp: input.hp,
    failed: input.failed,
    kps: input.kps,
    lanePressed: [...input.lanePressed] as [boolean, boolean, boolean, boolean],
    lanePressCounts: [...input.lanePressCounts] as [number, number, number, number],
    judgments: { ...input.judgments },
    lastJudgment: input.lastJudgment,
    lastErrorMs: input.lastErrorMs,
    lastJudgmentTimeMs: input.lastJudgmentTimeMs,
    recentErrors: input.hitEvents.slice(-48),
    unstableRate,
    meanErrorMs,
    rate: effectiveRate(input.mods),
    mods: { ...input.mods },
  };
}

export function buildGameResult(
  snap: GameSnapshot,
  meta: {
    songId: string;
    difficultyId: string;
    songTitle: string;
    difficultyName: string;
    mods: ModFlags;
    hitEvents: HitEvent[];
    recorder: ReplayRecorder;
  }
): GameResult {
  const replay = meta.recorder.build({
    songId: meta.songId,
    difficultyId: meta.difficultyId,
    mode: snap.mode,
    mods: meta.mods,
    rate: snap.rate,
    score: snap.score,
    accuracy: snap.accuracy,
    grade: snap.grade,
    maxCombo: snap.maxCombo,
  });
  return {
    songId: meta.songId,
    difficultyId: meta.difficultyId,
    songTitle: meta.songTitle,
    difficultyName: meta.difficultyName,
    mode: snap.mode,
    mods: { ...meta.mods },
    score: snap.score,
    accuracy: snap.accuracy,
    grade: snap.grade,
    maxCombo: snap.maxCombo,
    judgments: snap.judgments,
    hitEvents: meta.hitEvents.slice(),
    unstableRate: snap.unstableRate,
    meanErrorMs: snap.meanErrorMs,
    failed: snap.failed,
    passed: !snap.failed,
    completedAt: Date.now(),
    replay,
  };
}
