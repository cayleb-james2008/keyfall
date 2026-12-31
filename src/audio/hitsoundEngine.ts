import type { HitSoundFlags } from '../types/beatmap';
import type { HitsoundPackId } from '../types/skin';
import type { AccomplishmentTier } from '../core/accomplishment';

interface PackSpec {
  baseFreq: number; endFreq: number; decaySec: number; oscType: OscillatorType;
  clickGain: number; clickFreq: number; clickQ: number; clickDecaySec: number;
  noiseGain: number; noiseHighpass: number;
}

const PACK_SPECS: Record<HitsoundPackId, PackSpec> = {
  'soft-thock': { baseFreq: 196, endFreq: 62, decaySec: 0.042, oscType: 'triangle', clickGain: 0.38, clickFreq: 2100, clickQ: 1.8, clickDecaySec: 0.011, noiseGain: 0.16, noiseHighpass: 1700 },
  'crisp-click': { baseFreq: 290, endFreq: 95, decaySec: 0.022, oscType: 'triangle', clickGain: 0.42, clickFreq: 3900, clickQ: 2.2, clickDecaySec: 0.009, noiseGain: 0.22, noiseHighpass: 4100 },
  'mech-switch': { baseFreq: 245, endFreq: 82, decaySec: 0.032, oscType: 'triangle', clickGain: 0.36, clickFreq: 2850, clickQ: 2.0, clickDecaySec: 0.012, noiseGain: 0.26, noiseHighpass: 2600 },
  'arcade-synth': { baseFreq: 260, endFreq: 78, decaySec: 0.036, oscType: 'sine', clickGain: 0.32, clickFreq: 4600, clickQ: 2.6, clickDecaySec: 0.014, noiseGain: 0.14, noiseHighpass: 5200 },
  'taiko-wood': { baseFreq: 320, endFreq: 98, decaySec: 0.048, oscType: 'triangle', clickGain: 0.34, clickFreq: 1650, clickQ: 3.1, clickDecaySec: 0.011, noiseGain: 0.18, noiseHighpass: 1950 },
};

/**
 * Key-neutral percussive Web Audio hitsound & SFX synthesizer.
 * Zero competing tonal chords during songs: uses short percussive sweeps,
 * shaped high-air metallic noise, vinyl thuds, glass bursts, and 808 subs.
 */
export class HitsoundEngine {
  private ctx: AudioContext | null = null;
  private masterBus: AudioNode | null = null;
  private shortNoise: AudioBuffer | null = null;
  private washNoise: AudioBuffer | null = null;
  private pack: HitsoundPackId = 'soft-thock';
  private volume = 0.7;

