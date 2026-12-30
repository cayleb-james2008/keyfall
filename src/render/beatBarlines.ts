import type { Graphics } from 'pixi.js';
import type { TimingPoint } from '../types/beatmap';
import { KAIROS_INK } from './colorUtils';

interface RedSection {
  startMs: number;
  endMs: number;
  beatLengthMs: number;
  meter: number;
}

const MAX_BARLINES_PER_FRAME = 160;

export class BeatBarlines {
  private lastTimingRef: readonly TimingPoint[] | undefined;
  private lastBpm: number | undefined;
  private sections: RedSection[] = [];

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
    g: Graphics,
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
    if (secs.length === 0 || pxPerMs <= 0.001) return;

    const dir = upscroll ? 1 : -1;
    const spanPx = Math.max(200, clipMaxY - clipMinY);
    const minTimeMs = songTimeMs - 300;
    const maxForwardMs = Math.min(14000, Math.max(2400, ((spanPx + 160) / pxPerMs) * 2.2));
    const maxTimeMs = songTimeMs + maxForwardMs;

    let drawn = 0;
    for (let s = 0; s < secs.length && drawn < MAX_BARLINES_PER_FRAME; s++) {
      const sec = secs[s];
      if (sec.endMs < minTimeMs) continue;
      if (sec.startMs > maxTimeMs) break;

      const secMin = s === 0 ? minTimeMs : Math.max(sec.startMs, minTimeMs);
      const secMax = Math.min(sec.endMs - 0.5, maxTimeMs);
      if (secMax < secMin) continue;

      const firstBeat = Math.ceil((secMin - sec.startMs) / sec.beatLengthMs);
      const lastBeat = Math.floor((secMax - sec.startMs) / sec.beatLengthMs);
      const meter = sec.meter;

      for (let b = firstBeat; b <= lastBeat && drawn < MAX_BARLINES_PER_FRAME; b++) {
        const beatTimeMs = sec.startMs + b * sec.beatLengthMs;
        const delta = (scrollPosFn(beatTimeMs) - nowPos) * pxPerMs;
        const y = receptorY + dir * delta;
        if (y < clipMinY || y > clipMaxY) continue;

        const isDownbeat = ((b % meter) + meter) % meter === 0;
        const py = Math.round(y) + 0.5;
        if (isDownbeat) {
          g.moveTo(stageX + 1, py).lineTo(stageX + stageW - 1, py).stroke({
            width: 1.5,
            color: KAIROS_INK,
            alpha: 0.32,
          });
          // Crisp internal calibration ticks hugging left/right side rails on downbeats.
          g.moveTo(stageX + 1, py).lineTo(stageX + 9, py).stroke({
            width: 1.5,
            color: KAIROS_INK,
            alpha: 0.62,
          });
          g.moveTo(stageX + stageW - 9, py).lineTo(stageX + stageW - 1, py).stroke({
            width: 1.5,
            color: KAIROS_INK,
            alpha: 0.62,
          });
        } else {
          g.moveTo(stageX + 1, py).lineTo(stageX + stageW - 1, py).stroke({
            width: 1,
            color: KAIROS_INK,
            alpha: 0.13,
          });
        }
        drawn++;
      }
    }
  }
}
