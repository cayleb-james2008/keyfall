import type { ModFlags, ParsedBeatmap, StdObject, StdSlider, StdSpinner, Vec2 } from '../types/beatmap';
import type { GameResult, GameSnapshot, HitEvent, JudgmentCounts, JudgmentType } from '../types/replay';
import { ReplayRecorder } from './replayCodec';
import {
  TimingStatsAccumulator, buildGameResult, computeGrade, computeScoreV2,
  computeStdAccuracy, effectiveRate, emptyJudgments, hpDeltaForJudgment,
} from './scoring';
import {
  DEFAULT_STD_KEYBINDS, advanceSpinnerRotation, createStdObjectState, judgeSpinnerRatio,
  judgeStdOffset, resolveStdClickSlot, sliderBallAtTime, stdCircleRadius, stdFadeInMs,
  stdObjectHitPos, stdPreemptMs, stdWindowsForOd,
  type StdCallbacks, type StdObjectState, type StdWindows,
} from './stdMath';

export { DEFAULT_STD_KEYBINDS, stdCircleRadius, stdFadeInMs, stdPreemptMs, stdWindowsForOd };
export type { StdCallbacks, StdObjectState, StdWindows };

export interface StdEngineOptions {
  songId?: string; difficultyId?: string; stdKeybinds?: [string, string]; callbacks?: StdCallbacks;
}

export class StdEngine {
  readonly beatmap: ParsedBeatmap; readonly mods: ModFlags; readonly objects: StdObjectState[];
  readonly radiusPx: number; readonly preemptMs: number; readonly fadeInMs: number;
  readonly windows: StdWindows; readonly recorder = new ReplayRecorder();

  cursor: Vec2 = { x: 256, y: 192 };
  pointerDown = false;
  private readonly stdKeybinds: [string, string];
  private readonly totalPossibleCombo: number;
  private judgments: JudgmentCounts = emptyJudgments();
  private hitEvents: HitEvent[] = [];
  private timingStats = new TimingStatsAccumulator();
  private stdPressCounts: [number, number] = [0, 0];
  private recentClicks: number[] = [];
  private scanStart = 0; private resolvedCount = 0; private totalJudged = 0;
  private combo = 0; private maxCombo = 0; private hp = 100; private failed = false;
  private lastJudgment: JudgmentType | null = null; private lastErrorMs: number | null = null;
  private lastJudgmentTimeMs = -9999; private songTimeMs = 0; private prevTickMs = 0;
  private songId: string; private difficultyId: string;
  private callbacks: StdCallbacks;
  private activeClicks = new Set<string>();

  constructor(beatmap: ParsedBeatmap, mods: ModFlags, opts?: StdEngineOptions) {
    this.beatmap = beatmap; this.mods = { ...mods };
    this.songId = opts?.songId ?? ''; this.difficultyId = opts?.difficultyId ?? '';
    this.stdKeybinds = opts?.stdKeybinds ? [opts.stdKeybinds[0], opts.stdKeybinds[1]] : [...DEFAULT_STD_KEYBINDS];
    this.callbacks = opts?.callbacks ?? {};
    const cs = mods.hardRock ? Math.min(10, beatmap.cs * 1.3) : mods.easy ? beatmap.cs * 0.5 : beatmap.cs;
    const ar = mods.hardRock ? Math.min(10, beatmap.ar * 1.4) : mods.easy ? beatmap.ar * 0.5 : beatmap.ar;
    const od = mods.hardRock ? Math.min(10, beatmap.od * 1.4) : mods.easy ? beatmap.od * 0.5 : beatmap.od;
    this.radiusPx = stdCircleRadius(cs);
    this.preemptMs = stdPreemptMs(ar);
    this.fadeInMs = stdFadeInMs(ar);
    this.windows = stdWindowsForOd(od);
    this.objects = beatmap.stdObjects.map((raw) => createStdObjectState(raw, Boolean(mods.hardRock)));
    this.totalPossibleCombo = this.objects.reduce(
      (sum, os) => sum + 1 + (os.obj.kind === 'slider' ? os.obj.tickTimesMs.length : 0), 0
    );
  }

  getSliderBallPosition(slider: StdSlider, nowMs: number): Vec2 { return sliderBallAtTime(slider, nowMs); }

