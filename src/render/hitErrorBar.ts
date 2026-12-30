import { Container, Graphics } from 'pixi.js';
import type { HitEvent } from '../types/replay';
import { clamp, JUDGMENT_COLORS, lerp } from './colorUtils';

export class HitErrorBar {
  public readonly container = new Container();
  private readonly bg = new Graphics();
  private readonly ticks = new Graphics();
  private readonly marker = new Graphics();
  private avgMs = 0;
  private widthPx = 280;
  private readonly maxMs = 150;

  constructor() {
    this.container.addChild(this.bg, this.ticks, this.marker);
    this.redrawBase();
  }

  private redrawBase(): void {
    const w = this.widthPx;
    const h = 6;
    const half = w / 2;
    this.bg.clear();
    this.bg.roundRect(-half - 6, -h - 6, w + 12, h * 2 + 12, 8).fill({ color: 0x05070a, alpha: 0.72 });

    const drawBand = (ms: number, color: number) => {
      const bw = (clamp(ms, 0, this.maxMs) / this.maxMs) * half;
      this.bg.rect(-bw, -h / 2, bw * 2, h).fill({ color, alpha: 0.38 });
    };
    drawBand(150, 0xfb923c);
    drawBand(110, 0xfbbf24);
    drawBand(82, 0x34d399);
    drawBand(48, 0xf8fafc);
    drawBand(18, 0x38bdf8);

    this.bg.rect(-1, -11, 2, 22).fill({ color: 0xffffff, alpha: 0.92 });
  }

  setWidth(widthPx: number): void {
    if (Math.abs(widthPx - this.widthPx) < 1) return;
    this.widthPx = widthPx;
    this.redrawBase();
  }

  update(recentErrors: readonly HitEvent[], songTimeMs: number, meanErrorMs: number): void {
    const half = this.widthPx / 2;
    this.ticks.clear();
    for (const ev of recentErrors) {
      if (ev.judgment === 'MISS') continue;
      const age = songTimeMs - ev.hitTimeMs;
      if (age < -100 || age > 4200) continue;
      const alpha = clamp(1 - age / 4200, 0.12, 0.95);
      const x = (clamp(ev.errorMs, -this.maxMs, this.maxMs) / this.maxMs) * half;
      const color = JUDGMENT_COLORS[ev.judgment];
      this.ticks.rect(x - 1.5, -10, 3, 20).fill({ color, alpha });
    }

    this.avgMs = lerp(this.avgMs, clamp(meanErrorMs, -this.maxMs, this.maxMs), 0.18);
    const mx = (this.avgMs / this.maxMs) * half;
    this.marker.clear();
    this.marker.moveTo(mx, -12).lineTo(mx - 5, -20).lineTo(mx + 5, -20).closePath().fill({ color: 0xffffff, alpha: 0.95 });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
