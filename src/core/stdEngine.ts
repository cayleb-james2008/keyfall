import type { ModFlags, ParsedBeatmap, StdObject, StdSlider, StdSpinner, Vec2 } from '../types/beatmap';
import type { GameResult, GameSnapshot, HitEvent, JudgmentCounts, JudgmentType } from '../types/replay';
import { ReplayRecorder } from './replayCodec';
import {
  buildGameResult,
  buildGameSnapshot,
  emptyJudgments,
  hpDeltaForJudgment,
} from './scoring';
import {
  flipStdObjectVertical,
  judgeStdOffset,
  sliderBallAtTime,
  stdCircleRadius,
  stdFadeInMs,
  stdPreemptMs,
  stdWindowsForOd,
  type StdCallbacks,
  type StdObjectState,
  type StdWindows,
} from './stdMath';

export { stdCircleRadius, stdFadeInMs, stdPreemptMs, stdWindowsForOd };
export type { StdCallbacks, StdObjectState, StdWindows };

export class StdEngine {
  readonly beatmap: ParsedBeatmap;
  readonly mods: ModFlags;
  readonly objects: StdObjectState[];
  readonly radiusPx: number;
  readonly preemptMs: number;
  readonly fadeInMs: number;
  readonly windows: { w300: number; w100: number; w50: number; miss: number };
  readonly recorder = new ReplayRecorder();

  cursor: Vec2 = { x: 256, y: 192 };
  pointerDown = false;
  private judgments: JudgmentCounts = emptyJudgments();
  private hitEvents: HitEvent[] = [];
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
  private callbacks: StdCallbacks;
  private activeClicks = new Set<string>();
  private prevTickMs = 0;

  constructor(
    beatmap: ParsedBeatmap,
    mods: ModFlags,
    opts?: { songId?: string; difficultyId?: string; callbacks?: StdCallbacks }
  ) {
    this.beatmap = beatmap;
    this.mods = { ...mods };
    this.songId = opts?.songId ?? '';
    this.difficultyId = opts?.difficultyId ?? '';
    this.callbacks = opts?.callbacks ?? {};

    const cs = mods.hardRock ? Math.min(10, beatmap.cs * 1.3) : mods.easy ? beatmap.cs * 0.5 : beatmap.cs;
    const ar = mods.hardRock ? Math.min(10, beatmap.ar * 1.4) : mods.easy ? beatmap.ar * 0.5 : beatmap.ar;
    const od = mods.hardRock ? Math.min(10, beatmap.od * 1.4) : mods.easy ? beatmap.od * 0.5 : beatmap.od;

    this.radiusPx = stdCircleRadius(cs);
    this.preemptMs = stdPreemptMs(ar);
    this.fadeInMs = stdFadeInMs(ar);
    this.windows = stdWindowsForOd(od);

    this.objects = beatmap.stdObjects.map((raw) => {
      const obj = mods.hardRock ? flipStdObjectVertical(raw) : raw;
      const durSec = obj.kind === 'spinner' ? Math.max(0.5, (obj.endTimeMs - obj.timeMs) / 1000) : 1;
      const requiredRad = obj.kind === 'spinner' ? Math.max(Math.PI * 4, durSec * Math.PI * 5) : 0;
      return {
        obj,
        state: 'pending',
        ticksHit: 0,
        ticksMissed: 0,
        spinnerRotationRad: 0,
        spinnerRequiredRad: requiredRad,
        spinnerRpm: 0,
        lastAngleRad: null,
      };
    });
  }

  getSliderBallPosition(slider: StdSlider, nowMs: number): Vec2 {
    return sliderBallAtTime(slider, nowMs);
  }

