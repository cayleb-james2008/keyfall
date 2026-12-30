import { Assets, ColorMatrixFilter, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { clamp, hexToNumber, KAIROS_CYAN, KAIROS_EMBER, KAIROS_INK } from './colorUtils';
import { makeCanvas } from './proceduralPainters';

function buildVignetteTexture(): Texture {
  const [c, ctx] = makeCanvas(256, 256);
  const rad = ctx.createRadialGradient(128, 128, 22, 128, 128, 134);
  rad.addColorStop(0, 'rgba(0,0,0,0.08)');
  rad.addColorStop(0.48, 'rgba(0,0,0,0.48)');
  rad.addColorStop(0.82, 'rgba(0,0,0,0.92)');
  rad.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

export class StageBackdrop {
  public readonly container = new Container();
  private readonly groundGfx = new Graphics();
  private readonly dimOverlay = new Graphics();
  private readonly vignetteSprite: Sprite;
  private readonly vignetteTex: Texture;
  private readonly archGfx = new Graphics();
  private readonly pulseGfx = new Graphics();
  private readonly desatFilter = new ColorMatrixFilter();

  private sprite: Sprite | null = null;
  private coverTex: Texture | null = null;
  private currentUrl: string | undefined;
  private disposed = false;
  private width = 1280;
  private height = 720;
  private stageBgHex = '#000000';
  private dim = 0.78;
  private reduceMotion = false;
  private accentColor = KAIROS_CYAN;

  // Playfield rectangle used to anchor flanking architectural telemetry rails.
  private pfX = 424;
  private pfY = 0;
  private pfW = 432;
  private pfH = 720;
  private leftGap = 22;
  private rightGap = 22;

  // Smoothed bass telemetry state (zero per-frame allocations).
  private smoothBass = 0;
  private readonly barHistory = new Float32Array(28);
  private historyAccum = 0;

  constructor(stageBgHex: string, dim: number, coverUrl?: string, reduceMotion = false) {
    this.stageBgHex = stageBgHex;
    this.dim = dim;
    this.reduceMotion = reduceMotion;
    this.desatFilter.saturate(-0.76, false);
    this.desatFilter.brightness(0.76, true);

    this.vignetteTex = buildVignetteTexture();
    this.vignetteSprite = new Sprite(this.vignetteTex);
    this.vignetteSprite.alpha = 0.96;

    this.container.addChild(this.groundGfx, this.dimOverlay, this.vignetteSprite, this.archGfx, this.pulseGfx);
    if (coverUrl) void this.setCoverUrl(coverUrl);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) {
      this.smoothBass = 0;
      this.barHistory.fill(0);
      this.pulseGfx.clear();
    }
  }

  setAccent(hex: string): void {
    this.accentColor = hexToNumber(hex, KAIROS_CYAN);
  }

  setPlayfieldRect(x: number, y: number, w: number, h: number, leftGap = 22, rightGap = 22): void {
    if (
      Math.abs(x - this.pfX) < 1 &&
      Math.abs(y - this.pfY) < 1 &&
      Math.abs(w - this.pfW) < 1 &&
      Math.abs(h - this.pfH) < 1 &&
      Math.abs(leftGap - this.leftGap) < 1 &&
      Math.abs(rightGap - this.rightGap) < 1
    ) {
      return;
    }
    this.pfX = x;
    this.pfY = y;
    this.pfW = w;
    this.pfH = h;
    this.leftGap = leftGap;
    this.rightGap = rightGap;
    this.redrawArchitecture();
  }

  async setCoverUrl(url?: string): Promise<void> {
    if (url === this.currentUrl) return;
    this.currentUrl = url;
    this.coverTex = null;
    if (!url) {
      if (this.sprite) this.sprite.visible = false;
      return;
    }
    try {
      const tex = await Assets.load<Texture>(url);
      if (this.disposed || !tex || url !== this.currentUrl) return;
      this.coverTex = tex;
      this.syncTexture(null);
    } catch {
      // Pure black arena remains active when cover art fails to load.
    }
  }

  syncTexture(skinBackdrop: Texture | null): void {
    const tex = skinBackdrop ?? this.coverTex;
    if (!tex) {
      if (this.sprite) this.sprite.visible = false;
      return;
    }
    if (!this.sprite) {
      this.sprite = new Sprite(tex);
      this.sprite.anchor.set(0.5);
      this.sprite.filters = [this.desatFilter];
      this.container.addChildAt(this.sprite, 1);
    } else if (this.sprite.texture !== tex) {
      this.sprite.texture = tex;
    }
    this.sprite.visible = true;
    this.sprite.alpha = clamp(1 - this.dim * 0.72, 0.08, 0.48);
    this.fitSprite();
  }

  private fitSprite(): void {
    if (!this.sprite) return;
    const sc = Math.max(
      this.width / Math.max(1, this.sprite.texture.width),
      this.height / Math.max(1, this.sprite.texture.height),
    );
    this.sprite.scale.set(sc);
    this.sprite.position.set(this.width / 2, this.height / 2);
  }

  private redrawArchitecture(): void {
    const g = this.archGfx;
    g.clear();

    const w = this.width;
    const h = this.height;
    const grid = 84;
    const leftEdge = Math.floor(this.pfX);
    const rightEdge = Math.ceil(this.pfX + this.pfW);

    // Subtle Kairos drafting '+' crosshair field outside the active playfield.
    for (let y = 48; y < h - 36; y += grid) {
      for (let x = 44; x < w - 36; x += grid) {
        if (x > leftEdge - this.leftGap - 8 && x < rightEdge + this.rightGap + 8) continue;
        const edgeFade = clamp(1 - Math.abs(x - w / 2) / (w * 0.56), 0.25, 1);
        const a = 0.13 * edgeFade;
        g.moveTo(x - 3, y).lineTo(x + 3, y).stroke({ width: 1, color: KAIROS_INK, alpha: a });
        g.moveTo(x, y - 3).lineTo(x, y + 3).stroke({ width: 1, color: KAIROS_INK, alpha: a });
      }
    }

    // Flanking architectural telemetry rails on left and right of playfield.
    const leftRailX = leftEdge - this.leftGap;
    const rightRailX = rightEdge + this.rightGap;
    const topY = Math.max(66, this.pfY + 18);
    const botY = Math.min(h - 54, this.pfY + this.pfH - 18);
    if (botY <= topY + 60) return;

    const drawSideRail = (rx: number, dir: -1 | 1) => {
      if (rx < 28 || rx > w - 28) return;
      g.moveTo(rx, topY).lineTo(rx, botY).stroke({ width: 1, color: KAIROS_INK, alpha: 0.14 });
      // Top & bottom cap ticks
      g.moveTo(rx, topY).lineTo(rx + dir * 10, topY).stroke({ width: 1.5, color: KAIROS_INK, alpha: 0.42 });
      g.moveTo(rx, botY).lineTo(rx + dir * 10, botY).stroke({ width: 1.5, color: KAIROS_INK, alpha: 0.42 });

      const step = 16;
      let idx = 0;
      for (let y = topY; y <= botY; y += step) {
        const major = idx % 6 === 0;
        const mid = idx % 3 === 0;
        const len = major ? 10 : mid ? 6 : 3;
        g.moveTo(rx, y).lineTo(rx + dir * len, y).stroke({
          width: major ? 1.2 : 1,
          color: major ? KAIROS_INK : 0x868e95,
          alpha: major ? 0.3 : 0.14,
        });
        idx++;
      }
    };

    drawSideRail(leftRailX, -1);
    drawSideRail(rightRailX, 1);
  }

  update(bassEnergy = 0, songTimeMs = 0, dtSeconds = 0.016): void {
    const g = this.pulseGfx;
    g.clear();
    if (this.reduceMotion) return;

    const target = clamp(bassEnergy, 0, 1);
    const rate = target > this.smoothBass ? 0.45 : 0.14;
    this.smoothBass += (target - this.smoothBass) * rate;

    this.historyAccum += dtSeconds;
    if (this.historyAccum >= 0.045) {
      this.historyAccum = 0;
      for (let i = this.barHistory.length - 1; i > 0; i--) {
        this.barHistory[i] = this.barHistory[i - 1];
      }
      const wave = 0.08 + 0.06 * Math.sin(songTimeMs * 0.0042);
      this.barHistory[0] = clamp(this.smoothBass * 0.88 + wave, 0.04, 1);
    }

    const leftEdge = Math.floor(this.pfX);
    const rightEdge = Math.ceil(this.pfX + this.pfW);
    const leftRailX = leftEdge - this.leftGap;
    const rightRailX = rightEdge + this.rightGap;
    const topY = Math.max(72, this.pfY + 24);
    const botY = Math.min(this.height - 60, this.pfY + this.pfH - 24);
    const span = botY - topY;
    if (span < 80) return;

    const count = this.barHistory.length;
    const step = span / (count - 1);
    const maxLen = Math.min(54, Math.max(20, leftRailX - 36));
    const accent = this.smoothBass > 0.52 ? KAIROS_EMBER : this.accentColor;

    // Symmetric bass-reactive drafting hairlines radiating from both telemetry rails.
    for (let i = 0; i < count; i++) {
      const y = topY + i * step;
      const distFromMid = Math.abs(i / (count - 1) - 0.5) * 2;
      const envelope = 1 - distFromMid * 0.55;
      const amp = this.barHistory[i] * envelope;
      const len = 4 + amp * maxLen;
      const alpha = 0.08 + amp * 0.34;
      const col = i === 0 || (amp > 0.62 && i % 4 === 0) ? accent : KAIROS_INK;

      if (leftRailX > 36) {
        g.moveTo(leftRailX - 12, y).lineTo(leftRailX - 12 - len, y).stroke({ width: 1, color: col, alpha });
      }
      if (rightRailX < this.width - 36) {
        g.moveTo(rightRailX + 12, y).lineTo(rightRailX + 12 + len, y).stroke({ width: 1, color: col, alpha });
      }
    }

    // Subtle synchronized precision datum marker gliding along the rails.
    const scanT = ((songTimeMs * 0.00018) % 1 + 1) % 1;
    const scanY = topY + scanT * span;
    if (leftRailX > 36) {
      g.rect(leftRailX - 4, scanY - 1, 5, 2).fill({ color: KAIROS_EMBER, alpha: 0.6 + this.smoothBass * 0.35 });
    }
    if (rightRailX < this.width - 36) {
      g.rect(rightRailX - 1, scanY - 1, 5, 2).fill({ color: KAIROS_EMBER, alpha: 0.6 + this.smoothBass * 0.35 });
    }
  }

  resize(width: number, height: number, stageBgHex: string, dim: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.stageBgHex = stageBgHex;
    this.dim = clamp(dim, 0, 1);

    this.groundGfx.clear();
    this.groundGfx.rect(0, 0, this.width, this.height).fill({ color: 0x000000, alpha: 1 });

    this.dimOverlay.clear();
    const tint = hexToNumber(this.stageBgHex, 0x000000);
    this.dimOverlay.rect(0, 0, this.width, this.height).fill({ color: tint, alpha: clamp(0.45 + this.dim * 0.5, 0.45, 0.96) });

    this.vignetteSprite.position.set(0, 0);
    this.vignetteSprite.width = this.width;
    this.vignetteSprite.height = this.height;

    if (this.sprite) {
      this.sprite.alpha = clamp(1 - this.dim * 0.72, 0.08, 0.48);
      this.fitSprite();
    }
    this.redrawArchitecture();
  }

  destroy(): void {
    this.disposed = true;
    this.vignetteTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