  getActiveSpinnerState(): { rpm: number; progress: number } | null {
    for (let i = this.scanStart, n = this.objects.length; i < n; i++) {
      const os = this.objects[i];
      if (os.obj.kind === 'spinner' && os.state === 'active') {
        return { rpm: os.spinnerRpm, progress: Math.max(0, Math.min(1, os.spinnerRotationRad / Math.max(1, os.spinnerRequiredRad))) };
      }
    }
    return null;
  }

  isTrackingSlider(): boolean {
    for (let i = this.scanStart, n = this.objects.length; i < n; i++) {
      const os = this.objects[i];
      if (os.obj.kind === 'slider' && os.state === 'active' && os.tracking) return true;
    }
    return false;
  }

  update(nowMs: number): void {
    const dtSec = Math.max(0.001, (nowMs - this.prevTickMs) / 1000);
    this.prevTickMs = nowMs; this.songTimeMs = nowMs;
    this.pruneKps(nowMs);
    if (this.mods.auto) this.runAutoPlay(nowMs);
    for (let i = this.scanStart, n = this.objects.length; i < n; i++) {
      const os = this.objects[i];
      if (os.state === 'hit' || os.state === 'missed') continue;
      const { obj } = os;
      if (obj.kind === 'circle') {
        if (os.state === 'pending' && nowMs - obj.timeMs > this.windows.miss) {
          this.resolve(os, 'missed');
          this.registerHit(obj, 'MISS', nowMs - obj.timeMs, nowMs);
        }
      } else if (obj.kind === 'slider') this.updateSlider(os, obj, nowMs);
      else this.updateSpinner(os, nowMs, dtSec);
    }
    this.advanceScanStart();
  }

  private resolve(os: StdObjectState, finalState: 'hit' | 'missed'): void {
    if (os.state === 'hit' || os.state === 'missed') return;
    os.state = finalState;
    this.resolvedCount += 1;
  }

  private advanceScanStart(): void {
    const n = this.objects.length;
    while (this.scanStart < n) {
      const s = this.objects[this.scanStart].state;
      if (s === 'hit' || s === 'missed') this.scanStart += 1;
      else break;
    }
  }

  private breakCombo(): void {
    if (this.combo > 0) this.callbacks.onComboBreak?.();
    this.combo = 0;
  }

  private updateSlider(os: StdObjectState, obj: StdSlider, nowMs: number): void {
    if (os.state === 'pending' && nowMs - obj.timeMs > this.windows.miss) {
      os.state = 'active'; os.headHit = false; os.tracking = false; this.breakCombo();
    }
    if (os.state === 'active' && nowMs >= obj.timeMs) {
      const ball = this.getSliderBallPosition(obj, Math.min(nowMs, obj.endTimeMs));
      const dist = Math.hypot(this.cursor.x - ball.x, this.cursor.y - ball.y);
      os.tracking = (this.pointerDown || this.mods.relax || this.mods.auto) && dist <= this.radiusPx * 2.2;
      while (os.nextTickIdx < obj.tickTimesMs.length && nowMs >= obj.tickTimesMs[os.nextTickIdx]) {
        const tickPos = this.getSliderBallPosition(obj, obj.tickTimesMs[os.nextTickIdx]);
        os.nextTickIdx += 1;
        if (os.tracking) {
          os.ticksHit += 1; this.combo += 1;
          if (this.combo > this.maxCombo) this.maxCombo = this.combo;
          this.callbacks.onSliderTick?.(tickPos);
        } else { os.ticksMissed += 1; this.breakCombo(); }
      }
    }
    if (os.state === 'active' && nowMs > obj.endTimeMs) {
      const j: JudgmentType = os.headHit && os.ticksMissed === 0 ? '300' : os.headHit || os.ticksHit > 0 ? '100' : 'MISS';
      this.resolve(os, j === 'MISS' ? 'missed' : 'hit');
      os.tracking = false;
      this.registerHit(obj, j, 0, nowMs);
    }
  }

