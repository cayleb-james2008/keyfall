import type { ModFlags, ParsedBeatmap } from '../types/beatmap';
import type { GameResult, GameSnapshot, HitEvent, JudgmentCounts, JudgmentType } from '../types/replay';
import { ReplayRecorder } from './replayCodec';
import {
  TimingStatsAccumulator, buildGameResult, computeGrade, computeManiaAccuracy,
  computeScoreV2, effectiveRate, emptyJudgments, hpDeltaForJudgment, seededShuffle,
} from './scoring';
import {
  DEFAULT_KEYBINDS, judgeManiaOffset, maniaWindowsForOd,
  type ManiaCallbacks, type ManiaNoteState, type ManiaWindows,
} from './maniaWindows';

export { DEFAULT_KEYBINDS, judgeManiaOffset, maniaWindowsForOd };
export type { ManiaCallbacks, ManiaNoteState, ManiaWindows };

const RECENT_ERRORS_MAX = 48;

export class ManiaEngine {
  readonly beatmap: ParsedBeatmap; readonly mods: ModFlags; readonly windows: ManiaWindows;
  readonly notes: ManiaNoteState[]; readonly totalJudgments: number; readonly recorder = new ReplayRecorder();

  private callbacks: ManiaCallbacks; private judgments: JudgmentCounts = emptyJudgments();
  private hitEvents: HitEvent[] = []; private recentErrors: HitEvent[] = [];
  private timingStats = new TimingStatsAccumulator();
  private recentPresses: number[] = []; private kpsHead = 0;
  private lanePressed: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  private lanePressCounts: [number, number, number, number] = [0, 0, 0, 0];
  private autoReleaseAt: [number, number, number, number] = [-1, -1, -1, -1];
  private holdingByLane: [ManiaNoteState | null, ManiaNoteState | null, ManiaNoteState | null, ManiaNoteState | null] = [null, null, null, null];
  private scanStart = 0; private autoCursor = 0; private renderStart = 0;
  private resolvedCount = 0; private totalJudged = 0;
  private combo = 0; private maxCombo = 0; private hp = 100; private failed = false;
  private lastJudgment: JudgmentType | null = null; private lastErrorMs: number | null = null;
  private lastJudgmentTimeMs = -9999; private songTimeMs = 0;
  private songId: string; private difficultyId: string; private randomSeed: number;
  private readonly fastSnap: GameSnapshot;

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
    const lanePerm = this.mods.random ? seededShuffle(this.randomSeed) : this.mods.mirror ? [3, 2, 1, 0] : [0, 1, 2, 3];
    this.notes = beatmap.maniaNotes
      .map((n) => ({ note: { ...n, lane: lanePerm[Math.max(0, Math.min(3, n.lane))] }, state: 'pending' as const }))
      .sort((a, b) => a.note.timeMs - b.note.timeMs || a.note.lane - b.note.lane);
    this.totalJudgments = this.notes.reduce(
      (sum, ns) => sum + (ns.note.endTimeMs !== null && ns.note.endTimeMs > ns.note.timeMs ? 2 : 1), 0
    );
    this.fastSnap = {
      phase: 'playing', mode: 'mania', songTimeMs: 0, lengthMs: Math.max(1, beatmap.lengthMs),
      progress: 0, score: 0, accuracy: 100, grade: 'SS', combo: 0, maxCombo: 0,
      hp: 100, failed: false, kps: 0, lanePressed: this.lanePressed, lanePressCounts: this.lanePressCounts,
      judgments: this.judgments, lastJudgment: null, lastErrorMs: null, lastJudgmentTimeMs: -9999,
      recentErrors: this.recentErrors, unstableRate: 0, meanErrorMs: 0, rate: effectiveRate(this.mods), mods: this.mods,
    };
  }

  getActiveNotes(): ManiaNoteState[] { return this.notes; }
  getRenderStartIndex(): number { return this.renderStart; }

  getUpcomingNotes(nowMs: number, windowMs = 2000): Array<{ lane: number; timeMs: number; endTimeMs: number | null }> {
    const out: Array<{ lane: number; timeMs: number; endTimeMs: number | null }> = [];
    const minT = nowMs - 50;
    const maxT = nowMs + windowMs;
    for (let i = this.scanStart, n = this.notes.length; i < n; i++) {
      const ns = this.notes[i];
      if (ns.note.timeMs > maxT) break;
      if (ns.state === 'pending' && ns.note.timeMs >= minT) {
        out.push({ lane: ns.note.lane, timeMs: ns.note.timeMs, endTimeMs: ns.note.endTimeMs });
      }
    }
    return out;
  }

  update(nowMs: number): void {
    this.songTimeMs = nowMs;
    this.pruneKps(nowMs);
    if (this.mods.auto) this.runAutoPlay(nowMs);
    for (let lane = 0; lane < 4; lane++) {
      const held = this.holdingByLane[lane];
      if (held && held.note.endTimeMs !== null && nowMs - held.note.endTimeMs > this.windows.miss) {
        this.holdingByLane[lane] = null;
        this.resolve(held, 'missed');
        this.registerHit(held, 'MISS', nowMs - held.note.endTimeMs, nowMs, true);
      }
    }
    for (let i = this.scanStart, n = this.notes.length; i < n; i++) {
      const ns = this.notes[i];
      if (ns.state !== 'pending') continue;
      if (nowMs - ns.note.timeMs <= this.windows.miss) break;
      this.resolve(ns, 'missed');
      this.registerHit(ns, 'MISS', nowMs - ns.note.timeMs, nowMs, false);
      if (ns.note.endTimeMs !== null && ns.note.endTimeMs > ns.note.timeMs) this.registerHit(ns, 'MISS', 0, nowMs, true);
    }
    this.advanceCursors();
  }

  handleLaneDown(lane: number, nowMs: number, fromReplay = false): JudgmentType | null {
    if (lane < 0 || lane > 3 || this.lanePressed[lane]) return null;
    this.songTimeMs = nowMs;
    this.lanePressed[lane] = true;
    this.lanePressCounts[lane] += 1;
    this.recentPresses.push(nowMs);
    if (!fromReplay) this.recorder.record({ timeMs: nowMs, type: 'keydown', lane });
    const candidate = this.findClosestPending(lane, nowMs);
    if (!candidate) return null;
    const errorMs = nowMs - candidate.note.timeMs;
    const judgment = judgeManiaOffset(Math.abs(errorMs), this.windows);
    if (candidate.note.endTimeMs !== null && candidate.note.endTimeMs > candidate.note.timeMs) {
      if (judgment === 'MISS') {
        this.resolve(candidate, 'missed');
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
      this.resolve(candidate, judgment === 'MISS' ? 'missed' : 'hit');
      this.registerHit(candidate, judgment, errorMs, nowMs, false);
      if (judgment !== 'MISS') this.callbacks.onNoteHit?.(candidate.note, judgment);
    }
    this.advanceCursors();
    return judgment;
  }

  handleLaneUp(lane: number, nowMs: number, fromReplay = false): JudgmentType | null {
    if (lane < 0 || lane > 3 || !this.lanePressed[lane]) return null;
    this.songTimeMs = nowMs;
    this.lanePressed[lane] = false;
    if (!fromReplay) this.recorder.record({ timeMs: nowMs, type: 'keyup', lane });
    const held = this.holdingByLane[lane];
    if (!held || held.note.endTimeMs === null) return null;
    this.holdingByLane[lane] = null;
    const errorMs = nowMs - held.note.endTimeMs;
    const tailJudgment = judgeManiaOffset(Math.abs(errorMs) / 1.2, this.windows); // 1.2x forgiving LN release window
    const isDrop = errorMs < -this.windows.w50 * 1.2;
    if (tailJudgment === 'MISS') { held.dropped = isDrop; this.resolve(held, 'missed'); }
    else this.resolve(held, 'hit');
    this.registerHit(held, tailJudgment, errorMs, nowMs, true, isDrop);
    this.advanceCursors();
    return tailJudgment;
  }

  private runAutoPlay(nowMs: number): void {
    for (let lane = 0; lane < 4; lane++) {
      if (this.autoReleaseAt[lane] >= 0 && nowMs >= this.autoReleaseAt[lane]) {
        if (!this.holdingByLane[lane]) this.lanePressed[lane] = false;
        this.autoReleaseAt[lane] = -1;
      }
      const held = this.holdingByLane[lane];
      if (held && held.note.endTimeMs !== null && nowMs >= held.note.endTimeMs) {
        this.handleLaneUp(lane, held.note.endTimeMs, true);
      }
    }
    for (let i = this.autoCursor, n = this.notes.length; i < n; i++) {
      const ns = this.notes[i];
      if (ns.state !== 'pending') continue;
      if (ns.note.timeMs > nowMs) break;
      const lane = ns.note.lane;
      if (this.lanePressed[lane] && !this.holdingByLane[lane]) {
        this.lanePressed[lane] = false;
        this.autoReleaseAt[lane] = -1;
      }
      this.handleLaneDown(lane, ns.note.timeMs, true);
      if (this.holdingByLane[lane] === ns && ns.note.endTimeMs !== null && nowMs >= ns.note.endTimeMs) {
        this.handleLaneUp(lane, ns.note.endTimeMs, true);
        this.autoReleaseAt[lane] = -1;
      } else {
        this.autoReleaseAt[lane] = ns.note.endTimeMs === null || ns.note.endTimeMs <= ns.note.timeMs ? nowMs + 55 : -1;
      }
    }
  }

  private findClosestPending(lane: number, nowMs: number): ManiaNoteState | null {
    let best: ManiaNoteState | null = null;
    let bestAbs = Number.POSITIVE_INFINITY;
    for (let i = this.scanStart, n = this.notes.length; i < n; i++) {
      const ns = this.notes[i];
      if (ns.state !== 'pending' || ns.note.lane !== lane) continue;
      const diff = ns.note.timeMs - nowMs;
      if (diff > this.windows.miss) break;
      const absDiff = Math.abs(diff);
      if (absDiff <= this.windows.miss && absDiff < bestAbs) { best = ns; bestAbs = absDiff; }
    }
    return best;
  }

  private resolve(ns: ManiaNoteState, finalState: 'hit' | 'missed'): void {
    if (ns.state === 'hit' || ns.state === 'missed') return;
    ns.state = finalState;
    this.resolvedCount += 1;
  }

  private advanceCursors(): void {
    const n = this.notes.length;
    while (this.scanStart < n && (this.notes[this.scanStart].state === 'hit' || this.notes[this.scanStart].state === 'missed')) this.scanStart += 1;
    while (this.autoCursor < n && this.notes[this.autoCursor].state !== 'pending') this.autoCursor += 1;
    this.renderStart = this.scanStart;
  }

  private registerHit(
    ns: ManiaNoteState, judgment: JudgmentType, errorMs: number,
    hitTimeMs: number, isHoldTail: boolean, isHoldDrop = false
  ): void {
    this.judgments[judgment] += 1;
    this.totalJudged += 1;
    if (judgment !== 'MISS') this.timingStats.push(errorMs);
    const ev: HitEvent = {
      noteId: ns.note.id, lane: ns.note.lane,
      targetTimeMs: isHoldTail && ns.note.endTimeMs !== null ? ns.note.endTimeMs : ns.note.timeMs,
      hitTimeMs, errorMs, judgment, isHoldTail, isHoldDrop,
    };
    this.hitEvents.push(ev);
    if (this.recentErrors.length < RECENT_ERRORS_MAX) this.recentErrors.push(ev);
    else { this.recentErrors.copyWithin(0, 1); this.recentErrors[RECENT_ERRORS_MAX - 1] = ev; }
    this.lastJudgment = judgment;
    this.lastErrorMs = judgment === 'MISS' ? null : errorMs;
    this.lastJudgmentTimeMs = hitTimeMs;
    if (judgment === 'MISS') {
      if (this.combo > 0) this.callbacks.onComboBreak?.();
      this.combo = 0;
      if (this.mods.suddenDeath && !this.mods.noFail && !this.mods.auto) this.failed = true;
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
    while (this.kpsHead < this.recentPresses.length && this.recentPresses[this.kpsHead] < cutoff) this.kpsHead += 1;
    if (this.kpsHead > 64 && this.kpsHead * 2 >= this.recentPresses.length) {
      this.recentPresses.splice(0, this.kpsHead);
      this.kpsHead = 0;
    }
  }

  getFastSnapshot(): GameSnapshot {
    const accuracy = computeManiaAccuracy(this.judgments);
    const s = this.fastSnap;
    s.songTimeMs = this.songTimeMs;
    s.progress = Math.max(0, Math.min(1, this.songTimeMs / s.lengthMs));
    s.score = computeScoreV2(accuracy, this.maxCombo, this.totalJudgments, true, this.totalJudged);
    s.accuracy = accuracy; s.grade = computeGrade(accuracy, this.judgments, true);
    s.combo = this.combo; s.maxCombo = this.maxCombo; s.hp = this.hp; s.failed = this.failed;
    s.kps = this.recentPresses.length - this.kpsHead;
    s.lastJudgment = this.lastJudgment; s.lastErrorMs = this.lastErrorMs;
    s.lastJudgmentTimeMs = this.lastJudgmentTimeMs;
    s.unstableRate = this.timingStats.getUnstableRate();
    s.meanErrorMs = this.timingStats.getMeanErrorMs();
    return s;
  }

  getSnapshot(): GameSnapshot {
    const f = this.getFastSnapshot();
    return {
      ...f,
      lanePressed: [f.lanePressed[0], f.lanePressed[1], f.lanePressed[2], f.lanePressed[3]],
      lanePressCounts: [f.lanePressCounts[0], f.lanePressCounts[1], f.lanePressCounts[2], f.lanePressCounts[3]],
      judgments: { ...f.judgments }, recentErrors: f.recentErrors.slice(), mods: { ...f.mods },
    };
  }

  isFinished(nowMs: number): boolean {
    if (this.failed && !this.mods.noFail) return true;
    return this.resolvedCount >= this.notes.length && nowMs >= this.beatmap.lengthMs + 400;
  }

  buildResult(): GameResult {
    return buildGameResult(this.getSnapshot(), {
      songId: this.songId, difficultyId: this.difficultyId,
      songTitle: this.beatmap.title, difficultyName: this.beatmap.version,
      mods: this.mods, hitEvents: this.hitEvents, recorder: this.recorder,
    });
  }
}
