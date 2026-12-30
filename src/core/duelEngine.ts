import type { ParsedBeatmap } from '../types/beatmap';
import type { JudgmentType } from '../types/replay';
import type { EraNumber } from '../incremental/types';

export interface RivalProfile {
  era: EraNumber;
  name: string;
  targetAcc: number;
  pushScale: number;
}

export const RIVAL_PROFILES: Record<EraNumber, RivalProfile> = {
  1: { era: 1, name: 'CHAMBER', targetAcc: 0.84, pushScale: 0.85 },
  2: { era: 2, name: 'KIRA', targetAcc: 0.89, pushScale: 1.00 },
  3: { era: 3, name: 'VEX', targetAcc: 0.93, pushScale: 1.12 },
  4: { era: 4, name: 'SORA', targetAcc: 0.96, pushScale: 1.25 },
  5: { era: 5, name: 'ZERO', targetAcc: 0.98, pushScale: 1.40 },
};

export interface DuelSnapshot {
  dominance: number; // 0 = Rival KO, 50 = even, 100 = Player KO
  rivalCombo: number;
  rivalMaxCombo: number;
  rivalAccuracy: number;
  rivalScore: number;
  rivalLaneFlash: [number, number, number, number];
  rivalHitIndex: number;
  rivalLastJudgment: JudgmentType | null;
  clashActive: boolean;
  clashRemainingSec: number;
  rivalBroken: boolean;
  playerBroken: boolean;
  won: boolean;
}

export interface DuelUpdateEvents {
  clashStarted: boolean;
  rivalSurged: boolean;
}

const CLASH_FIRST_MS = 10_000;
const CLASH_INTERVAL_MS = 14_000;
const CLASH_DURATION_SEC = 4.5;

const JUDGE_WEIGHT: Record<JudgmentType, number> = {
  MAX: 1.0, '300': 1.0, '200': 0.67, '100': 0.33, '50': 0.16, MISS: 0.0,
};

