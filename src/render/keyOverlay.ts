import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { clamp, FONT_DISPLAY, FONT_MONO, hexToNumber, KAIROS_CYAN, KAIROS_EMBER, KAIROS_INK } from './colorUtils';

const SWITCH_SIZE = 46;
const SWITCH_GAP = 6;
const SPARK_SLOTS = 15;

export class KeyOverlay {
  public readonly container = new Container();
  private readonly boxes: Graphics[] = [];
  private readonly labels: Text[] = [];
  private readonly counts: Text[] = [];
  private readonly kpsValue: Text;
  private readonly kpsUnit: Text;
  private readonly sparkGfx = new Graphics();

  private readonly sparkHistory = new Float32Array(SPARK_SLOTS);
  private sparkAccum = 0;
  private x = 0;
  private startY = 0;

  constructor(keyLabels: readonly [string, string, string, string]) {
    for (let i = 0; i < 4; i++) {
      const box = new Graphics();
      const lbl = new Text({
        text: keyLabels[i],
        style: new TextStyle({
          fontFamily: FONT_DISPLAY,
          fontSize: 15,
          fontWeight: '800',
          fill: '#F4F4F2',
        }),
      });
      const cnt = new Text({
        text: '0',
        style: new TextStyle({
          fontFamily: FONT_MONO,
          fontSize: 10,
          fill: '#7E848C',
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
        fontSize: 14,
        fill: '#F4F4F2',
      }),
    });
    this.kpsValue.anchor.set(0.5, 0);

    this.kpsUnit = new Text({
      text: 'KPS',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 9,
        letterSpacing: 2,
        fill: '#7E848C',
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
    const totalH = SWITCH_SIZE * 4 + SWITCH_GAP * 3 + 56;
    this.startY = Math.round(centerY - totalH / 2);
    const cx = this.x + SWITCH_SIZE / 2;

    for (let i = 0; i < 4; i++) {
      const oy = this.startY + i * (SWITCH_SIZE + SWITCH_GAP);
      this.labels[i].position.set(cx, oy + 16);
      this.counts[i].position.set(cx, oy + 34);
    }

    const footerY = this.startY + 4 * (SWITCH_SIZE + SWITCH_GAP) + 4;
    this.kpsValue.position.set(cx, footerY);
    this.kpsUnit.position.set(cx, footerY + 16);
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
      const laneCol = hexToNumber(laneHexes[i], KAIROS_CYAN);
      const oy = this.startY + i * (SWITCH_SIZE + SWITCH_GAP);
      const box = this.boxes[i];
      box.clear();

      if (isDown) {
        // Sharp inverted plate on press (Kairos switch feedback, preserves custom skin hues).
        box
          .rect(this.x, oy, SWITCH_SIZE, SWITCH_SIZE)
          .fill({ color: laneCol, alpha: 0.96 })
          .stroke({ width: 1.5, color: KAIROS_INK, alpha: 1 });
        this.labels[i].style.fill = '#000000';
        this.counts[i].style.fill = '#040507';
      } else {
        // Crisp monochrome zero-radius switch housing + top-left corner calibration tick.
        box
          .rect(this.x, oy, SWITCH_SIZE, SWITCH_SIZE)
          .fill({ color: 0x040507, alpha: 0.9 })
          .stroke({ width: 1, color: borderColor || 0x3a404a, alpha: 0.82 });
        box.rect(this.x, oy, 6, 1.5).fill({ color: KAIROS_INK, alpha: 0.65 });
        box.rect(this.x, oy, 1.5, 6).fill({ color: KAIROS_INK, alpha: 0.65 });
        this.labels[i].style.fill = '#F4F4F2';
        this.counts[i].style.fill = '#7E848C';
      }
      this.counts[i].text = String(pressCounts[i]);
    }

    this.kpsValue.text = kps.toFixed(1);

    this.sparkAccum += dtSeconds;
    if (this.sparkAccum >= 0.09) {
      this.sparkAccum = 0;
      for (let i = 0; i < SPARK_SLOTS - 1; i++) {
        this.sparkHistory[i] = this.sparkHistory[i + 1];
      }
      this.sparkHistory[SPARK_SLOTS - 1] = clamp(kps / 16, 0, 1);
    }

    const barTop = this.startY + 4 * (SWITCH_SIZE + SWITCH_GAP) + 33;
    const barH = 20;
    const g = this.sparkGfx;
    g.clear();
    // Hairline spark-bar frame (zero radius).
    g.rect(this.x, barTop, SWITCH_SIZE, barH)
      .fill({ color: 0x040507, alpha: 0.88 })
      .stroke({ width: 1, color: KAIROS_INK, alpha: 0.2 });

    const innerW = SWITCH_SIZE - 4;
    const slotW = innerW / SPARK_SLOTS;
    for (let i = 0; i < SPARK_SLOTS; i++) {
      const v = this.sparkHistory[i];
      if (v <= 0.01) continue;
      const h = Math.max(2, Math.round(v * (barH - 6)));
      const col = v > 0.72 ? KAIROS_EMBER : v > 0.35 ? KAIROS_CYAN : KAIROS_INK;
      g.rect(this.x + 2 + i * slotW, barTop + barH - 3 - h, Math.max(1.5, slotW - 1), h).fill({
        color: col,
        alpha: 0.35 + (i / (SPARK_SLOTS - 1)) * 0.6,
      });
    }

    // Live horizontal KPS progress hairline along the bottom edge of the spark frame.
    const liveW = clamp(kps / 16, 0, 1) * SWITCH_SIZE;
    if (liveW > 0.5) {
      g.rect(this.x, barTop + barH - 1.5, liveW, 1.5).fill({
        color: kps >= 12 ? KAIROS_EMBER : KAIROS_CYAN,
        alpha: 0.95,
      });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