  private updateSpinner(os: StdObjectState, nowMs: number, dtSec: number): void {
    const sp = os.obj as StdSpinner;
    if (os.state === 'pending' && nowMs >= sp.timeMs) os.state = 'active';
    if (os.state === 'active' && nowMs <= sp.endTimeMs) {
      const active = this.pointerDown || this.mods.relax || this.mods.auto;
      if (advanceSpinnerRotation(os, this.cursor, active, dtSec)) this.callbacks.onSpinnerComplete?.();
    }
    if (os.state === 'active' && nowMs > sp.endTimeMs) {
      const j = judgeSpinnerRatio(os.spinnerRotationRad / Math.max(1, os.spinnerRequiredRad));
      this.resolve(os, j === 'MISS' ? 'missed' : 'hit');
      this.registerHit(sp, j, 0, nowMs);
    }
  }

  handlePointerMove(x: number, y: number, nowMs: number, fromReplay = false): void {
    this.cursor = { x: Math.max(0, Math.min(512, x)), y: Math.max(0, Math.min(384, y)) };
    if (!fromReplay) this.recorder.record({ timeMs: nowMs, type: 'pointermove', x: this.cursor.x, y: this.cursor.y });
  }

  handleClickDown(id: string, nowMs: number, fromReplay = false): JudgmentType | null {
    const wasDown = this.activeClicks.has(id);
    this.activeClicks.add(id); this.pointerDown = true; this.songTimeMs = nowMs;
    if (!wasDown) {
      const slot = resolveStdClickSlot(id, this.stdKeybinds);
      if (slot !== null) this.stdPressCounts[slot] += 1;
      this.recentClicks.push(nowMs); this.pruneKps(nowMs);
    }
    if (!fromReplay) this.recorder.record({ timeMs: nowMs, type: 'pointerdown', key: id, x: this.cursor.x, y: this.cursor.y });
    for (let i = this.scanStart, n = this.objects.length; i < n; i++) {
      const os = this.objects[i];
      if (os.state !== 'pending' || os.obj.kind === 'spinner') continue;
      const err = nowMs - os.obj.timeMs;
      if (Math.abs(err) > this.windows.miss) continue;
      if (Math.hypot(this.cursor.x - os.obj.x, this.cursor.y - os.obj.y) <= this.radiusPx * 1.15) {
        const j = judgeStdOffset(Math.abs(err), this.windows);
        if (os.obj.kind === 'circle') {
          this.resolve(os, j === 'MISS' ? 'missed' : 'hit');
          this.registerHit(os.obj, j, err, nowMs);
          this.advanceScanStart();
        } else {
          os.state = 'active'; os.headHit = j !== 'MISS'; os.tracking = os.headHit;
          if (!os.headHit) this.breakCombo();
          this.callbacks.onObjectHit?.(os.obj, j);
        }
        return j;
      }
    }
    return null;
  }

  handleClickUp(id: string, nowMs: number, fromReplay = false): void {
    this.activeClicks.delete(id); this.pointerDown = this.activeClicks.size > 0;
    if (!fromReplay) this.recorder.record({ timeMs: nowMs, type: 'pointerup', key: id, x: this.cursor.x, y: this.cursor.y });
  }

  private runAutoPlay(nowMs: number): void {
    let nextPending: StdObjectState | null = null;
    for (let i = this.scanStart, n = this.objects.length; i < n; i++) {
      const o = this.objects[i];
      if (o.state === 'hit' || o.state === 'missed') continue;
      if (o.obj.kind === 'slider' && nowMs >= o.obj.timeMs && nowMs <= o.obj.endTimeMs) {
        this.cursor = this.getSliderBallPosition(o.obj, nowMs); this.pointerDown = true;
        if (o.state === 'pending') { o.state = 'active'; o.headHit = true; o.tracking = true; this.callbacks.onObjectHit?.(o.obj, '300'); }
        return;
      }
      if (o.obj.kind === 'spinner' && nowMs >= o.obj.timeMs && nowMs <= o.obj.endTimeMs) {
        const ang = (nowMs - o.obj.timeMs) * 0.025;
        this.cursor = { x: 256 + Math.cos(ang) * 90, y: 192 + Math.sin(ang) * 90 }; this.pointerDown = true;
        return;
      }
      if (!nextPending && o.state === 'pending') nextPending = o;
    }
    if (nextPending) {
      const alpha = Math.min(1, Math.max(0.08, 1 - Math.max(0, nextPending.obj.timeMs - nowMs) / 400));
      this.cursor = { x: this.cursor.x + (nextPending.obj.x - this.cursor.x) * alpha, y: this.cursor.y + (nextPending.obj.y - this.cursor.y) * alpha };
      if (nextPending.obj.kind === 'circle' && nowMs >= nextPending.obj.timeMs) {
        this.cursor = { x: nextPending.obj.x, y: nextPending.obj.y };
        this.resolve(nextPending, 'hit');
        this.registerHit(nextPending.obj, '300', 0, nextPending.obj.timeMs);
      }
    }
    this.pointerDown = false;
  }

