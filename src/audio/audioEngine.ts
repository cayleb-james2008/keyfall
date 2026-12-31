import type { ClockSource } from '../core/timingClock';

export interface AudioSpectrum {
  bass: number; mid: number; high: number; bins: Uint8Array; playing: boolean; timeSec: number;
}

const SPECTRUM_FFT_SIZE = 256, SPECTRUM_BIN_COUNT = SPECTRUM_FFT_SIZE / 2;
const PREVIEW_LOOP_SPAN_SEC = 24, MAX_CACHE_BUFFERS = 6;

/** Web Audio playback engine with hardware-clock access, rate control, seek/pause, and preview loop. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null; private musicGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private readonly spectrumBins = new Uint8Array(SPECTRUM_BIN_COUNT);
  private readonly spectrumOut: AudioSpectrum = {
    bass: 0, mid: 0, high: 0, bins: this.spectrumBins, playing: false, timeSec: 0,
  };
  private spectrumZeroed = true;
  private readonly bufferCache = new Map<string, AudioBuffer>();
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private playing = false; private isPreview = false; private rate = 1.0;
  private startCtxTime = 0; private startOffsetSec = 0; private pausedOffsetSec = 0;
  private previewLoopStartSec = 0; private previewLoopEndSec = 0; private previewCursorMs = 0;
  private pendingPreviewSeekMs: number | null = null;
  private loadRequestId = 0; private previewRequestId = 0; private fadeToken = 0;
  private loadAbort: AbortController | null = null; private inFlightUrl: string | null = null;
  private inFlightPromise: Promise<AudioBuffer | null> | null = null;
  private masterVol = 0.85; private musicVol = 0.8; private muted = false;

  ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.masterGain = this.ctx.createGain(); this.musicGain = this.ctx.createGain();
      if (typeof this.ctx.createAnalyser === 'function') {
        this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = SPECTRUM_FFT_SIZE; this.analyser.smoothingTimeConstant = 0.78;
        this.musicGain.connect(this.analyser); this.analyser.connect(this.masterGain);
      } else { this.musicGain.connect(this.masterGain); }
      this.masterGain.connect(this.ctx.destination); this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  getClockSource(): ClockSource {
    return {
      currentTimeSec: () => (this.ctx ? this.ctx.currentTime : performance.now() / 1000),
      outputLatencySec: () => {
        if (!this.ctx) return 0;
        const c = this.ctx as AudioContext & { outputLatency?: number; baseLatency?: number };
        return (c.outputLatency || 0) + (c.baseLatency || 0);
      },
    };
  }

  setVolumes(master: number, music: number, muted = false): void {
    this.masterVol = Math.max(0, Math.min(1, master)); this.musicVol = Math.max(0, Math.min(1, music));
    this.muted = muted; this.applyVolumes();
  }
  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVol, t, 0.015);
    this.musicGain.gain.setTargetAtTime(this.musicVol, t, 0.015);
  }

  setRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.0, rate));
    if (this.playing && this.ctx) {
      this.startOffsetSec = this.getCurrentTimeSec();
      this.startCtxTime = Math.max(this.startCtxTime, this.ctx.currentTime);
    }
    this.rate = clamped;
    if (this.source && this.ctx) {
      this.source.playbackRate.setValueAtTime(this.rate, this.ctx.currentTime);
    }
  }

  async loadUrl(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) {
      this.bufferCache.delete(url); this.bufferCache.set(url, cached);
      this.buffer = cached; return cached;
    }
    if (this.inFlightUrl === url && this.inFlightPromise) {
      const buf = await this.inFlightPromise;
      if (buf) this.buffer = buf;
      return buf;
    }
    this.loadAbort?.abort();
    const ac = new AbortController(); this.loadAbort = ac;
    const reqId = ++this.loadRequestId; const ctx = this.ensureContext();
    const work = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url, { signal: ac.signal });
        if (!res.ok || reqId !== this.loadRequestId) return null;
        const ab = await res.arrayBuffer();
        if (reqId !== this.loadRequestId) return null;
        const decoded = await ctx.decodeAudioData(ab);
        if (reqId !== this.loadRequestId) return null;
        this.bufferCache.set(url, decoded);
        while (this.bufferCache.size > MAX_CACHE_BUFFERS) {
          const oldest = this.bufferCache.keys().next().value;
          if (oldest !== undefined) this.bufferCache.delete(oldest);
        }
        this.buffer = decoded; return decoded;
      } catch { return null; }
      finally {
        if (this.inFlightUrl === url && this.loadRequestId === reqId) {
          this.inFlightUrl = null; this.inFlightPromise = null; this.loadAbort = null;
        }
      }
    })();
    this.inFlightUrl = url; this.inFlightPromise = work;
    return work;
  }

  getDurationMs(): number { return this.buffer ? this.buffer.duration * 1000 : 0; }

  play(offsetMs = 0, rate = 1.0, fadeInMs = 0, startDelaySec = 0): void {
    if (!this.buffer) return;
    this.previewRequestId++; this.fadeToken++;
    this.pendingPreviewSeekMs = null;
    const ctx = this.ensureContext();
    this.stopSource();
    this.rate = Math.max(0.5, Math.min(2.0, rate));
    const offsetSec = Math.max(0, Math.min(this.buffer.duration - 0.01, offsetMs / 1000));
    const delaySec = Math.max(0, startDelaySec);
    const scheduledStart = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate;
    src.connect(this.musicGain!);
    if (fadeInMs > 0) {
      this.musicGain!.gain.cancelScheduledValues(ctx.currentTime);
      this.musicGain!.gain.setValueAtTime(0.0001, scheduledStart);
      this.musicGain!.gain.linearRampToValueAtTime(this.musicVol, scheduledStart + fadeInMs / 1000);
    } else {
      this.applyVolumes();
    }
    src.start(scheduledStart, offsetSec);
    this.source = src;
    this.startCtxTime = scheduledStart;
    this.startOffsetSec = offsetSec;
    this.pausedOffsetSec = offsetSec;
    this.playing = true;
    this.isPreview = false;
    src.onended = () => { if (this.source === src) this.playing = false; };
  }

  async playPreview(url: string, startMs = 0): Promise<void> {
    const reqId = ++this.previewRequestId;
    this.pendingPreviewSeekMs = null;
    this.previewCursorMs = Math.max(0, startMs);
    const buf = await this.loadUrl(url);
    if (!buf || reqId !== this.previewRequestId) return;
    const targetMs = this.pendingPreviewSeekMs ?? startMs;
    this.pendingPreviewSeekMs = null;
    this.startPreviewSource(buf, targetMs / 1000, 0.28);
  }

  seekPreview(timeMs: number): void {
    const durMs = this.buffer ? this.buffer.duration * 1000 : 0;
    const clampedMs = durMs > 100 ? Math.max(0, Math.min(durMs - 50, timeMs)) : Math.max(0, timeMs);
    this.previewCursorMs = clampedMs;
    this.pausedOffsetSec = clampedMs / 1000;
    this.pendingPreviewSeekMs = clampedMs;
    if (this.isPreview && this.buffer) {
      this.startPreviewSource(this.buffer, clampedMs / 1000, 0.02);
    }
  }

  getPreviewTimeMs(): number {
    if (this.isPreview && this.playing && this.ctx && this.ctx.state === 'running') {
      const elapsed = Math.max(0, (this.ctx.currentTime - this.startCtxTime) * this.rate);
      const raw = this.startOffsetSec + elapsed;
      const span = this.previewLoopEndSec - this.previewLoopStartSec;
      if (span > 0.05 && raw >= this.previewLoopEndSec) {
        return (this.previewLoopStartSec + ((raw - this.previewLoopStartSec) % span)) * 1000;
      }
      return raw * 1000;
    }
    return this.playing && !this.isPreview ? this.getCurrentTimeMs() : this.previewCursorMs;
  }

  private startPreviewSource(buf: AudioBuffer, startSec: number, fadeInSec: number): void {
    this.fadeToken++;
    const ctx = this.ensureContext();
    this.stopSource();
    const dur = Math.max(0.1, buf.duration);
    const clampedStart = Math.max(0, Math.min(dur - 0.05, startSec));
    const loopEnd = Math.min(dur, clampedStart + PREVIEW_LOOP_SPAN_SEC);
    const loopStart = loopEnd - clampedStart >= 4 ? clampedStart : Math.max(0, loopEnd - 16);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;
    src.connect(this.musicGain!);
    const t = ctx.currentTime;
    this.musicGain!.gain.cancelScheduledValues(t);
    this.musicGain!.gain.setValueAtTime(0.0001, t);
    this.musicGain!.gain.linearRampToValueAtTime(this.musicVol, t + fadeInSec);
    src.start(0, clampedStart);
    this.source = src; this.rate = 1.0;
    this.startCtxTime = t; this.startOffsetSec = clampedStart; this.pausedOffsetSec = clampedStart;
    this.previewLoopStartSec = loopStart; this.previewLoopEndSec = loopEnd;
    this.previewCursorMs = clampedStart * 1000;
    this.playing = true; this.isPreview = true;
  }

  stopPreview(fadeOutMs = 300): void {
    this.previewRequestId++; this.fadeToken++;
    this.pendingPreviewSeekMs = null;
    if (!this.isPreview || !this.ctx || !this.musicGain) { this.stop(); return; }
    this.previewCursorMs = this.getPreviewTimeMs();
    const t = this.ctx.currentTime;
    const prevSrc = this.source;
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, t);
    this.musicGain.gain.linearRampToValueAtTime(0.0001, t + fadeOutMs / 1000);
    window.setTimeout(() => {
      if (prevSrc && prevSrc !== this.source) {
        try { prevSrc.stop(); prevSrc.disconnect(); } catch { /* already stopped */ }
      }
    }, fadeOutMs + 20);
    this.source = null;
    this.playing = false;
    this.isPreview = false;
  }

  pause(): void {
    if (!this.playing) return;
    this.pausedOffsetSec = this.getCurrentTimeSec(); this.stopSource(); this.playing = false;
  }

  resume(): void {
    if (this.playing || !this.buffer) return;
    this.play(this.pausedOffsetSec * 1000, this.rate, 15);
  }

  fadeOutAndStop(fadeMs = 650): void {
    this.previewRequestId++; this.pendingPreviewSeekMs = null;
    if (!this.ctx || !this.musicGain || !this.source) { this.stop(); return; }
    const token = ++this.fadeToken, prevSrc = this.source, t = this.ctx.currentTime, ms = Math.max(0, fadeMs);
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setValueAtTime(Math.max(0.0001, this.musicGain.gain.value), t);
    this.musicGain.gain.linearRampToValueAtTime(0.0001, t + ms / 1000);
    window.setTimeout(() => {
      if (this.fadeToken === token && this.source === prevSrc) {
        this.stopSource(); this.playing = false; this.isPreview = false;
      }
    }, ms + 25);
  }

  stop(): void {
    this.previewRequestId++; this.fadeToken++; this.pendingPreviewSeekMs = null;
    this.stopSource(); this.playing = false; this.isPreview = false; this.pausedOffsetSec = 0;
  }

  getCurrentTimeSec(): number {
    if (!this.playing || !this.ctx) return this.pausedOffsetSec;
    if (this.isPreview) return this.getPreviewTimeMs() / 1000;
    return Math.max(0, this.startOffsetSec + Math.max(0, this.ctx.currentTime - this.startCtxTime) * this.rate);
  }

  getCurrentTimeMs(): number { return this.getCurrentTimeSec() * 1000; }
  isPlaying(): boolean { return this.playing; }

  /** Live FFT bands (0..1) + 128-bin Uint8Array; reuses pre-allocated buffers (zero GC). */
  getAudioSpectrum(): AudioSpectrum {
    const out = this.spectrumOut;
    const bins = this.spectrumBins;
    out.timeSec = this.isPreview ? this.getPreviewTimeMs() / 1000 : this.getCurrentTimeSec();
    if (!this.playing || !this.analyser || !this.ctx || this.ctx.state !== 'running') {
      if (!this.spectrumZeroed) { bins.fill(0); this.spectrumZeroed = true; }
      out.bass = 0; out.mid = 0; out.high = 0; out.playing = false;
      return out;
    }
    this.analyser.getByteFrequencyData(bins);
    this.spectrumZeroed = false;
    const bass = (bins[0] * 1.15 + bins[1] * 1.25 + bins[2] * 1.1 + bins[3] * 0.85 + bins[4] * 0.65) / (5 * 255);
    let midSum = 0; for (let i = 5; i <= 24; i++) midSum += bins[i];
    let highSum = 0; for (let i = 25; i <= 64; i++) highSum += bins[i];
    out.bass = bass > 1 ? 1 : bass; out.mid = midSum / (20 * 255); out.high = highSum / (40 * 255); out.playing = true;
    return out;
  }

  private stopSource(): void {
    if (!this.source) return;
    try { this.source.onended = null; this.source.stop(); this.source.disconnect(); } catch { /* noop */ }
    this.source = null;
  }
}
export const audioEngine = new AudioEngine();
