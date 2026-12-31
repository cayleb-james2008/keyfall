import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/audioEngine';
import { releaseVideoElement, syncVideoToClock } from '../../src/ui/videoSyncController';

function createMockVideo(overrides: Partial<HTMLVideoElement> = {}) {
  return {
    readyState: 4,
    duration: 120,
    currentTime: 0,
    playbackRate: 1,
    paused: false,
    seeking: false,
    pause: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    load: vi.fn(),
    removeAttribute: vi.fn(),
    ...overrides,
  } as unknown as HTMLVideoElement & {
    pause: ReturnType<typeof vi.fn>;
    play: ReturnType<typeof vi.fn>;
    load: ReturnType<typeof vi.fn>;
    removeAttribute: ReturnType<typeof vi.fn>;
  };
}

describe('videoSyncController lifecycle & seek guard', () => {
  it('releaseVideoElement pauses, removes src, and calls load()', () => {
    const vid = createMockVideo();
    releaseVideoElement(vid);
    expect(vid.pause).toHaveBeenCalledTimes(1);
    expect(vid.removeAttribute).toHaveBeenCalledWith('src');
    expect(vid.load).toHaveBeenCalledTimes(1);
  });

  it('releaseVideoElement safely handles null/undefined', () => {
    expect(() => releaseVideoElement(null)).not.toThrow();
    expect(() => releaseVideoElement(undefined)).not.toThrow();
  });

  it('syncVideoToClock skips currentTime seek when video is already seeking', () => {
    const vid = createMockVideo({ currentTime: 1.0, seeking: true });
    syncVideoToClock(vid, 15000, 1, 0, true, false);
    expect(vid.currentTime).toBe(1.0);
  });

  it('syncVideoToClock seeks cleanly when video is not seeking and drift > 140ms', () => {
    const vid = createMockVideo({ currentTime: 1.0, seeking: false });
    syncVideoToClock(vid, 15000, 1, 0, true, false);
    expect(vid.currentTime).toBe(15);
  });
});

describe('AudioEngine.loadUrl deduplication and abort', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('deduplicates concurrent requests for the same URL and aborts on URL switch', async () => {
    const fakeBuffer = { duration: 10 } as AudioBuffer;
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      createGain: () => ({ gain: { setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), value: 1 }, connect: vi.fn() }),
      createAnalyser: () => ({ fftSize: 256, smoothingTimeConstant: 0.78, connect: vi.fn(), getByteFrequencyData: vi.fn() }),
      destination: {},
      resume: vi.fn(),
      decodeAudioData: vi.fn(async () => fakeBuffer),
    };
    const FakeAudioCtx = vi.fn(() => fakeCtx);
    vi.stubGlobal('AudioContext', FakeAudioCtx);
    vi.stubGlobal('window', { AudioContext: FakeAudioCtx });

    const signals: AbortSignal[] = [];
    const resolvers: Array<(res: Response) => void> = [];
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<Response>((resolve) => {
        resolvers.push(resolve);
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const engine = new AudioEngine();
    const p1 = engine.loadUrl('/api/library/song-a/audio');
    const p2 = engine.loadUrl('/api/library/song-a/audio');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const p3 = engine.loadUrl('/api/library/song-b/audio');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    resolvers[0]({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) } as Response);
    resolvers[1]({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) } as Response);

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1).toBeNull();
    expect(r2).toBeNull();
    expect(r3).toBe(fakeBuffer);
  });
});
