import { Container, Sprite, Texture } from 'pixi.js';
import type { SongVisualSpec } from '../types/beatmap';
import { clamp, hexToNumber, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';
import { makeCanvas } from './proceduralPainters';
import { bakeBokehMoteTex, bakeEqBarTex, bakeVisualizerFilamentTex } from './vfxAmbientTextures';

const RADIAL_BARS = 48;
const CURTAIN_BARS = 24;
const RING_COUNT = 3;
const MOTE_COUNT = 20;

function buildRadialHaloTexture(): Texture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  g.addColorStop(0, 'rgba(255,255,255,0.42)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

/** Engraved Sanctum harmonic halo (feathered bloom + hairline double ring + fine notches). */
function buildRingTexture(): Texture {
  const [c, ctx] = makeCanvas(256, 256);
  const h = 128;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.arc(h, h, 110, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(h, h, 110, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.arc(h, h, 102, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.58)'; ctx.lineWidth = 1.1;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = i % 6 === 0 ? 96 : 104;
    ctx.beginPath();
    ctx.moveTo(h + Math.cos(a) * r0, h + Math.sin(a) * r0);
    ctx.lineTo(h + Math.cos(a) * 116, h + Math.sin(a) * 116);
    ctx.stroke();
  }
  return Texture.from(c);
}

interface Mote { x: number; y: number; speed: number; drift: number; phase: number; size: number; sprite: Sprite; }

/**
 * Zero-GC additive optical visualizer behind the highway:
 * - Tapered glowing FFT filaments (replaces blocky white sticks)
 * - Soft feathered horizontal mirror ribbons
 * - Engraved Sanctum harmonic pulse rings
 * - 20 calm drifting bokeh dust motes
 */
export class SongVisualsLayer {
  public readonly container = new Container();
  private readonly haloTex: Texture;
  private readonly ringTex: Texture;
  private readonly filamentTex: Texture;
  private readonly ribbonTex: Texture;
  private readonly moteTex: Texture;
  private readonly haloSprite: Sprite;
  private readonly radialBars: Sprite[] = [];
  private readonly leftBars: Sprite[] = [];
  private readonly rightBars: Sprite[] = [];
  private readonly rings: Sprite[] = [];
  private readonly motes: Mote[] = [];
  private readonly smoothedBins = new Float32Array(RADIAL_BARS);

  private spec: SongVisualSpec = {
    theme: 'cover-halo', primary: '#38BDF8', secondary: '#F4F2ED', accent: '#FF3D2E',
    bgTint: '#050507', bloom: 0.62, bpm: 120,
  };
  private primaryCol = KF_CYAN; private secondaryCol = KF_INK; private accentCol = KF_VERMILION;
  private width = 1280; private height = 720; private reduceMotion = false; private videoMode = false;
  private smoothBass = 0; private smoothMid = 0; private smoothHigh = 0;

  constructor() {
    this.container.eventMode = 'none';
    this.haloTex = buildRadialHaloTexture();
    this.ringTex = buildRingTexture();
    this.filamentTex = bakeVisualizerFilamentTex();
    this.ribbonTex = bakeEqBarTex();
    this.moteTex = bakeBokehMoteTex();

    this.haloSprite = new Sprite(this.haloTex);
    this.haloSprite.anchor.set(0.5); this.haloSprite.blendMode = 'add';
    this.container.addChild(this.haloSprite);

    for (let i = 0; i < MOTE_COUNT; i++) {
      const sprite = new Sprite(this.moteTex);
      sprite.anchor.set(0.5); sprite.blendMode = 'add';
      sprite.tint = i % 3 === 0 ? 0xd6c390 : 0x7f9df2;
      this.container.addChild(sprite);
      this.motes.push({
        x: ((i * 73) % 100) / 100, y: ((i * 41) % 100) / 100,
        speed: 0.012 + ((i * 19) % 10) * 0.0022, drift: 0.008 + (i % 5) * 0.004,
        phase: i * 1.37, size: 6 + (i % 5) * 3.5, sprite,
      });
    }

    for (let i = 0; i < RING_COUNT; i++) {
      const r = new Sprite(this.ringTex);
      r.anchor.set(0.5); r.blendMode = 'add'; r.visible = false;
      this.rings.push(r); this.container.addChild(r);
    }
    for (let i = 0; i < RADIAL_BARS; i++) {
      const sp = new Sprite(this.filamentTex);
      sp.anchor.set(0.5, 1); sp.blendMode = 'add';
      sp.rotation = (Math.PI * 2 * i) / RADIAL_BARS; sp.visible = false;
      this.radialBars.push(sp); this.container.addChild(sp);
    }
    for (let i = 0; i < CURTAIN_BARS; i++) {
      const l = new Sprite(this.ribbonTex); l.anchor.set(0, 0.5); l.blendMode = 'add'; l.visible = false;
      const r = new Sprite(this.ribbonTex); r.anchor.set(1, 0.5); r.blendMode = 'add'; r.visible = false;
      this.leftBars.push(l); this.rightBars.push(r);
      this.container.addChild(l, r);
    }
  }

  setSpec(spec?: SongVisualSpec): void {
    if (!spec) return;
    this.spec = spec;
    this.primaryCol = hexToNumber(spec.primary, KF_CYAN);
    this.secondaryCol = hexToNumber(spec.secondary, KF_INK);
    this.accentCol = hexToNumber(spec.accent, KF_VERMILION);
  }

  setVideoMode(active: boolean): void { this.videoMode = active; }
  setReduceMotion(value: boolean): void { this.reduceMotion = value; if (value) this.hideAll(); }

  private hideAll(): void {
    this.haloSprite.visible = false;
    for (let i = 0; i < this.motes.length; i++) this.motes[i].sprite.visible = false;
    for (let i = 0; i < this.rings.length; i++) this.rings[i].visible = false;
    for (let i = 0; i < this.radialBars.length; i++) this.radialBars[i].visible = false;
    for (let i = 0; i < this.leftBars.length; i++) { this.leftBars[i].visible = false; this.rightBars[i].visible = false; }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.haloSprite.position.set(this.width * 0.5, this.height * 0.5);
    for (let i = 0; i < this.rings.length; i++) this.rings[i].position.set(this.width * 0.5, this.height * 0.5);
  }

  private sampleBins(fftBins: Uint8Array | undefined, b: number, m: number, h: number, tSec: number, dt: number): void {
    const decay = clamp(dt * 11, 0.08, 0.34);
    const len = fftBins ? fftBins.length : 0;
    for (let i = 0; i < RADIAL_BARS; i++) {
      let target: number;
      if (len > 4) {
        const idx = Math.min(len - 1, Math.floor((i / RADIAL_BARS) * (len * 0.72)));
        target = fftBins![idx] / 255;
      } else {
        const f = i / (RADIAL_BARS - 1);
        const energy = f < 0.33 ? b : f < 0.68 ? m : h;
        target = clamp(energy * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 3.4 + i * 0.7))), 0.02, 1);
      }
      const prev = this.smoothedBins[i];
      this.smoothedBins[i] = prev + (target - prev) * (target > prev ? 0.48 : decay);
    }
  }

  update(bassEnergy: number, midEnergy: number, songTimeMs: number, dtSeconds: number, fftBins?: Uint8Array, highEnergy?: number): void {
    if (this.reduceMotion) return;
    const dt = clamp(dtSeconds, 0.001, 0.05);
    const bass = clamp(bassEnergy, 0, 1);
    const mid = clamp(midEnergy, 0, 1);
    const high = clamp(highEnergy ?? mid * 0.7, 0, 1);
    this.smoothBass += (bass - this.smoothBass) * (bass > this.smoothBass ? 0.44 : 0.14);
    this.smoothMid += (mid - this.smoothMid) * (mid > this.smoothMid ? 0.38 : 0.14);
    this.smoothHigh += (high - this.smoothHigh) * (high > this.smoothHigh ? 0.42 : 0.16);
    const b = this.smoothBass, m = this.smoothMid, tSec = songTimeMs * 0.001;
    this.sampleBins(fftBins, b, m, this.smoothHigh, tSec, dt);

    const bloom = clamp(this.spec.bloom || 0.62, 0.25, 0.92) * (this.videoMode ? 0.48 : 1);
    const cx = this.width * 0.5, cy = this.height * 0.5, theme = this.spec.theme;

    const haloSize = Math.min(this.width, this.height) * (0.98 + b * 0.32);
    this.haloSprite.visible = true; this.haloSprite.width = haloSize; this.haloSprite.height = haloSize;
    this.haloSprite.tint = b > 0.58 ? this.accentCol : this.primaryCol;
    this.haloSprite.alpha = clamp((0.14 + b * 0.26) * bloom, 0.06, 0.44);

    // Calm peripheral bokeh dust motes
    for (let i = 0; i < MOTE_COUNT; i++) {
      const mt = this.motes[i];
      mt.y -= mt.speed * dt * (1 + b * 0.6);
      if (mt.y < -0.05) mt.y = 1.05;
      const mx = (mt.x + Math.sin(tSec * 0.5 + mt.phase) * mt.drift) * this.width;
      const my = mt.y * this.height;
      mt.sprite.position.set(mx, my);
      mt.sprite.width = mt.size; mt.sprite.height = mt.size;
      mt.sprite.alpha = clamp((0.08 + 0.12 * (0.5 + 0.5 * Math.sin(tSec * 1.4 + mt.phase)) + b * 0.06) * bloom, 0.04, 0.26);
      mt.sprite.visible = true;
    }

    const useMirror = theme === 'cover-mirror';
    const usePulse = theme === 'cover-pulse' || theme === 'horizon-pulse' || theme === 'vinyl-orbit';
    const useRadial = !useMirror && !usePulse;

    const innerR = Math.min(this.width, this.height) * 0.28;
    const maxLen = Math.min(this.width, this.height) * 0.16;
    const spin = tSec * 0.07;
    for (let i = 0; i < RADIAL_BARS; i++) {
      const sp = this.radialBars[i];
      if (!useRadial) { sp.visible = false; continue; }
      const amp = this.smoothedBins[i];
      const ang = (Math.PI * 2 * i) / RADIAL_BARS + spin;
      const barR = innerR + b * 12;
      sp.position.set(cx + Math.sin(ang) * barR, cy - Math.cos(ang) * barR);
      sp.rotation = ang;
      sp.width = 7 + amp * 4;
      sp.height = 10 + amp * maxLen;
      sp.tint = amp > 0.62 ? this.accentCol : i % 2 === 0 ? this.primaryCol : this.secondaryCol;
      sp.alpha = clamp((0.18 + amp * 0.48) * bloom, 0.06, 0.64);
      sp.visible = true;
    }

    const stepY = this.height / CURTAIN_BARS;
    const curtainMaxW = Math.min(200, this.width * 0.17);
    for (let i = 0; i < CURTAIN_BARS; i++) {
      const l = this.leftBars[i], r = this.rightBars[i];
      if (!useMirror) { l.visible = false; r.visible = false; continue; }
      const amp = (this.smoothedBins[i * 2] + this.smoothedBins[i * 2 + 1]) * 0.5;
      const y = (i + 0.5) * stepY;
      const len = 14 + amp * curtainMaxW;
      const col = amp > 0.6 ? this.accentCol : this.primaryCol;
      const alpha = clamp((0.16 + amp * 0.46) * bloom, 0.06, 0.58);
      l.position.set(0, y); l.width = len; l.height = Math.max(4, stepY * 0.42); l.tint = col; l.alpha = alpha; l.visible = true;
      r.position.set(this.width, y); r.width = len; r.height = l.height; r.tint = col; r.alpha = alpha; r.visible = true;
    }

    const bpm = Math.max(60, Math.min(240, this.spec.bpm || 120));
    const frac = (tSec * (bpm / 60)) % 1;
    const maxRing = Math.hypot(this.width, this.height) * 0.62;
    for (let i = 0; i < RING_COUNT; i++) {
      const ring = this.rings[i];
      if (!usePulse && i > 0) { ring.visible = false; continue; }
      const phase = (frac + i / RING_COUNT) % 1;
      const size = Math.min(this.width, this.height) * 0.36 + phase * maxRing;
      ring.width = size; ring.height = size;
      ring.rotation = (i % 2 === 0 ? 1 : -1) * tSec * 0.05;
      ring.tint = i === 0 ? this.accentCol : this.primaryCol;
      ring.alpha = clamp((1 - phase) * (0.12 + b * 0.28) * bloom, 0.02, 0.38);
      ring.visible = true;
    }
  }

  destroy(): void {
    this.haloTex.destroy(true);
    this.ringTex.destroy(true);
    this.filamentTex.destroy(true);
    this.ribbonTex.destroy(true);
    this.moteTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
