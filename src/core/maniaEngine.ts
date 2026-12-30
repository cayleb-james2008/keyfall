import type { ModFlags, ParsedBeatmap } from '../types/beatmap';
import type { GameResult, GameSnapshot, HitEvent, JudgmentCounts, JudgmentType } from '../types/replay';
import { ReplayRecorder } from './replayCodec';
import { buildGameResult, buildGameSnapshot, emptyJudgments, hpDeltaForJudgment, seededShuffle } from './scoring';
import {
  DEFAULT_KEYBINDS, judgeManiaOffset, maniaWindowsForOd,
  type ManiaCallbacks, type ManiaNoteState, type ManiaWindows,
} from './maniaWindows';

export { DEFAULT_KEYBINDS, judgeManiaOffset, maniaWindowsForOd };
export type { ManiaCallbacks, ManiaNoteState, ManiaWindows };

export class ManiaEngine {
  readonly beatmap: ParsedBeatmap;
  readonly mods: ModFlags;
  readonly windows: ManiaWindows;
  readonly notes: ManiaNoteState[];
  readonly totalJudgments: number;
  readonly recorder = new ReplayRecorder();

  private callbacks: ManiaCallbacks;
  private judgments: JudgmentCounts = emptyJudgments();
  private hitEvents: HitEvent[] = [];
  private recentPresses: number[] = [];
  private lanePressed: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  private lanePressCounts: [number, number, number, number] = [0, 0, 0, 0];
  private autoReleaseAt: [number, number, number, number] = [-1, -1, -1, -1];
  private holdingByLane: [ManiaNoteState | null, ManiaNoteState | null, ManiaNoteState | null, ManiaNoteState | null] = [null, null, null, null];
  private combo = 0;
  private maxCombo = 0;
  private hp = 100;
  private failed = false;
  private lastJudgment: JudgmentType | null = null;
  private lastErrorMs: number | null = null;
  private lastJudgmentTimeMs = -9999;
  private songTimeMs = 0;
  private songId: string;
  private difficultyId: string;
  private randomSeed: number;

  constructor(
    beatmap: ParsedBeatmap,
    mods: ModFlags,
    opts?: { songId?: string; difficultyId?: string; randomSeed?: number; callbacks?: ManiaCallbacks }
  ) {
    this.beatmap = beatmap;
    this.mods = { ...mods };
    this.songId = opts?.songId ?? '';
    this.difficultyId = opts?.difficultyId ?? '';
    this.randomSeed = opts?.randomSeed ?? 42;
    this.callbacks = opts?.callbacks ?? {};

    const od = this.mods.hardRock ? Math.min(10, beatmap.od * 1.4) : this.mods.easy ? beatmap.od * 0.5 : beatmap.od;
    this.windows = maniaWindowsForOd(od);

    const lanePerm = this.mods.random
      ? seededShuffle(this.randomSeed)
      : this.mods.mirror
      ? [3, 2, 1, 0]
      : [0, 1, 2, 3];

    this.notes = beatmap.maniaNotes
      .map((n) => ({
        note: { ...n, lane: lanePerm[Math.max(0, Math.min(3, n.lane))] },
        state: 'pending' as const,
      }))
      .sort((a, b) => a.note.timeMs - b.note.timeMs || a.note.lane - b.note.lane);

    this.totalJudgments = this.notes.reduce(
      (sum, ns) => sum + (ns.note.endTimeMs !== null && ns.note.endTimeMs > ns.note.timeMs ? 2 : 1),
      0
    );
  }

  getActiveNotes(): ManiaNoteState[] {
    return this.notes;
  }

  getUpcomingNotes(nowMs: number, windowMs = 2000): Array<{ lane: number; timeMs: number; endTimeMs: number | null }> {
    return this.notes
      .filter((ns) => ns.state === 'pending' && ns.note.timeMs >= nowMs - 50 && ns.note.timeMs <= nowMs + windowMs)
      .map((ns) => ({ lane: ns.note.lane, timeMs: ns.note.timeMs, endTimeMs: ns.note.endTimeMs }));
  }

