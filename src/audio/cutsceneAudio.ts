import type { EraNumber } from '../incremental/types';
import { getCutsceneScript } from '../incremental/cutscenes';

interface ActiveDrone { gain: GainNode; oscs: OscillatorNode[]; }

/** Procedural Web Audio sub-drone, scene stinger, and dialogue ticks. */
export class CutsceneAudioEngine {
  private ctx: AudioContext | null = null;
  private drone: ActiveDrone | null = null;
  private volume = 0.7;
  private muted = false;
  private lastTickMs = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  private playTone(
    ctx: AudioContext, t: number, f0: number, f1: number, dur: number, level: number, type: OscillatorType, dest?: AudioNode
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), t + dur);
    g.gain.setValueAtTime(Math.max(0.0001, level), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(dest ?? ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  startScene(era: EraNumber, volume: number, reduceMotion: boolean): void {
    this.stop();
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
    this.muted = reduceMotion || this.volume <= 0.001;
    if (this.muted) return;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const root = getCutsceneScript(era).rootFreqHz;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(195, now);
    filter.Q.value = 1.4;

    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.0001, now);
    droneGain.gain.exponentialRampToValueAtTime(Math.max(0.001, this.volume * 0.13), now + 0.55);

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine'; oscSub.frequency.setValueAtTime(root, now);
    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'triangle'; oscFifth.frequency.setValueAtTime(root * 1.503, now);

    oscSub.connect(filter);
    oscFifth.connect(filter);
    filter.connect(droneGain);
    droneGain.connect(ctx.destination);
    oscSub.start(now);
    oscFifth.start(now);
    this.drone = { gain: droneGain, oscs: [oscSub, oscFifth] };
    this.playStinger(ctx, now, root, this.volume * 0.18);
  }

  private playStinger(ctx: AudioContext, now: number, root: number, level: number): void {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(2800, now);
    flt.frequency.exponentialRampToValueAtTime(420, now + 1.15);
    flt.Q.value = 2.2;

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.linearRampToValueAtTime(level, now + 0.025);
    bus.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);
    flt.connect(bus);
    bus.connect(ctx.destination);

    [2, 3, 3.6, 4.5].forEach((r, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(root * r, now);
      osc.frequency.exponentialRampToValueAtTime(root * r * 0.996, now + 1.2);
      osc.connect(flt);
      osc.start(now);
      osc.stop(now + 1.3);
    });
    this.playTone(ctx, now, root * 2.4, Math.max(28, root * 0.75), 0.5, level * 1.15, 'sine');
  }

  playDialogueTick(accentHex?: string, speaker?: string): void {
    if (this.muted || this.volume <= 0.001) return;
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfNow - this.lastTickMs < 38) return;
    this.lastTickMs = perfNow;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const jitter = 1 + (Math.random() * 2 - 1) * 0.028;
    const now = ctx.currentTime;
    if (speaker && speaker.toUpperCase().includes('SOVEREIGN')) {
      this.playTone(ctx, now, 210 * jitter, 186 * jitter, 0.068, this.volume * 0.065, 'triangle');
      this.playTone(ctx, now, 315 * jitter, 288 * jitter, 0.056, this.volume * 0.04, 'sine');
      return;
    }

    const base = accentHex === '#FF3D2E' ? 740 : accentHex === '#F4F2ED' ? 860 : 620;
    this.playTone(ctx, now, base * jitter, base * 0.78 * jitter, 0.024, this.volume * 0.07, 'triangle');
  }

  playAdvanceChime(): void {
    if (this.muted || this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, now, 520, 515, 0.075, this.volume * 0.1, 'sine');
    this.playTone(ctx, now + 0.035, 780, 775, 0.075, this.volume * 0.1, 'sine');
  }

  stop(): void {
    const active = this.drone;
    this.drone = null;
    if (!active || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      active.gain.gain.cancelScheduledValues(now);
      active.gain.gain.setValueAtTime(Math.max(0.0001, active.gain.gain.value), now);
      active.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      active.oscs.forEach((o) => { try { o.stop(now + 0.18); } catch { /* stopped */ } });
    } catch { /* closed */ }
  }
}

export const cutsceneAudio = new CutsceneAudioEngine();
