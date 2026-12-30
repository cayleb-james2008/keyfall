import type { HitSoundFlags } from '../types/beatmap';
import type { HitsoundPackId } from '../types/skin';

interface PackSpec {
  baseFreq: number; endFreq: number; decaySec: number; oscType: OscillatorType;
  clickFreq: number; clickEndFreq: number; clickDecaySec: number; clickGain: number; clickType: OscillatorType;
  noiseGain: number; noiseHighpass: number;
}

const PACK_SPECS: Record<HitsoundPackId, PackSpec> = {
  'soft-thock': {
    baseFreq: 228, endFreq: 68, decaySec: 0.058, oscType: 'triangle',
    clickFreq: 1480, clickEndFreq: 520, clickDecaySec: 0.012, clickGain: 0.24, clickType: 'sine',
    noiseGain: 0.19, noiseHighpass: 1550,
  },
  'crisp-click': {
    baseFreq: 1160, endFreq: 295, decaySec: 0.032, oscType: 'square',
    clickFreq: 3450, clickEndFreq: 1420, clickDecaySec: 0.009, clickGain: 0.34, clickType: 'triangle',
    noiseGain: 0.26, noiseHighpass: 3500,
  },
  'mech-switch': {
    baseFreq: 710, endFreq: 148, decaySec: 0.044, oscType: 'triangle',
    clickFreq: 2650, clickEndFreq: 960, clickDecaySec: 0.011, clickGain: 0.28, clickType: 'square',
    noiseGain: 0.36, noiseHighpass: 2400,
  },
  'arcade-synth': {
    baseFreq: 550, endFreq: 192, decaySec: 0.064, oscType: 'sawtooth',
    clickFreq: 1140, clickEndFreq: 440, clickDecaySec: 0.018, clickGain: 0.3, clickType: 'sine',
    noiseGain: 0.13, noiseHighpass: 4300,
  },
  'taiko-wood': {
    baseFreq: 365, endFreq: 120, decaySec: 0.072, oscType: 'sine',
    clickFreq: 1840, clickEndFreq: 740, clickDecaySec: 0.011, clickGain: 0.32, clickType: 'triangle',
    noiseGain: 0.22, noiseHighpass: 1850,
  },
};

/** Zero-latency procedural Web Audio hitsound synthesizer with soft bus compression and incremental cues. */
export class HitsoundEngine {
  private ctx: AudioContext | null = null;
  private masterBus: AudioNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pack: HitsoundPackId = 'soft-thock';
  private volume = 0.7;