  setPack(pack: HitsoundPackId): void { this.pack = pack; }
  getPack(): HitsoundPackId { return this.pack; }
  setVolume(vol: number): void { this.volume = Math.max(0, Math.min(1, vol)); }
  warmup(): void { this.ensureContext(); }
  attachContext(ctx: AudioContext): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx; this.masterBus = null; this.shortNoise = null; this.washNoise = null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      const dest: AudioNode = this.ctx.destination;
      if (typeof this.ctx.createDynamicsCompressor === 'function' && typeof this.ctx.createBiquadFilter === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 16; comp.ratio.value = 6;
        comp.attack.value = 0.002; comp.release.value = 0.055;
        const lpf = this.ctx.createBiquadFilter();
        lpf.type = 'lowpass'; lpf.frequency.value = 9500; lpf.Q.value = 0.6;
        comp.connect(lpf); lpf.connect(dest);
        this.masterBus = comp;
      } else { this.masterBus = dest; }
    }
    if (!this.masterBus) {
      const dest: AudioNode = this.ctx.destination;
      if (typeof this.ctx.createDynamicsCompressor === 'function' && typeof this.ctx.createBiquadFilter === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 16; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.055;
        const lpf = this.ctx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = 9500; lpf.Q.value = 0.6;
        comp.connect(lpf); lpf.connect(dest); this.masterBus = comp;
      } else { this.masterBus = dest; }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (!this.shortNoise) this.shortNoise = this.makeNoiseBuffer(this.ctx, 0.08, 0.24);
    if (!this.washNoise) this.washNoise = this.makeNoiseBuffer(this.ctx, 0.36, 0.42);
    return this.ctx;
  }

  private makeNoiseBuffer(ctx: AudioContext, sec: number, decayRatio: number): AudioBuffer {
    const len = Math.max(128, Math.floor(ctx.sampleRate * sec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * decayRatio));
    return buf;
  }

  private getOutput(ctx: AudioContext): AudioNode { return this.masterBus ?? ctx.destination; }
  private jitter(): number { return 1 + (Math.random() * 2 - 1) * 0.014; }

  playHit(flags?: Partial<HitSoundFlags>, packOverride?: HitsoundPackId, lane?: number, judgment?: string): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const spec = PACK_SPECS[packOverride ?? this.pack], now = ctx.currentTime;
    const vel = judgment === 'MAX' ? 1.05 : judgment === '300' ? 0.94 : judgment === '200' ? 0.8 : judgment === '100' ? 0.68 : judgment === '50' ? 0.6 : 1;
    const g = this.volume * 0.54 * vel, v = this.jitter();
    const isKick = lane === 0 || Boolean(flags?.finish);
    const isSnare = lane === 1 || Boolean(flags?.clap);
    const isHat = lane === 3 || Boolean(flags?.whistle);
    const baseF = isKick ? spec.baseFreq * 0.72 : spec.baseFreq;
    const endF = isKick ? spec.endFreq * 0.6 : spec.endFreq;
    const decay = isKick ? spec.decaySec * 1.35 : isHat ? spec.decaySec * 0.78 : spec.decaySec;
    this.playTone(ctx, now, baseF * v, endF * v, decay, isHat ? g * 0.72 : g, spec.oscType);
    if (this.shortNoise && spec.clickGain > 0) {
      this.playNoise(ctx, this.shortNoise, now, 'bandpass', spec.clickFreq * v, g * spec.clickGain, spec.clickDecaySec, spec.clickQ);
    }
    if (this.shortNoise && spec.noiseGain > 0) {
      this.playNoise(ctx, this.shortNoise, now, 'highpass', spec.noiseHighpass * v, g * spec.noiseGain, spec.decaySec * 0.72, 0.8);
    }
    if (isKick) this.playTone(ctx, now, 112 * v, 42, 0.115, g * (flags?.finish ? 0.46 : 0.3), 'sine');
    if (isSnare && this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'bandpass', 2350, g * (flags?.clap ? 0.36 : 0.28), 0.044, 1.6);
    if (isHat && this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'highpass', 6200 * v, g * 0.32, 0.018, 0.8);
  }

  /** Key-neutral Gold Note: dry rim punch + dual high-air metallic shimmer noise (zero pitched chord). */
  playGoldNote(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.36, v = this.jitter();
    this.playTone(ctx, now, 390 * v, 105 * v, 0.018, g * 0.9, 'triangle');
    if (this.shortNoise) {
      this.playNoise(ctx, this.shortNoise, now, 'highpass', 7500, g * 0.34, 0.024, 0.7);
      this.playNoise(ctx, this.shortNoise, now, 'bandpass', 5800 * v, g * 0.46, 0.048, 5.0);
    }
    if (this.washNoise) {
      this.playNoise(ctx, this.washNoise, now + 0.008, 'bandpass', 9800 * v, g * 0.34, 0.072, 4.0);
    }
  }

  /** Key-neutral Milestone: silky brushed high-air shimmer + muted warm sub pulse. */
  playMilestone(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.28;
    this.playTone(ctx, now, 90, 42, 0.052, g * 0.78, 'sine');
    if (this.washNoise) this.playNoise(ctx, this.washNoise, now, 'highpass', 6500, g * 0.38, 0.115, 0.7);
  }

  /** Key-neutral Combo Break: damped low-pass vinyl/tape thud (zero sad beep). */
  playComboBreak(comboLost = 0): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime;
    if (comboLost < 5) {
      this.playTone(ctx, now, 88, 42, 0.042, this.volume * 0.16, 'sine');
      return;
    }
    const g = this.volume * 0.26;
    this.playTone(ctx, now, 82, 34, 0.068, g, 'sine');
    if (this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'lowpass', 360, g * 0.65, 0.058, 0.7);
  }

  playMiss(comboLost = 0): void { this.playComboBreak(comboLost); }

  /** Key-neutral Shield Break: 3 staggered crystalline glass-shatter bursts + soft cushion thump. */
  playShieldBreak(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.32;
    this.playTone(ctx, now, 125, 46, 0.055, g * 0.62, 'sine');
    if (this.shortNoise) {
      this.playNoise(ctx, this.shortNoise, now, 'bandpass', 4600, g * 0.56, 0.04, 6.0);
      this.playNoise(ctx, this.shortNoise, now + 0.014, 'bandpass', 7200, g * 0.48, 0.048, 6.0);
      this.playNoise(ctx, this.shortNoise, now + 0.029, 'bandpass', 10100, g * 0.4, 0.055, 6.0);
    }
  }

  /** Key-neutral Rival KO / Break: 808 sub-impact boom + dry snare crack + wide air wash. */
  playRivalBreak(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.42;
    this.playTone(ctx, now, 115, 30, 0.34, g, 'sine');
    if (this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'bandpass', 2200, g * 0.62, 0.04, 2.0);
    if (this.washNoise) this.playNoise(ctx, this.washNoise, now + 0.012, 'highpass', 2600, g * 0.44, 0.26, 0.7);
  }

  /** Duel Clash Window ignition: swept metallic whoosh + dry rim-snap. */
  playDuelClash(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.34;
    this.playTone(ctx, now, 420, 130, 0.018, g * 0.72, 'triangle');
    if (this.washNoise) {
      this.playNoiseSweep(ctx, this.washNoise, now, 1100, 6400, g * 0.56, 0.095, 3.5);
    }
  }

  /** Subtle low tension pulse when Rival surges ahead during a Clash Window. */
  playRivalPush(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, now, 110, 52, 0.042, this.volume * 0.16, 'sine');
  }

  playLnRelease(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.18;
    if (this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'highpass', 3200, g * 0.42, 0.014, 0.9);
  }

  playSliderTick(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.2, v = this.jitter();
    this.playTone(ctx, now, 340 * v, 140 * v, 0.016, g * 0.55, 'triangle');
    if (this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'bandpass', 4800 * v, g * 0.36, 0.016, 3.0);
  }

  playSpinnerBonus(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.24;
    if (this.washNoise) this.playNoiseSweep(ctx, this.washNoise, now, 2800, 8600, g * 0.48, 0.085, 2.5);
  }

  playCountdownTick(final = false): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.28;
    this.playTone(ctx, now, final ? 520 : 340, final ? 190 : 140, 0.024, g, 'triangle');
    if (this.shortNoise && final) this.playNoise(ctx, this.shortNoise, now, 'highpass', 5200, g * 0.28, 0.04, 1.0);
  }

  playMetronome(accent = false): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    this.playTone(ctx, ctx.currentTime, accent ? 620 : 390, accent ? 220 : 150, 0.026, this.volume * 0.3, 'triangle');
  }

  playHexBuy(level = 1): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.24;
    const step = Math.min(12, Math.max(0, Math.floor(level) - 1)), lift = 1 + step * 0.025;
    this.playTone(ctx, now, 240 * lift, 96 * lift, 0.026, g * 0.85, 'triangle');
    if (this.shortNoise) this.playNoise(ctx, this.shortNoise, now + 0.008, 'bandpass', 3200 * lift, g * 0.42, 0.036, 4.0);
  }

  playOutroStinger(tier: AccomplishmentTier): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext(); if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.34;
    if (tier === 'all-perfect') {
      [523, 659, 784, 1046].forEach((f, i) => this.playTone(ctx, now + i * 0.065, f, f * 1.004, 0.28, g * 0.62, i % 2 === 0 ? 'sine' : 'triangle'));
      this.playTone(ctx, now, 96, 48, 0.34, g * 0.72, 'sine');
      if (this.washNoise) this.playNoiseSweep(ctx, this.washNoise, now + 0.04, 5500, 11000, g * 0.42, 0.34, 2.2);
    } else if (tier === 'full-combo-s' || tier === 'full-combo') {
      [440, 554, 659].forEach((f, i) => this.playTone(ctx, now + i * 0.075, f, f * 1.003, 0.24, g * 0.56, 'sine'));
      if (this.washNoise) this.playNoiseSweep(ctx, this.washNoise, now + 0.02, 3400, 8200, g * 0.32, 0.26, 2.5);
    } else if (tier === 'clear-high' || tier === 'clear-pass') {
      [330, 440].forEach((f, i) => this.playTone(ctx, now + i * 0.085, f, f, 0.22, g * 0.5, 'sine'));
      if (this.washNoise) this.playNoise(ctx, this.washNoise, now, 'bandpass', 2400, g * 0.24, 0.22, 1.4);
    } else {
      this.playTone(ctx, now, 148, 34, 0.36, g * 0.78, 'triangle');
      if (this.shortNoise) this.playNoise(ctx, this.shortNoise, now, 'lowpass', 420, g * 0.55, 0.12, 0.8);
      if (this.washNoise) this.playNoise(ctx, this.washNoise, now + 0.04, 'bandpass', 980, g * 0.28, 0.2, 1.8);
    }
  }

  private playNoise(
    ctx: AudioContext, buf: AudioBuffer, t: number, filterType: BiquadFilterType,
    freq: number, gain: number, dur: number, q = 1.0,
  ): void {
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filter = ctx.createBiquadFilter(); filter.type = filterType; filter.frequency.value = freq; filter.Q.value = q;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(Math.max(0.0001, gain), t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter); filter.connect(ng); ng.connect(this.getOutput(ctx));
    src.start(t); src.stop(t + dur + 0.015);
  }

  private playNoiseSweep(
    ctx: AudioContext, buf: AudioBuffer, t: number, f0: number, f1: number,
    gain: number, dur: number, q = 3.0,
  ): void {
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(120, f0), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, f1), t + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(Math.max(0.0001, gain), t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter); filter.connect(ng); ng.connect(this.getOutput(ctx));
    src.start(t); src.stop(t + dur + 0.015);
  }

  private playTone(ctx: AudioContext, t: number, f0: number, f1: number, dur: number, gain: number, type: OscillatorType): void {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, f1), t + dur);
    g.gain.setValueAtTime(Math.max(0.0001, gain), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.getOutput(ctx));
    osc.start(t); osc.stop(t + dur + 0.01);
  }
}

export const hitsoundEngine = new HitsoundEngine();
