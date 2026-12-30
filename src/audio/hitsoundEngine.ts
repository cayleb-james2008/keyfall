import type { HitSoundFlags } from '../types/beatmap';
import type { HitsoundPackId } from '../types/skin';

interface PackSpec {
  baseFreq: number;
  endFreq: number;
  decaySec: number;
  oscType: OscillatorType;
  noiseGain: number;
  noiseHighpass: number;
}

const PACK_SPECS: Record<HitsoundPackId, PackSpec> = {
  'soft-thock': { baseFreq: 210, endFreq: 72, decaySec: 0.055, oscType: 'triangle', noiseGain: 0.16, noiseHighpass: 1400 },
  'crisp-click': { baseFreq: 1100, endFreq: 280, decaySec: 0.032, oscType: 'square', noiseGain: 0.24, noiseHighpass: 3200 },
  'mech-switch': { baseFreq: 680, endFreq: 145, decaySec: 0.042, oscType: 'triangle', noiseGain: 0.34, noiseHighpass: 2400 },
  'arcade-synth': { baseFreq: 520, endFreq: 190, decaySec: 0.065, oscType: 'sawtooth', noiseGain: 0.1, noiseHighpass: 4200 },
  'taiko-wood': { baseFreq: 340, endFreq: 115, decaySec: 0.075, oscType: 'sine', noiseGain: 0.2, noiseHighpass: 1800 },
};

/**
 * Zero-latency procedural Web Audio hitsound synthesizer.
 * Supports 5 distinct tactile packs plus normal/whistle/finish/clap accents.
 */
export class HitsoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pack: HitsoundPackId = 'soft-thock';
  private volume = 0.7;

  setPack(pack: HitsoundPackId): void {
    this.pack = pack;
  }

  getPack(): HitsoundPackId {
    return this.pack;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.06);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  playHit(flags?: Partial<HitSoundFlags>, packOverride?: HitsoundPackId): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const spec = PACK_SPECS[packOverride ?? this.pack];
    const now = ctx.currentTime;
    const gainMaster = this.volume * 0.4;

    // Primary tonal transient
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = spec.oscType;
    osc.frequency.setValueAtTime(spec.baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, spec.endFreq), now + spec.decaySec);
    oscGain.gain.setValueAtTime(gainMaster, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + spec.decaySec);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + spec.decaySec + 0.01);

    // Filtered noise burst for mechanical/tactile snap
    if (this.noiseBuffer && spec.noiseGain > 0) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = spec.noiseHighpass;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(gainMaster * spec.noiseGain, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + spec.decaySec * 0.85);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      src.start(now);
    }

    if (flags?.whistle) {
      this.playTone(ctx, now, 1760, 1320, 0.045, gainMaster * 0.25, 'sine');
    }
    if (flags?.finish) {
      this.playTone(ctx, now, 120, 48, 0.14, gainMaster * 0.45, 'triangle');
    }
    if (flags?.clap && this.noiseBuffer) {
      const clap = ctx.createBufferSource();
      clap.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(gainMaster * 0.3, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      clap.connect(bp);
      bp.connect(cg);
      cg.connect(ctx.destination);
      clap.start(now);
    }
  }

  playMetronome(accent = false): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, now, accent ? 1175 : 784, accent ? 587 : 392, 0.045, this.volume * 0.35, 'triangle');
  }

  playComboBreak(): void {
    if (this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, now, 190, 58, 0.22, this.volume * 0.28, 'sawtooth');
  }

  playMiss(): void {
    this.playComboBreak();
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    type: OscillatorType
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, f1), startTime + dur);
    g.gain.setValueAtTime(gain, startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.01);
  }
}

export const hitsoundEngine = new HitsoundEngine();