  update(nowMs: number): void {
    this.songTimeMs = nowMs;
    this.pruneKps(nowMs);

    if (this.mods.auto) {
      this.runAutoPlay(nowMs);
    }

    for (const ns of this.notes) {
      if (ns.state === 'pending' && nowMs - ns.note.timeMs > this.windows.miss) {
        this.registerHit(ns, 'MISS', nowMs - ns.note.timeMs, nowMs, false);
        ns.state = 'missed';
        if (ns.note.endTimeMs !== null && ns.note.endTimeMs > ns.note.timeMs) {
          this.registerHit(ns, 'MISS', 0, nowMs, true);
        }
      } else if (ns.state === 'holding' && ns.note.endTimeMs !== null) {
        if (nowMs - ns.note.endTimeMs > this.windows.miss) {
          this.holdingByLane[ns.note.lane] = null;
          ns.state = 'missed';
          this.registerHit(ns, 'MISS', nowMs - ns.note.endTimeMs, nowMs, true);
        }
      }
    }
  }

  handleLaneDown(lane: number, nowMs: number, fromReplay = false): JudgmentType | null {
    if (lane < 0 || lane > 3 || this.lanePressed[lane]) return null;
    this.songTimeMs = nowMs;
    this.lanePressed[lane] = true;
    this.lanePressCounts[lane] += 1;
    this.recentPresses.push(nowMs);
    if (!fromReplay) {
      this.recorder.record({ timeMs: nowMs, type: 'keydown', lane });
    }

    const candidate = this.findClosestPending(lane, nowMs);
    if (!candidate) return null;

    const errorMs = nowMs - candidate.note.timeMs;
    const judgment = judgeManiaOffset(Math.abs(errorMs), this.windows);

    if (candidate.note.endTimeMs !== null && candidate.note.endTimeMs > candidate.note.timeMs) {
      if (judgment === 'MISS') {
        candidate.state = 'missed';
        this.registerHit(candidate, 'MISS', errorMs, nowMs, false);
        this.registerHit(candidate, 'MISS', errorMs, nowMs, true);
      } else {
        candidate.state = 'holding';
        candidate.headJudgment = judgment;
        this.holdingByLane[lane] = candidate;
        this.registerHit(candidate, judgment, errorMs, nowMs, false);
        this.callbacks.onNoteHit?.(candidate.note, judgment);
      }
    } else {
      candidate.state = judgment === 'MISS' ? 'missed' : 'hit';
      this.registerHit(candidate, judgment, errorMs, nowMs, false);
      if (judgment !== 'MISS') this.callbacks.onNoteHit?.(candidate.note, judgment);
    }

    return judgment;
  }

  handleLaneUp(lane: number, nowMs: number, fromReplay = false): JudgmentType | null {
    if (lane < 0 || lane > 3 || !this.lanePressed[lane]) return null;
    this.songTimeMs = nowMs;
    this.lanePressed[lane] = false;
    if (!fromReplay) {
      this.recorder.record({ timeMs: nowMs, type: 'keyup', lane });
    }

    const held = this.holdingByLane[lane];
    if (!held || held.note.endTimeMs === null) return null;
    this.holdingByLane[lane] = null;

    const errorMs = nowMs - held.note.endTimeMs;
    const absErr = Math.abs(errorMs);
    // Slightly more forgiving LN tail release window (1.2x).
    const tailJudgment = judgeManiaOffset(absErr / 1.2, this.windows);
    const isDrop = errorMs < -this.windows.w50 * 1.2;

    if (tailJudgment === 'MISS') {
      held.state = 'missed';
      held.dropped = isDrop;
    } else {
      held.state = 'hit';
    }
    this.registerHit(held, tailJudgment, errorMs, nowMs, true, isDrop);
    return tailJudgment;
  }

