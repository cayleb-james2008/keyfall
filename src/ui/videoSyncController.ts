export function releaseVideoElement(vid: HTMLVideoElement | null | undefined): void {
  if (!vid) return;
  try {
    vid.pause();
    vid.removeAttribute('src');
    vid.load();
  } catch {
    // Ignore teardown errors during unmount
  }
}

/**
 * Clock-locked background <video> synchronization helper.
 * Zero heap allocations — safe to call from the 200+ FPS gameplay loop (throttled ~100ms).
 */
export function syncVideoToClock(
  vid: HTMLVideoElement | null | undefined,
  songMs: number,
  baseRate: number,
  videoOffsetMs: number,
  videoSynced: boolean,
  paused: boolean,
): void {
  if (!vid || vid.readyState < 1 || !Number.isFinite(vid.duration) || vid.duration <= 0.1) return;
  if (paused) {
    if (!vid.paused) vid.pause();
    return;
  }

  const clampedRate = Math.max(0.5, Math.min(2, baseRate || 1));

  if (songMs < 0) {
    const startSec = Math.max(0, Math.min(vid.duration - 0.05, videoOffsetMs / 1000));
    if (Math.abs(vid.currentTime - startSec) > 0.05 && !vid.seeking) vid.currentTime = startSec;
    if (!vid.paused) vid.pause();
    return;
  }

  const rawTarget = (songMs + videoOffsetMs) / 1000;
  if (rawTarget < 0) {
    if (Math.abs(vid.currentTime) > 0.05) vid.currentTime = 0;
    if (!vid.paused) vid.pause();
    return;
  }

  let targetSec: number;
  if (videoSynced) {
    if (rawTarget >= vid.duration - 0.04) {
      if (!vid.paused) vid.pause();
      return;
    }
    targetSec = Math.min(vid.duration - 0.04, rawTarget);
  } else {
    targetSec = rawTarget % vid.duration;
  }

  const diff = targetSec - vid.currentTime;
  const absDiff = Math.abs(diff);

  if (absDiff > 0.14 && !vid.seeking) {
    vid.currentTime = targetSec;
    vid.playbackRate = clampedRate;
  } else if (absDiff > 0.035) {
    vid.playbackRate = clampedRate * (diff > 0 ? 1.04 : 0.96);
  } else if (Math.abs(vid.playbackRate - clampedRate) > 0.005) {
    vid.playbackRate = clampedRate;
  }

  if (vid.paused) {
    void vid.play().catch(() => {});
  }
}
