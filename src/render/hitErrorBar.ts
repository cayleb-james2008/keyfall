import { BitmapText, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { HitEvent } from '../types/replay';
import { ensureKeyfallBitmapFonts, KF_FONT_HUD_MONO } from './bitmapFonts';
import {
  clamp,
  JUDGMENT_COLORS,
  KF_CYAN,
  KF_INK,
  KF_OK,
  KF_SURFACE,
  KF_VERMILION,
  KF_WARN,
  lerp,
} from './colorUtils';
import { makeCanvas } from './proceduralPainters';

const TICK_POOL = 48;
const MEDIAN_CAP = 64;
const MAX_MS = 150;
const FADE_MS = 4200;

function bakeMarkerTex(): Texture {
  const [c, ctx] = makeCanvas(16, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(8, 12);
  ctx.lineTo(1, 1);
  ctx.lineTo(15, 1);
  ctx.closePath();
  ctx.fill();
  return Texture.from(c);
}

export class HitErrorBar {
  public readonly container = new Container();
  private readonly bg = new Graphics();
  private readonly tickLayer = new Container();
  private readonly ticks: Sprite[] = [];
  private readonly tickTimes = new Float64Array(TICK_POOL);
  private readonly markerTex: Texture;
  private readonly markerSprite: Sprite;
  private readonly leftLbl: BitmapText;
  private readonly zeroLbl: BitmapText;
  private readonly rightLbl: BitmapText;
  private readonly scratch = new Float32Array(MEDIAN_CAP);
  private medianMs = 0;
  private targetMs = 0;
  private widthPx = 280;
  private activeTickCount = 0;
  private lastEventStamp = '';

  constructor() {
    ensureKeyfallBitmapFonts();
    this.markerTex = bakeMarkerTex();
    this.markerSprite = new Sprite(this.markerTex);
    this.markerSprite.anchor.set(0.5, 1);
    this.markerSprite.scale.set(0.55);
    this.markerSprite.position.set(0, -11);
    this.markerSprite.tint = KF_INK;
    this.markerSprite.alpha = 0.95;

    for (let i = 0; i < TICK_POOL; i++) {
      const s = new Sprite(Texture.WHITE);
      s.anchor.set(0.5);
      s.width = 2;
      s.height = 14;
      s.visible = false;
      this.ticks.push(s);
      this.tickLayer.addChild(s);
    }

    const mkLabel = (text: string, ax: number, alpha: number) => {
      const t = new BitmapText({
        text,
        style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 9 },
      });
      t.anchor.set(ax, 0);
      t.tint = 0x9a9893;
      t.alpha = alpha;
      return t;
    };
    this.leftLbl = mkLabel('-150', 0, 0.7);
    this.zeroLbl = mkLabel('0ms', 0.5, 0.78);
    this.rightLbl = mkLabel('+150', 1, 0.7);

    this.container.addChild(this.bg, this.tickLayer, this.markerSprite, this.leftLbl, this.zeroLbl, this.rightLbl);
    this.redrawBase();
  }

  private redrawBase(): void {
    const w = Math.round(this.widthPx);
    const half = w / 2;
    const g = this.bg;
    g.clear();
    g.roundRect(-half, -2.5, w, 5, 2.5).fill({ color: KF_SURFACE, alpha: 0.78 });

    const drawBand = (ms: number, color: number, alpha: number) => {
      const bw = (clamp(ms, 0, MAX_MS) / MAX_MS) * half;
      g.roundRect(-bw, -2, bw * 2, 4, 2).fill({ color, alpha });
    };
    drawBand(150, KF_VERMILION, 0.34);
    drawBand(110, KF_WARN, 0.44);
    drawBand(82, KF_OK, 0.56);
    drawBand(48, KF_INK, 0.62);
    drawBand(18, KF_CYAN, 0.92);
    g.roundRect(-1, -9, 2, 18, 1).fill({ color: KF_INK, alpha: 0.96 });

    this.leftLbl.position.set(-half, 11);
    this.zeroLbl.position.set(0, 11);
    this.rightLbl.position.set(half, 11);
  }

  setWidth(widthPx: number): void {
    const next = Math.max(180, Math.round(widthPx));
    if (Math.abs(next - this.widthPx) < 1) return;
    this.widthPx = next;
    this.lastEventStamp = '';
    this.redrawBase();
  }

  update(recentErrors: readonly HitEvent[], songTimeMs: number, meanErrorMs: number): void {
    const half = this.widthPx / 2;
    const len = recentErrors.length;
    const last = len > 0 ? recentErrors[len - 1] : undefined;
    const stamp = last ? `${len}:${last.hitTimeMs}:${last.errorMs}` : '0';

    if (stamp !== this.lastEventStamp) {
      this.lastEventStamp = stamp;
      let tickIdx = 0;
      let sampleCount = 0;

      for (let i = len - 1; i >= 0 && tickIdx < TICK_POOL; i--) {
        const ev = recentErrors[i];
        if (ev.judgment === 'MISS') continue;
        const clampedErr = clamp(ev.errorMs, -MAX_MS, MAX_MS);
        const s = this.ticks[tickIdx];
        s.x = (clampedErr / MAX_MS) * half;
        s.y = 0;
        s.tint = JUDGMENT_COLORS[ev.judgment];
        s.visible = true;
        this.tickTimes[tickIdx] = ev.hitTimeMs;
        tickIdx++;
        if (sampleCount < MEDIAN_CAP) this.scratch[sampleCount++] = clampedErr;
      }
      for (let i = tickIdx; i < TICK_POOL; i++) this.ticks[i].visible = false;
      this.activeTickCount = tickIdx;

      if (sampleCount > 0) {
        for (let i = 1; i < sampleCount; i++) {
          const key = this.scratch[i];
          let j = i - 1;
          while (j >= 0 && this.scratch[j] > key) {
            this.scratch[j + 1] = this.scratch[j];
            j--;
          }
          this.scratch[j + 1] = key;
        }
        const mid = sampleCount >> 1;
        this.targetMs = sampleCount % 2 === 1 ? this.scratch[mid] : (this.scratch[mid - 1] + this.scratch[mid]) * 0.5;
      } else {
        this.targetMs = clamp(meanErrorMs, -MAX_MS, MAX_MS);
      }
    }

    for (let i = 0; i < this.activeTickCount; i++) {
      const age = songTimeMs - this.tickTimes[i];
      if (age < -100 || age > FADE_MS) {
        this.ticks[i].visible = false;
      } else {
        this.ticks[i].visible = true;
        this.ticks[i].alpha = clamp(1 - age / FADE_MS, 0.12, 0.92);
      }
    }

    this.medianMs = lerp(this.medianMs, this.targetMs, 0.2);
    this.markerSprite.x = (this.medianMs / MAX_MS) * half;
    this.markerSprite.tint = Math.abs(this.medianMs) > 24 ? KF_VERMILION : KF_INK;
  }

  destroy(): void {
    this.markerTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
