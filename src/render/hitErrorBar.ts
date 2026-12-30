import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { HitEvent } from '../types/replay';
import {
  clamp,
  FONT_MONO,
  JUDGMENT_COLORS,
  KF_CYAN,
  KF_INK,
  KF_OK,
  KF_SURFACE,
  KF_VERMILION,
  KF_WARN,
  lerp,
} from './colorUtils';

const MEDIAN_CAP = 64;

export class HitErrorBar {
  public readonly container = new Container();
  private readonly bg = new Graphics();
  private readonly ticks = new Graphics();
  private readonly marker = new Graphics();
  private readonly leftLbl: Text;
  private readonly zeroLbl: Text;
  private readonly rightLbl: Text;
  private readonly scratch = new Float32Array(MEDIAN_CAP);
  private medianMs = 0;
  private widthPx = 280;
  private readonly maxMs = 150;

  constructor() {
    const labelStyle = new TextStyle({
      fontFamily: FONT_MONO,
      fontSize: 9,
      fill: '#9A9893',
    });
    this.leftLbl = new Text({ text: '-150', style: labelStyle });
    this.zeroLbl = new Text({ text: '0ms', style: labelStyle });
    this.rightLbl = new Text({ text: '+150', style: labelStyle });
    this.leftLbl.anchor.set(0, 0);
    this.zeroLbl.anchor.set(0.5, 0);
    this.rightLbl.anchor.set(1, 0);
    this.leftLbl.alpha = 0.7;
    this.zeroLbl.alpha = 0.78;
    this.rightLbl.alpha = 0.7;

    this.container.addChild(this.bg, this.ticks, this.marker, this.leftLbl, this.zeroLbl, this.rightLbl);
    this.redrawBase();
  }

  private redrawBase(): void {
    const w = Math.round(this.widthPx);
    const half = w / 2;
    const g = this.bg;
    g.clear();

    // Sleek minimalist translucent bar capsule.
    g.roundRect(-half, -2.5, w, 5, 2.5).fill({ color: KF_SURFACE, alpha: 0.78 });

    // Clean centered timing window segments.
    const drawBand = (ms: number, color: number, alpha: number) => {
      const bw = (clamp(ms, 0, this.maxMs) / this.maxMs) * half;
      g.roundRect(-bw, -2, bw * 2, 4, 2).fill({ color, alpha });
    };
    drawBand(150, KF_VERMILION, 0.34);
    drawBand(110, KF_WARN, 0.44);
    drawBand(82, KF_OK, 0.56);
    drawBand(48, KF_INK, 0.62);
    drawBand(18, KF_CYAN, 0.92);

    // Crisp bone-white 0ms center tick.
    g.roundRect(-1, -9, 2, 18, 1).fill({ color: KF_INK, alpha: 0.96 });

    this.leftLbl.position.set(-half, 11);
    this.zeroLbl.position.set(0, 11);
    this.rightLbl.position.set(half, 11);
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
    let sampleCount = 0;

    for (let i = 0; i < recentErrors.length; i++) {
      const ev = recentErrors[i];
      if (ev.judgment === 'MISS') continue;
      const age = songTimeMs - ev.hitTimeMs;
      if (age < -100 || age > 4200) continue;
      const alpha = clamp(1 - age / 4200, 0.12, 0.92);
      const clampedErr = clamp(ev.errorMs, -this.maxMs, this.maxMs);
      const x = (clampedErr / this.maxMs) * half;
      const color = JUDGMENT_COLORS[ev.judgment];
      this.ticks.roundRect(x - 1, -7, 2, 14, 1).fill({ color, alpha });

      if (sampleCount < MEDIAN_CAP) {
        this.scratch[sampleCount++] = clampedErr;
      }
    }

    // Zero-GC sliding median over active hits (falls back cleanly to meanErrorMs).
    let targetMs = clamp(meanErrorMs, -this.maxMs, this.maxMs);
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
      targetMs = sampleCount % 2 === 1 ? this.scratch[mid] : (this.scratch[mid - 1] + this.scratch[mid]) * 0.5;
    }

    this.medianMs = lerp(this.medianMs, targetMs, 0.2);
    const mx = (this.medianMs / this.maxMs) * half;
    const markerColor = Math.abs(this.medianMs) > 24 ? KF_VERMILION : KF_INK;
    this.marker.clear();
    this.marker
      .moveTo(mx, -11)
      .lineTo(mx - 4, -17)
      .lineTo(mx + 4, -17)
      .closePath()
      .fill({ color: markerColor, alpha: 0.95 });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
