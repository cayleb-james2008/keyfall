import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HitsoundEngine } from '../../src/audio/hitsoundEngine';

function createMockAudioContext() {
  const oscTypes: string[] = [];
  const makeParam = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const makeNode = () => ({ connect: vi.fn(), start: vi.fn(), stop: vi.fn() });

  class MockAudioContext {
    state = 'running';
    currentTime = 0;
    sampleRate = 48000;
    destination = {};
    createDynamicsCompressor() {
      return {
        ...makeNode(),
        threshold: makeParam(), knee: makeParam(), ratio: makeParam(),
        attack: makeParam(), release: makeParam(),
      };
    }
    createBiquadFilter() {
      return { ...makeNode(), type: 'lowpass', frequency: makeParam(), Q: makeParam() };
    }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return { ...makeNode(), buffer: null };
    }
    createOscillator() {
      const osc = { ...makeNode(), _type: 'sine', frequency: makeParam() };
      Object.defineProperty(osc, 'type', {
        get: () => osc._type,
        set: (v: string) => { osc._type = v; oscTypes.push(v); },
      });
      return osc;
    }
    createGain() {
      return { ...makeNode(), gain: makeParam() };
    }
    resume() { return Promise.resolve(); }
  }

  return { MockAudioContext, oscTypes };
}

describe('HitsoundEngine (key-neutral percussive SFX)', () => {
  const origWindow = globalThis.window;

  beforeEach(() => {
    const { MockAudioContext } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });
  });

  afterEach(() => {
    vi.stubGlobal('window', origWindow);
  });

  it('plays all percussive cues cleanly without pitched sawtooth/square melody chords', () => {
    const { MockAudioContext, oscTypes } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const hs = new HitsoundEngine();
    hs.setVolume(0.8);
    hs.playHit();
    hs.playGoldNote();
    hs.playMilestone();
    hs.playComboBreak(20);
    hs.playShieldBreak();
    hs.playRivalBreak();
    hs.playDuelClash();
    hs.playRivalPush();
    hs.playLnRelease();
    hs.playSliderTick();
    hs.playSpinnerBonus();
    hs.playCountdownTick(false);
    hs.playCountdownTick(true);
    hs.playHexBuy(3);

    expect(oscTypes.length).toBeGreaterThan(0);
    expect(oscTypes).not.toContain('sawtooth');
    expect(oscTypes).not.toContain('square');
  });
});
