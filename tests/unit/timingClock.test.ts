import { describe, expect, it } from 'vitest';
import { SvTimeline, TimingClock, scrollSpeedToPixelsPerSecond } from '../../src/core/timingClock';
import type { TimingPoint } from '../../src/types/beatmap';

function makeTp(timeMs: number, sv: number, uninherited = false): TimingPoint {
  return {
    timeMs,
    beatLengthMs: uninherited ? 500 : -100 / sv,
    meter: 4,
    sampleSet: 1,
    sampleIndex: 0,
    volume: 100,
    uninherited,
    effects: 0,
    sliderVelocity: uninherited ? 1 : sv,
  };
}

describe('SvTimeline & TimingClock', () => {
  it('integrates piecewise SV continuously with no teleports at boundaries', () => {
    const sv = new SvTimeline([
      makeTp(0, 1.0, true),
      makeTp(1000, 2.0),
      makeTp(2000, 0.5),
    ]);

    const p0 = sv.timeToScrollPosition(0);
    const p1000 = sv.timeToScrollPosition(1000);
    const p2000 = sv.timeToScrollPosition(2000);
    const p3000 = sv.timeToScrollPosition(3000);

    expect(p1000 - p0).toBeCloseTo(1000, 5);
    expect(p2000 - p1000).toBeCloseTo(2000, 5);
    expect(p3000 - p2000).toBeCloseTo(500, 5);

    // Continuity right across boundary
    const justBefore = sv.timeToScrollPosition(999.99);
    const justAfter = sv.timeToScrollPosition(1000.01);
    expect(justAfter - justBefore).toBeLessThan(0.05);
    expect(sv.distancePx(1500, 1000, 1000)).toBeCloseTo(1000, 3);
  });

  it('tracks offset, rate scaling, and drift-free pause/resume', () => {
    let fakeSec = 0;
    const clock = new TimingClock({
      currentTimeSec: () => fakeSec,
      outputLatencySec: () => 0.02,
    });

    clock.setOffsetMs(15);
    clock.start(0);

    fakeSec = 1.0;
    expect(clock.nowMs()).toBeCloseTo(985, 3);

    clock.pause();
    fakeSec = 5.0; // 4 seconds pass while paused
    expect(clock.nowMs()).toBeCloseTo(985, 3);

    clock.setRate(1.5);
    clock.resume();
    fakeSec = 6.0;
    expect(clock.nowMs()).toBeCloseTo(985 + 1500, 3);
  });

  it('scales scroll speed monotonically', () => {
    const s10 = scrollSpeedToPixelsPerSecond(10, 720);
    const s24 = scrollSpeedToPixelsPerSecond(24, 720);
    const s40 = scrollSpeedToPixelsPerSecond(40, 720);
    expect(s10).toBeLessThan(s24);
    expect(s24).toBeLessThan(s40);
  });
});
