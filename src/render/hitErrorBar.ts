import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { HitEvent } from '../types/replay';
import {
  clamp,
  FONT_MONO,
  JUDGMENT_COLORS,
  KAIROS_CYAN,
  KAIROS_EMBER,
  KAIROS_INK,
  KAIROS_UP,
  lerp,
} from './colorUtils';

export class HitErrorBar {
  public readonly container = new Container();
  private readonly bg = new Graphics();
  private readonly ticks = new Graphics();
  private readonly marker = new Graphics();
  private readonly leftLbl: Text;
  private readonly zeroLbl: Text;
  private readonly rightLbl: Text;
  private avgMs = 0;
  private widthPx = 288;
  private readonly maxMs = 150;

  constructor() {
    const labelStyle = new TextStyle({
      fontFamily: FONT_MONO,
      fontSize: 9,
      fill: '#7E848C',
    });
    this.leftLbl = new Text({ text: '-150', style: labelStyle });
    this.zeroLbl = new Text({ text: '0ms', style: labelStyle });
    this.rightLbl = new Text({ text: '+150', style: labelStyle });
    this.leftLbl.anchor.set(0, 0);
    this.zeroLbl.anchor.set(0.5, 0);
    this.rightLbl.anchor.set(1, 0);

    this.container.addChild(this.bg, this.ticks, this.marker, this.leftLbl, this.zeroLbl, this.rightLbl);
    this.redrawBase();
  }

  private redrawBase(): void {
    const w = Math.round(this.widthPx);
    const half = w / 2;
    const padX = 10;
    const g = this.bg;
    g.clear();

    // Sharp zero-radius Kairos instrument backing plate + top/bottom drafting hairlines.
    g.rect(-half - padX, -15, w + padX * 2, 37).fill({ color: 0x040507, alpha: 0.88 });
    g.moveTo(-half - padX, -15).lineTo(half + padX, -15).stroke({ width: 1, color: KAIROS_INK, alpha: 0.14 });
    g.moveTo(-half - padX, 22).lineTo(half + padX, 22).stroke({ width: 1, color: KAIROS_INK, alpha: 0.14 });

    // Bright end-cap vertical brackets at -150ms and +150ms.
    g.rect(-half - 1, -8, 1.5, 16).fill({ color: KAIROS_INK, alpha: 0.65 });
    g.rect(half - 0.5, -8, 1.5, 16).fill({ color: KAIROS_INK, alpha: 0.65 });

    // Main horizontal ruler spine.
    g.moveTo(-half, 2).lineTo(half, 2).stroke({ width: 1, color: KAIROS_INK, alpha: 0.32 });

    // Precision graduated ruler ticks (minor every 12.5ms, major every 50ms).
    const minorSteps = 24;
    for (let i = 0; i <= minorSteps; i++) {
      const t = i / minorSteps;
      const x = Math.round(-half + t * w) + 0.5;
      const isCenter = i === minorSteps / 2;
      if (isCenter) continue;
      const isMajor = i % 4 === 0;
      const h = isMajor ? 8 : 4;
      g.moveTo(x, 2 - h).lineTo(x, 2).stroke({
        width: 1,
        color: KAIROS_INK,
        alpha: isMajor ? 0.58 : 0.24,
      });
    }

    // Razor-thin judgment window bands tucked cleanly beneath the ruler spine.
    const drawBand = (ms: number, color: number, alpha: number) => {
      const bw = (clamp(ms, 0, this.maxMs) / this.maxMs) * half;
      g.rect(-bw, 3, bw * 2, 3).fill({ color, alpha });
    };
    drawBand(150, KAIROS_EMBER, 0.45);
    drawBand(110, 0xf5a524, 0.48);
    drawBand(82, KAIROS_UP, 0.52);
    drawBand(48, KAIROS_INK, 0.58);
    drawBand(18, KAIROS_CYAN, 0.85);

    // Bright center 0ms pure-white calibration needle.
    g.rect(-1, -11, 2, 20).fill({ color: KAIROS_INK, alpha: 0.96 });

    this.leftLbl.position.set(-half, 9);
    this.zeroLbl.position.set(0, 9);
    this.rightLbl.position.set(half, 9);
  }

  setWidth(widthPx: number): void {
    const next = Math.max(180, Math.round(widthPx));
    if (Math.abs(next - this.widthPx) < 1) return;
    this.widthPx = next;
    this.redrawBase();
  }

  update(recentErrors: readonly HitEvent[], songTimeMs: number, meanErrorMs: number): void {
    const half = this.widthPx / 2;
    this.ticks.clear();
    for (let i = 0; i < recentErrors.length; i++) {
      const ev = recentErrors[i];
      if (ev.judgment === 'MISS') continue;
      const age = songTimeMs - ev.hitTimeMs;
      if (age < -100 || age > 4200) continue;
      const alpha = clamp(1 - age / 4200, 0.14, 0.95);
      const x = (clamp(ev.errorMs, -this.maxMs, this.maxMs) / this.maxMs) * half;
      const color = JUDGMENT_COLORS[ev.judgment];
      this.ticks.rect(x - 1, -8, 2, 16).fill({ color, alpha });
    }

    this.avgMs = lerp(this.avgMs, clamp(meanErrorMs, -this.maxMs, this.maxMs), 0.18);
    const mx = (this.avgMs / this.maxMs) * half;
    const markerColor = Math.abs(this.avgMs) > 25 ? KAIROS_EMBER : KAIROS_INK;
    this.marker.clear();
    this.marker
      .moveTo(mx, -11)
      .lineTo(mx - 4.5, -18)
      .lineTo(mx + 4.5, -18)
      .closePath()
      .fill({ color: markerColor, alpha: 0.96 });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