function hash01(id: number): number {
  let x = Math.imul(id ^ 0x9e3779b9, 2654435761) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Head-to-head 1v1 Tug-of-War Rival Duel simulation with deterministic AI & Clash Windows. */
export class DuelEngine {
  public readonly profile: RivalProfile;
  private readonly noteTimes: number[];
  private readonly noteLanes: number[];
  private readonly noteIds: number[];

  private dominance = 50.0;
  private rivalHitIndex = 0;
  private rivalCombo = 0;
  private rivalMaxCombo = 0;
  private rivalScore = 0;
  private rivalWeightedSum = 0;
  private rivalTotalJudged = 0;
  private rivalLastJudgment: JudgmentType | null = null;
  private rivalLaneFlash: [number, number, number, number] = [0, 0, 0, 0];

  private clashActive = false;
  private clashRemainingSec = 0;
  private nextClashMs = CLASH_FIRST_MS;
  private rivalPushCooldown = 0;
  private rivalBroken = false;
  private playerBroken = false;

  constructor(era: EraNumber, beatmap: ParsedBeatmap) {
    this.profile = RIVAL_PROFILES[era] ?? RIVAL_PROFILES[2];
    if (beatmap.mode === 'mania') {
      const sorted = [...beatmap.maniaNotes].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
      this.noteTimes = sorted.map((n) => n.timeMs);
      this.noteLanes = sorted.map((n) => Math.max(0, Math.min(3, n.lane)));
      this.noteIds = sorted.map((n) => n.id);
    } else {
      const sorted = [...beatmap.stdObjects].sort((a, b) => a.timeMs - b.timeMs || a.id - b.id);
      this.noteTimes = sorted.map((o) => o.timeMs);
      this.noteLanes = sorted.map((_, idx) => idx % 4);
      this.noteIds = sorted.map((o) => o.id);
    }
  }

  private rollJudgment(noteId: number): JudgmentType {
    const r = hash01(noteId + this.profile.era * 97);
    const acc = this.profile.targetAcc;
    const missProb = Math.max(0.004, (1 - acc) * 0.28);
    const p100Prob = Math.max(0.01, (1 - acc) * 0.34);
    const p200Prob = Math.max(0.02, (1 - acc) * 0.38);
    if (r < missProb) return 'MISS';
    if (r < missProb + p100Prob) return '100';
    if (r < missProb + p100Prob + p200Prob) return '200';
    if (r < 0.72) return '300';
    return 'MAX';
  }

  update(songTimeMs: number, dtSec: number): DuelUpdateEvents {
    const dt = Math.max(0, Math.min(0.05, dtSec));
    const events: DuelUpdateEvents = { clashStarted: false, rivalSurged: false };

    for (let i = 0; i < 4; i++) {
      if (this.rivalLaneFlash[i] > 0) this.rivalLaneFlash[i] = Math.max(0, this.rivalLaneFlash[i] - dt * 9.0);
    }
    if (this.rivalPushCooldown > 0) this.rivalPushCooldown = Math.max(0, this.rivalPushCooldown - dt);

    if (this.clashActive) {
      this.clashRemainingSec = Math.max(0, this.clashRemainingSec - dt);
      if (this.clashRemainingSec <= 0) this.clashActive = false;
    } else if (!this.rivalBroken && !this.playerBroken && songTimeMs >= this.nextClashMs) {
      this.clashActive = true;
      this.clashRemainingSec = CLASH_DURATION_SEC;
      this.nextClashMs = songTimeMs + CLASH_INTERVAL_MS;
      events.clashStarted = true;
    }

    if (this.rivalBroken || this.playerBroken) return events;

    const baseRivalPush = (this.noteTimes.length > 0 ? 110 / Math.max(30, this.noteTimes.length) : 1.0) * this.profile.pushScale;
    let pushedThisFrame = 0;

    while (this.rivalHitIndex < this.noteTimes.length && this.noteTimes[this.rivalHitIndex] <= songTimeMs) {
      const idx = this.rivalHitIndex++;
      const lane = this.noteLanes[idx];
      const judge = this.rollJudgment(this.noteIds[idx]);
      this.rivalLastJudgment = judge;
      this.rivalTotalJudged += 1;
      this.rivalWeightedSum += JUDGE_WEIGHT[judge];

      if (judge === 'MISS') {
        this.rivalCombo = 0;
      } else {
        this.rivalCombo += 1;
        if (this.rivalCombo > this.rivalMaxCombo) this.rivalMaxCombo = this.rivalCombo;
        this.rivalLaneFlash[lane] = 1.0;
        const pts = judge === 'MAX' ? 320 : judge === '300' ? 300 : judge === '200' ? 200 : 100;
        this.rivalScore += pts + Math.min(200, this.rivalCombo * 2);
        const streakBonus = 1 + Math.min(0.45, this.rivalCombo / 100);
        const clashMult = this.clashActive ? 1.8 : 1.0;
        pushedThisFrame += baseRivalPush * JUDGE_WEIGHT[judge] * streakBonus * clashMult;
      }
    }

    if (pushedThisFrame > 0) {
      this.dominance = Math.max(0, Math.min(100, this.dominance - Math.min(3.5, pushedThisFrame)));
      if (this.dominance <= 0) this.playerBroken = true;
      if (this.clashActive && pushedThisFrame >= 0.85 && this.rivalPushCooldown <= 0) {
        this.rivalPushCooldown = 0.7;
        events.rivalSurged = true;
      }
    }
    return events;
  }

  applyPlayerHit(params: {
    judgment: JudgmentType;
    isGold?: boolean;
    chainBonus?: number;
    rivalDmgMult?: number;
    feverMult?: number;
  }): number {
    if (this.rivalBroken || this.playerBroken) return 0;
    const clashMult = this.clashActive ? 2.0 : 1.0;

    if (params.judgment === 'MISS') {
      const shoveLeft = -4.2 * (this.clashActive ? 1.5 : 1.0);
      this.dominance = Math.max(0, this.dominance + shoveLeft);
      if (this.dominance <= 0) this.playerBroken = true;
      return shoveLeft;
    }

    const basePush = this.noteTimes.length > 0 ? 128 / Math.max(30, this.noteTimes.length) : 1.8;
    const accMult = JUDGE_WEIGHT[params.judgment];
    const goldMult = params.isGold ? 3.2 : 1.0;
    const dmgMult = Math.max(1, params.rivalDmgMult ?? 1);
    const feverMult = Math.max(1, params.feverMult ?? 1);
    const delta = basePush * accMult * goldMult * dmgMult * feverMult * clashMult + (params.chainBonus ?? 0);

    this.dominance = Math.min(100, this.dominance + delta);
    if (this.dominance >= 100) this.rivalBroken = true;
    return delta;
  }

  getDuelState(): DuelSnapshot {
    const rivalAccuracy = this.rivalTotalJudged > 0
      ? (this.rivalWeightedSum / this.rivalTotalJudged) * 100
      : 100;
    return {
      dominance: this.dominance,
      rivalCombo: this.rivalCombo,
      rivalMaxCombo: this.rivalMaxCombo,
      rivalAccuracy,
      rivalScore: this.rivalScore,
      rivalLaneFlash: [...this.rivalLaneFlash] as [number, number, number, number],
      rivalHitIndex: this.rivalHitIndex,
      rivalLastJudgment: this.rivalLastJudgment,
      clashActive: this.clashActive,
      clashRemainingSec: this.clashRemainingSec,
      rivalBroken: this.rivalBroken,
      playerBroken: this.playerBroken,
      won: this.isDuelWon(),
    };
  }

  isDuelWon(): boolean {
    return this.rivalBroken || (!this.playerBroken && this.dominance >= 50);
  }
}
