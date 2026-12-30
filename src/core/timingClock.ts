import type { TimingPoint } from '../types/beatmap';

interface SvSegment {
  startMs: number;
  endMs: number;
  sv: number;
  startPos: number;
}

/**
 * Piecewise-linear scroll velocity integral.
 * Converts song time (ms) -> monotonic visual scroll distance so SV changes
 * smoothly alter note speed instead of teleporting notes.
 */
export class SvTimeline {
  private readonly segments: SvSegment[] = [];

  constructor(timingPoints: TimingPoint[]) {
    const sorted = [...timingPoints].sort((a, b) => a.timeMs - b.timeMs);
    let currentSv = 1.0;
    let currentTime = -10000;
    let accumPos = -10000;

    for (const tp of sorted) {
      if (tp.timeMs > currentTime) {
        this.segments.push({
          startMs: currentTime,
          endMs: tp.timeMs,
          sv: currentSv,
          startPos: accumPos,
        });
        accumPos += (tp.timeMs - currentTime) * currentSv;
        currentTime = tp.timeMs;
      }
      currentSv = tp.uninherited ? 1.0 : Math.max(0.1, Math.min(10, tp.sliderVelocity));
    }

    this.segments.push({
      startMs: currentTime,
      endMs: Number.POSITIVE_INFINITY,
      sv: currentSv,
      startPos: accumPos,
    });
  }

  timeToScrollPosition(timeMs: number): number {
    const segs = this.segments;
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segs[mid].startMs <= timeMs) lo = mid;
      else hi = mid - 1;
    }
    const seg = segs[lo];
    return seg.startPos + (timeMs - seg.startMs) * seg.sv;
  }

  distancePx(
    noteTimeMs: number,
    songTimeMs: number,
    pixelsPerSecond: number
  ): number {
    const deltaPos = this.timeToScrollPosition(noteTimeMs) - this.timeToScrollPosition(songTimeMs);
    return (deltaPos / 1000) * pixelsPerSecond;
  }
}

export interface ClockSource {
  currentTimeSec(): number;
  outputLatencySec(): number;
}

/**
 * Audio-hardware-anchored song clock with rate scaling, manual offset (ms),
 * and drift-free pause/resume handling.
 */
export class TimingClock {
  private rate = 1.0;
  private offsetMs = 0;
  private running = false;
  private anchorAudioSec = 0;
  private anchorSongMs = 0;
  private pausedSongMs = 0;
  private readonly source: ClockSource;

  constructor(source?: ClockSource) {
    this.source = source ?? {
      currentTimeSec: () => performance.now() / 1000,
      outputLatencySec: () => 0,
    };
  }

  setRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.0, rate));
    if (this.running) {
      const now = this.rawSongTimeMs();
      this.anchorSongMs = now;
      this.anchorAudioSec = this.effectiveAudioSec();
    }
    this.rate = clamped;
  }

  getRate(): number {
    return this.rate;
  }

  setOffsetMs(offsetMs: number): void {
    this.offsetMs = Math.max(-250, Math.min(250, offsetMs));
  }

  getOffsetMs(): number {
    return this.offsetMs;
  }

  start(startSongMs = 0): void {
    this.anchorSongMs = startSongMs;
    this.pausedSongMs = startSongMs;
    this.anchorAudioSec = this.effectiveAudioSec();
    this.running = true;
  }

  pause(): void {
    if (!this.running) return;
    this.pausedSongMs = this.rawSongTimeMs();
    this.running = false;
  }

  resume(): void {
    if (this.running) return;
    this.anchorSongMs = this.pausedSongMs;
    this.anchorAudioSec = this.effectiveAudioSec();
    this.running = true;
  }

  seek(songMs: number): void {
    this.pausedSongMs = songMs;
    this.anchorSongMs = songMs;
    this.anchorAudioSec = this.effectiveAudioSec();
  }

  syncToAudioTime(songMs: number, maxDriftMs = 12): void {
    if (!this.running) return;
    const drift = songMs - this.rawSongTimeMs();
    if (Math.abs(drift) > maxDriftMs) {
      this.anchorSongMs = songMs;
      this.anchorAudioSec = this.effectiveAudioSec();
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  nowMs(): number {
    return this.rawSongTimeMs() - this.offsetMs;
  }

  private rawSongTimeMs(): number {
    if (!this.running) return this.pausedSongMs;
    const elapsedSec = Math.max(0, this.effectiveAudioSec() - this.anchorAudioSec);
    return this.anchorSongMs + elapsedSec * 1000 * this.rate;
  }

  private effectiveAudioSec(): number {
    return this.source.currentTimeSec() - this.source.outputLatencySec();
  }
}

export function scrollSpeedToPixelsPerSecond(scrollSpeed: number, viewportHeight = 720): number {
  const clamped = Math.max(10, Math.min(40, scrollSpeed));
  const scale = viewportHeight / 720;
  // Scroll speed 24 ~= 840 px/s at 720p (~857ms travel across full height).
  return clamped * 35 * scale;
}
