import { Container, Sprite, Texture } from 'pixi.js';
import type { TimingPoint } from '../types/beatmap';
import { KF_INK } from './colorUtils';

interface RedSection {
  startMs: number;
  endMs: number;
  beatLengthMs: number;
  meter: number;
}

const BARLINE_POOL_SIZE = 32;

/**
 * Zero-GC sprite-pooled beat barlines. Uses 32 pre-allocated `Sprite(Texture.WHITE)` instances
 * so every frame updates transform/alpha with ZERO `Graphics.clear()` or geometry rebuilds.
 */
export class BeatBarlines {
  public readonly container = new Container();
  private readonly pool: Sprite[] = [];
  private lastTimingRef: readonly TimingPoint[] | undefined;
  private lastBpm: number | undefined;
  private sections: RedSection[] = [];

  constructor() {
    this.container.eventMode = 'none';
    for (let i = 0; i < BARLINE_POOL_SIZE; i++) {
      const sp = new Sprite(Texture.WHITE);
      sp.tint = KF_INK;
      sp.visible = false;
      this.pool.push(sp);
      this.container.addChild(sp);
    }
  }

  syncTiming(timingPoints?: readonly TimingPoint[], bpm?: number): void {
    if (timingPoints === this.lastTimingRef && bpm === this.lastBpm) return;
    this.lastTimingRef = timingPoints;
    this.lastBpm = bpm;
    this.sections.length = 0;

    if (timingPoints && timingPoints.length > 0) {
      const reds: TimingPoint[] = [];
      for (let i = 0; i < timingPoints.length; i++) {
        const tp = timingPoints[i];
        if (tp.uninherited && Number.isFinite(tp.beatLengthMs) && tp.beatLengthMs > 10 && tp.beatLengthMs < 10000) {
          reds.push(tp);
        }
      }
      reds.sort((a, b) => a.timeMs - b.timeMs);
      for (let i = 0; i < reds.length; i++) {
        const cur = reds[i];
        const nextStart = i + 1 < reds.length ? reds[i + 1].timeMs : Number.POSITIVE_INFINITY;
        if (nextStart <= cur.timeMs + 1) continue;
        this.sections.push({
          startMs: cur.timeMs,
          endMs: nextStart,
          beatLengthMs: cur.beatLengthMs,
          meter: Math.max(1, Math.min(16, Math.round(cur.meter || 4))),
        });
      }
    }

    if (this.sections.length === 0 && bpm !== undefined && Number.isFinite(bpm) && bpm > 10 && bpm < 1000) {
      this.sections.push({
        startMs: 0,
        endMs: Number.POSITIVE_INFINITY,
        beatLengthMs: 60000 / bpm,
        meter: 4,
      });
    }
  }

  draw(
    songTimeMs: number,
    scrollPosFn: (timeMs: number) => number,
    nowPos: number,
    pxPerMs: number,
    stageX: number,
    stageW: number,
    receptorY: number,
    clipMinY: number,
    clipMaxY: number,
    upscroll: boolean,
  ): void {
    const secs = this.sections;
    const pool = this.pool;
    for (let i = 0; i < pool.length; i++) pool[i].visible = false;
    if (secs.length === 0 || pxPerMs <= 0.001) return;

    const dir = upscroll ? 1 : -1;
    const spanPx = Math.max(200, clipMaxY - clipMinY);
    const minTimeMs = songTimeMs - 300;
    const maxForwardMs = Math.min(14000, Math.max(2400, ((spanPx + 160) / pxPerMs) * 2.2));
    const maxTimeMs = songTimeMs + maxForwardMs;
    const lineW = Math.max(1, stageW - 2);
    const lineX = stageX + 1;

    let drawn = 0;
    for (let s = 0; s < secs.length && drawn < BARLINE_POOL_SIZE; s++) {
      const sec = secs[s];
      if (sec.endMs < minTimeMs) continue;
      if (sec.startMs > maxTimeMs) break;

      const secMin = s === 0 ? minTimeMs : Math.max(sec.startMs, minTimeMs);
      const secMax = Math.min(sec.endMs - 0.5, maxTimeMs);
      if (secMax < secMin) continue;

      const firstBeat = Math.ceil((secMin - sec.startMs) / sec.beatLengthMs);
      const lastBeat = Math.floor((secMax - sec.startMs) / sec.beatLengthMs);
      const meter = sec.meter;

      for (let b = firstBeat; b <= lastBeat && drawn < BARLINE_POOL_SIZE; b++) {
        const beatTimeMs = sec.startMs + b * sec.beatLengthMs;
        const delta = (scrollPosFn(beatTimeMs) - nowPos) * pxPerMs;
        const y = receptorY + dir * delta;
        if (y < clipMinY || y > clipMaxY) continue;

        const isDownbeat = ((b % meter) + meter) % meter === 0;
        const sp = pool[drawn++];
        sp.position.set(lineX, Math.round(y));
        sp.width = lineW;
        sp.height = isDownbeat ? 1.5 : 1;
        sp.alpha = isDownbeat ? 0.28 : 0.1;
        sp.visible = true;
      }
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