  update(nowMs: number): void {
    const dtSec = Math.max(0.001, (nowMs - this.prevTickMs) / 1000);
    this.prevTickMs = nowMs;
    this.songTimeMs = nowMs;

    if (this.mods.auto) {
      this.runAutoPlay(nowMs, dtSec);
    }

    for (const os of this.objects) {
      const { obj } = os;
      if (obj.kind === 'circle') {
        if (os.state === 'pending' && nowMs - obj.timeMs > this.windows.miss) {
          os.state = 'missed';
          this.registerHit(obj, 'MISS', nowMs - obj.timeMs, nowMs);
        }
      } else if (obj.kind === 'slider') {
        if (os.state === 'pending' && nowMs - obj.timeMs > this.windows.miss) {
          os.state = 'active';
          os.headHit = false;
        }
        if (os.state === 'active' && nowMs >= obj.timeMs && nowMs <= obj.endTimeMs) {
          const ball = this.getSliderBallPosition(obj, nowMs);
          const dist = Math.hypot(this.cursor.x - ball.x, this.cursor.y - ball.y);
          os.tracking = (this.pointerDown || this.mods.relax || this.mods.auto) && dist <= this.radiusPx * 2.2;
        }
        if (os.state === 'active' && nowMs > obj.endTimeMs) {
          os.state = os.headHit ? 'hit' : 'missed';
          this.registerHit(obj, os.headHit ? '300' : 'MISS', 0, nowMs);
        }
      } else {
        this.updateSpinner(os, nowMs, dtSec);
      }
    }
  }

  private updateSpinner(os: StdObjectState, nowMs: number, dtSec: number): void {
    const sp = os.obj as StdSpinner;
    if (os.state === 'pending' && nowMs >= sp.timeMs) {
      os.state = 'active';
    }
    if (os.state === 'active' && nowMs <= sp.endTimeMs) {
      const dx = this.cursor.x - 256;
      const dy = this.cursor.y - 192;
      const ang = Math.atan2(dy, dx);
      if (this.pointerDown || this.mods.relax || this.mods.auto) {
        if (os.lastAngleRad !== null) {
          let delta = ang - os.lastAngleRad;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          const absD = Math.abs(delta);
          os.spinnerRotationRad += absD;
          os.spinnerRpm = Math.min(477, Math.round((absD / (Math.PI * 2) / dtSec) * 60));
        }
      } else {
        os.spinnerRpm = Math.max(0, os.spinnerRpm - 20);
      }
      os.lastAngleRad = ang;
    }
    if (os.state === 'active' && nowMs > sp.endTimeMs) {
      const ratio = os.spinnerRotationRad / Math.max(1, os.spinnerRequiredRad);
      const j: JudgmentType = ratio >= 0.9 ? '300' : ratio >= 0.6 ? '100' : ratio >= 0.25 ? '50' : 'MISS';
      os.state = j === 'MISS' ? 'missed' : 'hit';
      this.registerHit(sp, j, 0, nowMs);
    }
  }

  handlePointerMove(x: number, y: number, nowMs: number, fromReplay = false): void {
    this.cursor = { x: Math.max(0, Math.min(512, x)), y: Math.max(0, Math.min(384, y)) };
    if (!fromReplay) {
      this.recorder.record({ timeMs: nowMs, type: 'pointermove', x: this.cursor.x, y: this.cursor.y });
    }
  }

  handleClickDown(id: string, nowMs: number, fromReplay = false): JudgmentType | null {
    this.activeClicks.add(id);
    this.pointerDown = true;
    if (!fromReplay) {
      this.recorder.record({ timeMs: nowMs, type: 'pointerdown', key: id, x: this.cursor.x, y: this.cursor.y });
    }
    for (const os of this.objects) {
      if (os.state !== 'pending' || os.obj.kind === 'spinner') continue;
      const err = nowMs - os.obj.timeMs;
      if (Math.abs(err) > this.windows.miss) continue;
      const dist = Math.hypot(this.cursor.x - os.obj.x, this.cursor.y - os.obj.y);
      if (dist <= this.radiusPx * 1.15) {
        const j = judgeStdOffset(Math.abs(err), this.windows);
        if (os.obj.kind === 'circle') {
          os.state = j === 'MISS' ? 'missed' : 'hit';
          this.registerHit(os.obj, j, err, nowMs);
        } else {
          os.state = 'active';
          os.headHit = j !== 'MISS';
          os.tracking = os.headHit;
          this.callbacks.onObjectHit?.(os.obj, j);
        }
        return j;
      }
    }
    return null;
  }