  setPack(pack: HitsoundPackId): void { this.pack = pack; }
  getPack(): HitsoundPackId { return this.pack; }
  setVolume(vol: number): void { this.volume = Math.max(0, Math.min(1, vol)); }
  warmup(): void { this.ensureContext(); }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -10; comp.knee.value = 14; comp.ratio.value = 6;
        comp.attack.value = 0.002; comp.release.value = 0.06;
        comp.connect(this.ctx.destination);
        this.masterBus = comp;
      } else {
        this.masterBus = this.ctx.destination;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (!this.noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.06);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.26));
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  private getOutput(ctx: AudioContext): AudioNode { return this.masterBus ?? ctx.destination; }

  playHit(flags?: Partial<HitSoundFlags>, packOverride?: HitsoundPackId): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const spec = PACK_SPECS[packOverride ?? this.pack], now = ctx.currentTime;
    const gainMaster = this.volume * 0.42, pitchVar = 1 + (Math.random() * 2 - 1) * 0.018;
    this.playTone(ctx, now, spec.baseFreq * pitchVar, spec.endFreq * pitchVar, spec.decaySec, gainMaster, spec.oscType);
    if (spec.clickGain > 0) this.playTone(ctx, now, spec.clickFreq * pitchVar, spec.clickEndFreq * pitchVar, spec.clickDecaySec, gainMaster * spec.clickGain, spec.clickType);
    if (this.noiseBuffer && spec.noiseGain > 0) this.playNoise(ctx, now, 'highpass', spec.noiseHighpass * pitchVar, gainMaster * spec.noiseGain, spec.decaySec * 0.82);
    if (flags?.whistle) this.playTone(ctx, now, 1760 * pitchVar, 1320 * pitchVar, 0.045, gainMaster * 0.25, 'sine');
    if (flags?.finish) this.playTone(ctx, now, 120 * pitchVar, 48, 0.14, gainMaster * 0.45, 'triangle');
    if (flags?.clap && this.noiseBuffer) this.playNoise(ctx, now, 'bandpass', 2100, gainMaster * 0.3, 0.055);
  }

  playLnRelease(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, v = 1 + (Math.random() * 2 - 1) * 0.018, g = this.volume * 0.22;
    this.playTone(ctx, now, 420 * v, 640 * v, 0.032, g, 'triangle');
    if (this.noiseBuffer) this.playNoise(ctx, now, 'highpass', 2900, g * 0.32, 0.024);
  }

  playSliderTick(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, v = 1 + (Math.random() * 2 - 1) * 0.015, g = this.volume * 0.22;
    this.playTone(ctx, now, 1260 * v, 1720 * v, 0.026, g, 'sine');
    if (this.noiseBuffer) this.playNoise(ctx, now, 'highpass', 4200, g * 0.2, 0.016);
  }

  playSpinnerBonus(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.26;
    this.playTone(ctx, now, 880, 1320, 0.095, g, 'triangle');
    this.playTone(ctx, now + 0.038, 1320, 1760, 0.13, g * 0.9, 'sine');
  }

  playCountdownTick(final = false): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (final) {
      const g = this.volume * 0.32;
      this.playTone(ctx, now, 1320, 1310, 0.12, g, 'sine');
      this.playTone(ctx, now, 1980, 1965, 0.09, g * 0.45, 'triangle');
    } else {
      this.playTone(ctx, now, 660, 610, 0.055, this.volume * 0.26, 'triangle');
    }
  }

  playMilestone(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.22;
    this.playTone(ctx, now, 784, 780, 0.11, g, 'sine');
    this.playTone(ctx, now + 0.05, 1175, 1170, 0.15, g * 0.85, 'triangle');
  }

  playMetronome(accent = false): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, ctx.currentTime, accent ? 1175 : 784, accent ? 587 : 392, 0.045, this.volume * 0.35, 'triangle');
  }

  playComboBreak(comboLost = 0): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (comboLost < 5) { this.playTone(ctx, now, 145, 68, 0.075, this.volume * 0.14, 'triangle'); return; }
    const g = this.volume * 0.22;
    this.playTone(ctx, now, 310, 185, 0.15, g, 'triangle');
    this.playTone(ctx, now + 0.045, 232, 118, 0.19, g * 0.85, 'sine');
  }

  playMiss(comboLost = 0): void { this.playComboBreak(comboLost); }

  playGoldNote(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.26;
    this.playTone(ctx, now, 1318.5, 1312, 0.16, g, 'sine');
    this.playTone(ctx, now, 1975.5, 1966, 0.13, g * 0.52, 'triangle');
    this.playTone(ctx, now + 0.022, 2637, 2620, 0.14, g * 0.36, 'sine');
  }

  playShieldBreak(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.28;
    if (this.noiseBuffer) this.playNoise(ctx, now, 'highpass', 3200, g * 0.72, 0.06);
    this.playTone(ctx, now, 2400, 1480, 0.09, g * 0.75, 'triangle');
    this.playTone(ctx, now + 0.018, 1860, 920, 0.12, g * 0.65, 'sine');
    this.playTone(ctx, now + 0.036, 1180, 520, 0.15, g * 0.5, 'triangle');
  }

  playHexBuy(level = 1): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, step = Math.min(18, Math.max(0, Math.floor(level) - 1));
    const scale = Math.pow(2, step / 18), g = this.volume * 0.25;
    this.playTone(ctx, now, 440 * scale, 438 * scale, 0.075, g * 0.85, 'triangle');
    this.playTone(ctx, now + 0.042, 659.25 * scale, 656 * scale, 0.13, g, 'sine');
    if (this.noiseBuffer) this.playNoise(ctx, now, 'bandpass', 2600, g * 0.24, 0.02);
  }

  playRivalBreak(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime, g = this.volume * 0.32;
    this.playTone(ctx, now, 150, 38, 0.36, g * 1.15, 'triangle');
    this.playTone(ctx, now + 0.03, 261.6, 260, 0.28, g * 0.52, 'sawtooth');
    this.playTone(ctx, now + 0.055, 329.6, 328, 0.29, g * 0.48, 'sawtooth');
    this.playTone(ctx, now + 0.08, 392.0, 390, 0.31, g * 0.48, 'triangle');
    this.playTone(ctx, now + 0.11, 523.3, 521, 0.36, g * 0.62, 'triangle');
  }

  private playNoise(ctx: AudioContext, t: number, filterType: BiquadFilterType, freq: number, gain: number, dur: number): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter(); filter.type = filterType; filter.frequency.value = freq;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(Math.max(0.0001, gain), t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter); filter.connect(ng); ng.connect(this.getOutput(ctx));
    src.start(t);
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