  private runAutoPlay(nowMs: number): void {
    for (let lane = 0; lane < 4; lane++) {
      if (this.autoReleaseAt[lane] >= 0 && nowMs >= this.autoReleaseAt[lane]) {
        if (!this.holdingByLane[lane]) this.lanePressed[lane] = false;
        this.autoReleaseAt[lane] = -1;
      }
    }
    for (const ns of this.notes) {
      if (ns.state === 'pending' && nowMs >= ns.note.timeMs) {
        const lane = ns.note.lane;
        if (this.lanePressed[lane] && !this.holdingByLane[lane]) {
          this.lanePressed[lane] = false;
          this.autoReleaseAt[lane] = -1;
        }
        this.handleLaneDown(lane, ns.note.timeMs, true);
        if (ns.note.endTimeMs === null || ns.note.endTimeMs <= ns.note.timeMs) {
          this.autoReleaseAt[lane] = nowMs + 55;
        } else {
          this.autoReleaseAt[lane] = -1;
        }
      }
      if (ns.state === 'holding' && ns.note.endTimeMs !== null && nowMs >= ns.note.endTimeMs) {
        this.handleLaneUp(ns.note.lane, ns.note.endTimeMs, true);
      }
    }
  }

  private findClosestPending(lane: number, nowMs: number): ManiaNoteState | null {
    let best: ManiaNoteState | null = null;
    let bestAbs = Number.POSITIVE_INFINITY;
    for (const ns of this.notes) {
      if (ns.state !== 'pending' || ns.note.lane !== lane) continue;
      const diff = ns.note.timeMs - nowMs;
      if (diff > this.windows.miss) break;
      const absDiff = Math.abs(diff);
      if (absDiff <= this.windows.miss && absDiff < bestAbs) {
        best = ns;
        bestAbs = absDiff;
      }
    }
    return best;
  }

  private registerHit(
    ns: ManiaNoteState,
    judgment: JudgmentType,
    errorMs: number,
    hitTimeMs: number,
    isHoldTail: boolean,
    isHoldDrop = false
  ): void {
    this.judgments[judgment] += 1;
    const ev: HitEvent = {
      noteId: ns.note.id,
      lane: ns.note.lane,
      targetTimeMs: isHoldTail && ns.note.endTimeMs !== null ? ns.note.endTimeMs : ns.note.timeMs,
      hitTimeMs,
      errorMs,
      judgment,
      isHoldTail,
      isHoldDrop,
    };
    this.hitEvents.push(ev);
    this.lastJudgment = judgment;
    this.lastErrorMs = judgment === 'MISS' ? null : errorMs;
    this.lastJudgmentTimeMs = hitTimeMs;

    if (judgment === 'MISS') {
      if (this.combo > 0) this.callbacks.onComboBreak?.();
      this.combo = 0;
      if (this.mods.suddenDeath && !this.mods.noFail && !this.mods.auto) {
        this.failed = true;
      }
    } else {
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    }

    if (!this.mods.noFail && !this.mods.auto) {
      this.hp = Math.max(0, Math.min(100, this.hp + hpDeltaForJudgment(judgment, this.beatmap.hp)));
      if (this.hp <= 0) this.failed = true;
    }

    this.callbacks.onJudgment?.(ev);
  }

  private pruneKps(nowMs: number): void {
    const cutoff = nowMs - 1000;
    while (this.recentPresses.length > 0 && this.recentPresses[0] < cutoff) {
      this.recentPresses.shift();
    }
  }

  getSnapshot(): GameSnapshot {
    return buildGameSnapshot({
      mode: 'mania', songTimeMs: this.songTimeMs, lengthMs: this.beatmap.lengthMs,
      totalPossibleCombo: this.totalJudgments, combo: this.combo, maxCombo: this.maxCombo,
      hp: this.hp, failed: this.failed, kps: this.recentPresses.length,
      lanePressed: this.lanePressed, lanePressCounts: this.lanePressCounts,
      judgments: this.judgments, hitEvents: this.hitEvents,
      lastJudgment: this.lastJudgment, lastErrorMs: this.lastErrorMs,
      lastJudgmentTimeMs: this.lastJudgmentTimeMs, mods: this.mods,
    });
  }

  isFinished(nowMs: number): boolean {
    if (this.failed && !this.mods.noFail) return true;
    return this.notes.every((n) => n.state === 'hit' || n.state === 'missed') && nowMs >= this.beatmap.lengthMs + 400;
  }

  buildResult(): GameResult {
    return buildGameResult(this.getSnapshot(), {
      songId: this.songId, difficultyId: this.difficultyId,
      songTitle: this.beatmap.title, difficultyName: this.beatmap.version,
      mods: this.mods, hitEvents: this.hitEvents, recorder: this.recorder,
    });
  }
}