  private registerHit(obj: StdObject, judgment: JudgmentType, errorMs: number, hitTimeMs: number): void {
    this.judgments[judgment] += 1; this.totalJudged += 1;
    if (judgment !== 'MISS') this.timingStats.push(errorMs);
    const hitPos = stdObjectHitPos(obj);
    const ev: HitEvent = { noteId: obj.id, lane: -1, targetTimeMs: obj.timeMs, hitTimeMs, errorMs, judgment, x: hitPos.x, y: hitPos.y };
    this.hitEvents.push(ev);
    this.lastJudgment = judgment; this.lastErrorMs = judgment === 'MISS' ? null : errorMs; this.lastJudgmentTimeMs = hitTimeMs;
    if (judgment === 'MISS') this.breakCombo();
    else {
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.callbacks.onObjectHit?.(obj, judgment);
    }
    if (!this.mods.noFail && !this.mods.auto) {
      this.hp = Math.max(0, Math.min(100, this.hp + hpDeltaForJudgment(judgment, this.beatmap.hp)));
      if (this.hp <= 0) this.failed = true;
    }
    this.callbacks.onJudgment?.(ev);
  }

  private pruneKps(nowMs: number): void {
    const cutoff = nowMs - 1000;
    while (this.recentClicks.length > 0 && this.recentClicks[0] < cutoff) this.recentClicks.shift();
  }

  getSnapshot(): GameSnapshot {
    const k0Down = this.activeClicks.has(this.stdKeybinds[0]) || this.activeClicks.has('mouse-0');
    const k1Down = this.activeClicks.has(this.stdKeybinds[1]) || this.activeClicks.has('mouse-1');
    const accuracy = computeStdAccuracy(this.judgments);
    const lengthMs = Math.max(1, this.beatmap.lengthMs);
    return {
      phase: 'playing', mode: 'std', songTimeMs: this.songTimeMs, lengthMs,
      progress: Math.max(0, Math.min(1, this.songTimeMs / lengthMs)),
      score: computeScoreV2(accuracy, this.maxCombo, this.totalPossibleCombo, false, this.totalJudged),
      accuracy, grade: computeGrade(accuracy, this.judgments, false),
      combo: this.combo, maxCombo: this.maxCombo, hp: this.hp, failed: this.failed,
      kps: this.recentClicks.length, lanePressed: [k0Down, k1Down, false, false],
      lanePressCounts: [this.stdPressCounts[0], this.stdPressCounts[1], 0, 0],
      judgments: { ...this.judgments }, lastJudgment: this.lastJudgment,
      lastErrorMs: this.lastErrorMs, lastJudgmentTimeMs: this.lastJudgmentTimeMs,
      recentErrors: this.hitEvents.slice(-48),
      unstableRate: this.timingStats.getUnstableRate(),
      meanErrorMs: this.timingStats.getMeanErrorMs(),
      rate: effectiveRate(this.mods), mods: { ...this.mods },
    };
  }

  isFinished(nowMs: number): boolean {
    if (this.failed && !this.mods.noFail) return true;
    return this.resolvedCount >= this.objects.length && nowMs >= this.beatmap.lengthMs + 400;
  }

  buildResult(): GameResult {
    return buildGameResult(this.getSnapshot(), {
      songId: this.songId, difficultyId: this.difficultyId,
      songTitle: this.beatmap.title, difficultyName: this.beatmap.version,
      mods: this.mods, hitEvents: this.hitEvents, recorder: this.recorder,
    });
  }
}
