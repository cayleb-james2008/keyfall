import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { SongVisualSpec } from '../types/beatmap';
import type { VisualMode } from '../types/skin';
import { clamp, hexToNumber, KF_GROUND, KF_INK, KF_VERMILION } from './colorUtils';
import { makeCanvas } from './proceduralPainters';
import { SongVisualsLayer } from './songVisuals';
import { bakeEqBarTex } from './vfxAmbientTextures';

const EQ_BANDS = 32;

function buildVignetteTexture(): Texture {
  const [c, ctx] = makeCanvas(256, 256);
  const rad = ctx.createRadialGradient(128, 128, 36, 128, 128, 146);
  rad.addColorStop(0, 'rgba(5,5,7,0.04)');
  rad.addColorStop(0.55, 'rgba(5,5,7,0.34)');
  rad.addColorStop(0.86, 'rgba(5,5,7,0.78)');
  rad.addColorStop(1, 'rgba(5,5,7,0.96)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

/** Loads a crisp full-screen album cover texture (no heavy smear blur!). */
function loadCrispCoverTexture(url: string): Promise<Texture | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.min(1280, Math.max(512, img.naturalWidth));
        const h = Math.round((w / Math.max(1, img.naturalWidth)) * Math.max(1, img.naturalHeight));
        const [c, ctx] = makeCanvas(w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(Texture.from(c));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export class StageBackdrop {
  public readonly container = new Container();
  private readonly groundGfx = new Graphics();
  private readonly dimOverlay = new Graphics();
  private readonly vignetteSprite: Sprite;
  private readonly vignetteTex: Texture;
  private readonly eqTex: Texture;
  private readonly eqLayer = new Container();
  private readonly eqLeftPool: Sprite[] = [];
  private readonly eqRightPool: Sprite[] = [];
  private readonly visualsLayer = new SongVisualsLayer();

  private sprite: Sprite | null = null;
  private coverTex: Texture | null = null;
  private ownedCoverTex: Texture | null = null;
  private currentUrl: string | undefined;
  private disposed = false;
  private width = 1280;
  private height = 720;
  private stageBgHex = '#050507';
  private dim = 0.72;
  private reduceMotion = false;
  private showEqualizer = true;
  private videoActive = false;
  private visualMode: VisualMode = 'album-glow';
  private accentColor = KF_VERMILION;

  // Highway bounds used to flank stereo audio-reactive sprite filaments.
  private pfX = 424;
  private pfY = 0;
  private pfW = 432;
  private pfH = 720;
  private leftGap = 16;
  private rightGap = 16;
  private maxFilamentPx = 44;

  // Pre-allocated audio smoothing buffers (zero GC per frame).
  private smoothBass = 0;
  private smoothMid = 0;
  private readonly eqLevels = new Float32Array(EQ_BANDS);
  private readonly eqEnvelope = new Float32Array(EQ_BANDS);

  constructor(stageBgHex: string, dim: number, coverUrl?: string, reduceMotion = false) {
    this.stageBgHex = stageBgHex; this.dim = dim; this.reduceMotion = reduceMotion;
    this.eqTex = bakeEqBarTex();
    for (let i = 0; i < EQ_BANDS; i++) {
      const u = (i / (EQ_BANDS - 1)) * 2 - 1;
      this.eqEnvelope[i] = Math.exp(-u * u * 2.1);
      const l = new Sprite(this.eqTex); l.anchor.set(1, 0.5); l.blendMode = 'add'; l.visible = false;
      const r = new Sprite(this.eqTex); r.anchor.set(0, 0.5); r.blendMode = 'add'; r.visible = false;
      this.eqLeftPool.push(l); this.eqRightPool.push(r); this.eqLayer.addChild(l, r);
    }
    this.vignetteTex = buildVignetteTexture();
    this.vignetteSprite = new Sprite(this.vignetteTex);
    this.vignetteSprite.alpha = 0.9;
    this.container.addChild(this.groundGfx, this.dimOverlay, this.visualsLayer.container, this.vignetteSprite, this.eqLayer);
    this.applyVisibilityMode();
    if (coverUrl) void this.setCoverUrl(coverUrl);
  }

  setVisuals(spec?: SongVisualSpec): void { this.visualsLayer.setSpec(spec); }
  setVideoActive(active: boolean): void { this.videoActive = active; this.applyVisibilityMode(); }
  setVisualMode(mode: VisualMode): void { this.visualMode = mode; this.applyVisibilityMode(); }

  private applyVisibilityMode(): void {
    const passThrough = this.videoActive && this.visualMode === 'video';
    this.groundGfx.visible = !passThrough;
    if (this.sprite) this.sprite.visible = !passThrough && this.visualMode !== 'minimal' && Boolean(this.sprite.texture);
    this.visualsLayer.setVideoMode(passThrough);
    this.visualsLayer.container.visible = this.visualMode !== 'minimal' && !this.reduceMotion;
    this.redrawDimOverlay();
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value; this.visualsLayer.setReduceMotion(value);
    if (value) { this.smoothBass = 0; this.smoothMid = 0; this.eqLevels.fill(0); this.hideEq(); }
    this.applyVisibilityMode();
  }

  setShowEqualizer(value: boolean): void { this.showEqualizer = value; if (!value) this.hideEq(); }
  private hideEq(): void { for (let i = 0; i < EQ_BANDS; i++) { this.eqLeftPool[i].visible = false; this.eqRightPool[i].visible = false; } }
  setAccent(hex: string): void { this.accentColor = hexToNumber(hex, KF_VERMILION); }

  setPlayfieldRect(x: number, y: number, w: number, h: number, leftGap = 16, rightGap = 16, maxFilamentPx = 44): void {
    this.pfX = x; this.pfY = y; this.pfW = w; this.pfH = h;
    this.leftGap = leftGap; this.rightGap = rightGap;
    this.maxFilamentPx = clamp(maxFilamentPx, 12, 52);
  }

  async setCoverUrl(url?: string): Promise<void> {
    if (url === this.currentUrl) return;
    this.currentUrl = url;
    this.releaseOwnedCover();
    this.coverTex = null;
    if (!url) { if (this.sprite) this.sprite.visible = false; return; }

    const crisp = await loadCrispCoverTexture(url);
    if (this.disposed || url !== this.currentUrl) { crisp?.destroy(true); return; }
    if (crisp) {
      this.ownedCoverTex = crisp;
      this.coverTex = crisp;
      this.syncTexture(null);
      return;
    }
    try {
      const tex = await Assets.load<Texture>(url);
      if (this.disposed || !tex || url !== this.currentUrl) return;
      this.coverTex = tex;
      this.syncTexture(null);
    } catch { /* Anechoic ground remains active when cover art fails to load. */ }
  }

  private releaseOwnedCover(): void {
    if (this.ownedCoverTex) {
      if (this.sprite && this.sprite.texture === this.ownedCoverTex) this.sprite.visible = false;
      this.ownedCoverTex.destroy(true);
      this.ownedCoverTex = null;
    }
  }

  syncTexture(skinBackdrop: Texture | null): void {
    const tex = skinBackdrop ?? this.coverTex;
    if (!tex) { if (this.sprite) this.sprite.visible = false; return; }
    if (!this.sprite) {
      this.sprite = new Sprite(tex);
      this.sprite.anchor.set(0.5);
      this.container.addChildAt(this.sprite, 1);
    } else if (this.sprite.texture !== tex) {
      this.sprite.texture = tex;
    }
    this.sprite.alpha = 0.92;
    this.fitSprite(1.03);
    this.applyVisibilityMode();
  }

  private fitSprite(zoom = 1.03): void {
    if (!this.sprite) return;
    const sc = Math.max(
      this.width / Math.max(1, this.sprite.texture.width),
      this.height / Math.max(1, this.sprite.texture.height),
    ) * zoom;
    this.sprite.scale.set(sc);
    this.sprite.position.set(this.width * 0.5, this.height * 0.5);
  }

  update(bassEnergy = 0, songTimeMs = 0, dtSeconds = 0.016, midEnergy?: number, fftBins?: Uint8Array, highEnergy?: number): void {
    const dt = clamp(dtSeconds, 0.001, 0.05);
    const bass = clamp(bassEnergy, 0, 1);
    const transient = clamp(bass - this.smoothBass, 0, 1);
    const mid = midEnergy !== undefined ? clamp(midEnergy, 0, 1) : clamp(bass * 0.55 + transient * 1.6, 0, 1);
    this.smoothBass += (bass - this.smoothBass) * (bass > this.smoothBass ? 0.42 : 0.12);
    this.smoothMid += (mid - this.smoothMid) * (mid > this.smoothMid ? 0.38 : 0.14);

    if (!this.reduceMotion && this.visualMode !== 'minimal') {
      if (this.sprite && this.sprite.visible) this.fitSprite(1.03 + this.smoothBass * 0.05);
      this.visualsLayer.update(this.smoothBass, this.smoothMid, songTimeMs, dt, fftBins, highEnergy);
    }

    if (this.reduceMotion || !this.showEqualizer) { this.hideEq(); return; }

    const leftBase = Math.floor(this.pfX) - this.leftGap;
    const rightBase = Math.ceil(this.pfX + this.pfW) + this.rightGap;
    const topY = Math.max(96, this.pfY + this.pfH * 0.16);
    const botY = Math.min(this.height - 96, this.pfY + this.pfH * 0.82);
    const span = botY - topY;
    const maxLen = Math.min(this.maxFilamentPx, Math.max(0, Math.min(leftBase - 24, this.width - rightBase - 24)));
    if (span < 80 || maxLen < 12) { this.hideEq(); return; }

    const tSec = songTimeMs * 0.001;
    const step = span / (EQ_BANDS - 1);
    const decay = clamp(dt * 12, 0.08, 0.35);
    const binLen = fftBins ? fftBins.length : 0;

    for (let i = 0; i < EQ_BANDS; i++) {
      let target: number;
      if (binLen > 4) {
        const idx = Math.min(binLen - 1, Math.floor((i / EQ_BANDS) * (binLen * 0.72)));
        target = clamp((fftBins![idx] / 255) * (0.65 + 0.35 * this.eqEnvelope[i]), 0.03, 1);
      } else {
        const frac = i / (EQ_BANDS - 1);
        const mix = frac < 0.5 ? this.smoothBass : this.smoothMid;
        const harm = 0.5 + 0.5 * Math.sin(tSec * (2.6 + frac * 3.8) + i * 0.62);
        target = clamp((0.05 + mix * (0.45 + 0.55 * harm)) * this.eqEnvelope[i], 0.03, 1);
      }
      this.eqLevels[i] += (target - this.eqLevels[i]) * (target > this.eqLevels[i] ? 0.44 : decay);
      const amp = this.eqLevels[i];
      const y = Math.round(topY + i * step);
      const len = 3 + amp * maxLen;
      const alpha = 0.1 + amp * 0.38;
      const col = amp > 0.54 && i % 3 === 0 ? this.accentColor : KF_INK;
      const l = this.eqLeftPool[i];
      const r = this.eqRightPool[i];
      l.position.set(leftBase, y); l.width = len; l.height = 3.5; l.tint = col; l.alpha = alpha; l.visible = leftBase > 28;
      r.position.set(rightBase, y); r.width = len; r.height = 3.5; r.tint = col; r.alpha = alpha; r.visible = rightBase < this.width - 28;
    }
  }

  private redrawDimOverlay(): void {
    this.dimOverlay.clear();
    const tint = hexToNumber(this.stageBgHex, KF_GROUND);
    const passThroughVideo = this.videoActive && this.visualMode === 'video';
    const alpha = passThroughVideo
      ? clamp(this.dim * 0.72, 0.16, 0.82)
      : clamp(0.18 + this.dim * 0.68, 0.18, 0.96);
    this.dimOverlay.rect(0, 0, this.width, this.height).fill({ color: tint, alpha });
  }

  resize(width: number, height: number, stageBgHex: string, dim: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.stageBgHex = stageBgHex;
    this.dim = clamp(dim, 0, 1);
    this.groundGfx.clear().rect(0, 0, this.width, this.height).fill({ color: KF_GROUND, alpha: 1 });
    this.visualsLayer.resize(this.width, this.height);
    this.redrawDimOverlay();
    this.vignetteSprite.position.set(0, 0);
    this.vignetteSprite.width = this.width;
    this.vignetteSprite.height = this.height;
    if (this.sprite) this.fitSprite(1.03 + this.smoothBass * 0.05);
  }

  destroy(): void {
    this.disposed = true;
    this.releaseOwnedCover();
    this.visualsLayer.destroy();
    this.eqTex.destroy(true);
    this.vignetteTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
