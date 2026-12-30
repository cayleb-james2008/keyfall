import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { clamp, FONT_DISPLAY, FONT_MONO, hexToNumber, KF_CYAN, KF_INK, KF_SURFACE, KF_VERMILION } from './colorUtils';

const KEYCAP_SIZE = 46;
const KEYCAP_GAP = 6;
const KEYCAP_RADIUS = 4;
const SPARK_SLOTS = 15;

export class KeyOverlay {
  public readonly container = new Container();
  private readonly bgGfx = new Graphics();
  private readonly boxes: Graphics[] = [];
  private readonly labels: Text[] = [];
  private readonly counts: Text[] = [];
  private readonly kpsValue: Text;
  private readonly kpsUnit: Text;
  private readonly sparkGfx = new Graphics();

  private readonly sparkHistory = new Float32Array(SPARK_SLOTS);
  private readonly prevPressed = [false, false, false, false];
  private boxesDirty = true;
  private sparkDirty = true;
  private sparkAccum = 0;
  private x = 0;
  private startY = 0;

  constructor(keyLabels: readonly [string, string, string, string]) {
    this.container.addChild(this.bgGfx);
    for (let i = 0; i < 4; i++) {
      const box = new Graphics();
      const lbl = new Text({
        text: keyLabels[i],
        style: new TextStyle({
          fontFamily: FONT_DISPLAY,
          fontSize: 15,
          fontWeight: '700',
          fill: '#F4F2ED',
        }),
      });
      const cnt = new Text({
        text: '0',
        style: new TextStyle({
          fontFamily: FONT_MONO,
          fontSize: 10,
          fill: '#9A9893',
        }),
      });
      lbl.anchor.set(0.5);
      cnt.anchor.set(0.5);
      this.boxes.push(box);
      this.labels.push(lbl);
      this.counts.push(cnt);
      this.container.addChild(box, lbl, cnt);
    }

    this.kpsValue = new Text({
      text: '0.0',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 13.5,
        fontWeight: '600',
        fill: '#F4F2ED',
      }),
    });
    this.kpsValue.anchor.set(0.5, 0);

    this.kpsUnit = new Text({
      text: 'KPS',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 9,
        letterSpacing: 1.8,
        fill: '#9A9893',
      }),
    });
    this.kpsUnit.anchor.set(0.5, 0);

    this.container.addChild(this.kpsValue, this.kpsUnit, this.sparkGfx);
  }

  setLabels(keyLabels: readonly [string, string, string, string]): void {
    for (let i = 0; i < 4; i++) this.labels[i].text = keyLabels[i];
  }

  layout(x: number, centerY: number): void {
    this.x = Math.round(x);
    const totalH = KEYCAP_SIZE * 4 + KEYCAP_GAP * 3 + 56;
    this.startY = Math.round(centerY - totalH / 2);
    const cx = this.x + KEYCAP_SIZE / 2;

    for (let i = 0; i < 4; i++) {
      const oy = this.startY + i * (KEYCAP_SIZE + KEYCAP_GAP);
      this.labels[i].position.set(cx, oy + 16);
      this.counts[i].position.set(cx, oy + 34);
    }

    const footerY = this.startY + 4 * (KEYCAP_SIZE + KEYCAP_GAP) + 5;
    this.kpsValue.position.set(cx, footerY);
    this.kpsUnit.position.set(cx, footerY + 16);

    const pad = 8;
    this.bgGfx.clear();
    this.bgGfx
      .roundRect(this.x - pad, this.startY - pad, KEYCAP_SIZE + pad * 2, totalH + pad * 2 + 2, 8)
      .fill({ color: 0x050507, alpha: 0.84 })
      .stroke({ width: 1, color: KF_INK, alpha: 0.14 });
    this.boxesDirty = true;
    this.sparkDirty = true;
  }

  update(
    pressed: readonly [boolean, boolean, boolean, boolean],
    pressCounts: readonly [number, number, number, number],
    kps: number,
    laneHexes: readonly [string, string, string, string],
    borderColor: number,
    dtSeconds = 0.016,
  ): void {
    for (let i = 0; i < 4; i++) {
      const isDown = pressed[i];
      if (this.boxesDirty || isDown !== this.prevPressed[i]) {
        this.prevPressed[i] = isDown;
        const laneCol = hexToNumber(laneHexes[i], KF_CYAN);
        const oy = this.startY + i * (KEYCAP_SIZE + KEYCAP_GAP);
        const box = this.boxes[i];
        box.clear();
        if (isDown) {
          box.roundRect(this.x, oy + 1, KEYCAP_SIZE, KEYCAP_SIZE - 1, KEYCAP_RADIUS)
            .fill({ color: laneCol, alpha: 0.95 }).stroke({ width: 1.5, color: KF_INK, alpha: 0.96 });
          this.labels[i].style.fill = '#050507';
          this.counts[i].style.fill = '#07070A';
        } else {
          box.roundRect(this.x, oy, KEYCAP_SIZE, KEYCAP_SIZE, KEYCAP_RADIUS)
            .fill({ color: KF_SURFACE, alpha: 0.94 }).stroke({ width: 1, color: borderColor || 0x2a2a32, alpha: 0.85 });
          box.roundRect(this.x + 1, oy + 1, KEYCAP_SIZE - 2, KEYCAP_SIZE - 2, KEYCAP_RADIUS - 1)
            .stroke({ width: 1, color: KF_INK, alpha: 0.08 });
          box.moveTo(this.x + 5, oy + KEYCAP_SIZE - 2).lineTo(this.x + KEYCAP_SIZE - 5, oy + KEYCAP_SIZE - 2)
            .stroke({ width: 1.5, color: 0x050507, alpha: 0.65 });
          this.labels[i].style.fill = '#F4F2ED';
          this.counts[i].style.fill = '#9A9893';
        }
      }
      this.counts[i].text = String(pressCounts[i]);
    }
    this.boxesDirty = false;
    this.kpsValue.text = kps.toFixed(1);

    this.sparkAccum += dtSeconds;
    if (this.sparkAccum >= 0.09) {
      this.sparkAccum = 0;
      for (let i = 0; i < SPARK_SLOTS - 1; i++) this.sparkHistory[i] = this.sparkHistory[i + 1];
      this.sparkHistory[SPARK_SLOTS - 1] = clamp(kps / 16, 0, 1);
      this.sparkDirty = true;
    }
    if (!this.sparkDirty) return;
    this.sparkDirty = false;

    const barTop = this.startY + 4 * (KEYCAP_SIZE + KEYCAP_GAP) + 33;
    const barH = 20;
    const g = this.sparkGfx;
    g.clear();
    g.roundRect(this.x, barTop, KEYCAP_SIZE, barH, KEYCAP_RADIUS)
      .fill({ color: KF_SURFACE, alpha: 0.88 })
      .stroke({ width: 1, color: KF_INK, alpha: 0.12 });

    const innerW = KEYCAP_SIZE - 6;
    const slotW = innerW / SPARK_SLOTS;
    for (let i = 0; i < SPARK_SLOTS; i++) {
      const v = this.sparkHistory[i];
      if (v <= 0.01) continue;
      const h = Math.max(2, Math.round(v * (barH - 6)));
      const col = v > 0.72 ? KF_VERMILION : v > 0.35 ? KF_CYAN : KF_INK;
      g.roundRect(this.x + 3 + i * slotW, barTop + barH - 3 - h, Math.max(1.5, slotW - 1), h, 0.75).fill({
        color: col,
        alpha: 0.35 + (i / (SPARK_SLOTS - 1)) * 0.6,
      });
    }

    const liveW = clamp(kps / 16, 0, 1) * (KEYCAP_SIZE - 4);
    if (liveW > 1) {
      g.roundRect(this.x + 2, barTop + barH - 2, liveW, 1.5, 0.75).fill({
        color: kps >= 12 ? KF_VERMILION : KF_CYAN,
        alpha: 0.94,
      });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