  handleClickUp(id: string, nowMs: number, fromReplay = false): void {
    this.activeClicks.delete(id);
    this.pointerDown = this.activeClicks.size > 0;
    if (!fromReplay) {
      this.recorder.record({ timeMs: nowMs, type: 'pointerup', key: id, x: this.cursor.x, y: this.cursor.y });
    }
  }

  private runAutoPlay(nowMs: number, _dtSec: number): void {
    const activeSlider = this.objects.find(
      (o) => o.obj.kind === 'slider' && nowMs >= o.obj.timeMs && nowMs <= o.obj.endTimeMs
    );
    if (activeSlider && activeSlider.obj.kind === 'slider') {
      this.cursor = this.getSliderBallPosition(activeSlider.obj, nowMs);
      this.pointerDown = true;
      if (activeSlider.state === 'pending') {
        activeSlider.state = 'active';
        activeSlider.headHit = true;
        activeSlider.tracking = true;
      }
      return;
    }

    const activeSpinner = this.objects.find(
      (o) => o.obj.kind === 'spinner' && nowMs >= o.obj.timeMs && nowMs <= o.obj.endTimeMs
    );
    if (activeSpinner) {
      const ang = (nowMs - activeSpinner.obj.timeMs) * 0.025;
      this.cursor = { x: 256 + Math.cos(ang) * 90, y: 192 + Math.sin(ang) * 90 };
      this.pointerDown = true;
      return;
    }

    const next = this.objects.find((o) => o.state === 'pending');
    if (next) {
      const alpha = Math.min(1, Math.max(0.08, 1 - Math.max(0, next.obj.timeMs - nowMs) / 400));
      this.cursor = {
        x: this.cursor.x + (next.obj.x - this.cursor.x) * alpha,
        y: this.cursor.y + (next.obj.y - this.cursor.y) * alpha,
      };
      if (next.obj.kind === 'circle' && nowMs >= next.obj.timeMs) {
        this.cursor = { x: next.obj.x, y: next.obj.y };
        next.state = 'hit';
        this.registerHit(next.obj, '300', 0, next.obj.timeMs);
      }
    }
    this.pointerDown = false;
  }

  private registerHit(obj: StdObject, judgment: JudgmentType, errorMs: number, hitTimeMs: number): void {
    this.judgments[judgment] += 1;
    const ev: HitEvent = { noteId: obj.id, lane: -1, targetTimeMs: obj.timeMs, hitTimeMs, errorMs, judgment };
    this.hitEvents.push(ev);
    this.lastJudgment = judgment;
    this.lastErrorMs = judgment === 'MISS' ? null : errorMs;
    this.lastJudgmentTimeMs = hitTimeMs;

    if (judgment === 'MISS') {
      if (this.combo > 0) this.callbacks.onComboBreak?.();
      this.combo = 0;
    } else {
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

  getSnapshot(): GameSnapshot {
    return buildGameSnapshot({
      mode: 'std', songTimeMs: this.songTimeMs, lengthMs: this.beatmap.lengthMs,
      totalPossibleCombo: this.objects.length, combo: this.combo, maxCombo: this.maxCombo,
      hp: this.hp, failed: this.failed, kps: 0,
      lanePressed: [this.activeClicks.has('KeyZ') || this.activeClicks.has('KeyD'), this.activeClicks.has('KeyX') || this.activeClicks.has('KeyF'), false, false],
      lanePressCounts: [0, 0, 0, 0], judgments: this.judgments, hitEvents: this.hitEvents,
      lastJudgment: this.lastJudgment, lastErrorMs: this.lastErrorMs,
      lastJudgmentTimeMs: this.lastJudgmentTimeMs, mods: this.mods,
    });
  }

  isFinished(nowMs: number): boolean {
    if (this.failed && !this.mods.noFail) return true;
    return this.objects.every((o) => o.state === 'hit' || o.state === 'missed') && nowMs >= this.beatmap.lengthMs + 400;
  }

  buildResult(): GameResult {
    return buildGameResult(this.getSnapshot(), {
      songId: this.songId, difficultyId: this.difficultyId,
      songTitle: this.beatmap.title, difficultyName: this.beatmap.version,
      mods: this.mods, hitEvents: this.hitEvents, recorder: this.recorder,
    });
  }
}
