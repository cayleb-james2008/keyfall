import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { hexToNumber } from './colorUtils';

export class KeyOverlay {
  public readonly container = new Container();
  private readonly boxes: Graphics[] = [];
  private readonly labels: Text[] = [];
  private readonly counts: Text[] = [];
  private readonly kpsText: Text;
  private x = 0;
  private startY = 0;

  constructor(keyLabels: readonly [string, string, string, string]) {
    const mono = (size: number, color = '#F8FAFC', weight: TextStyle['fontWeight'] = '700') =>
      new TextStyle({
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: size,
        fill: color,
        fontWeight: weight,
      });

    for (let i = 0; i < 4; i++) {
      const box = new Graphics();
      const lbl = new Text({ text: keyLabels[i], style: mono(14, '#F8FAFC', '700') });
      const cnt = new Text({ text: '0', style: mono(11, '#94A3B8', '600') });
      lbl.anchor.set(0.5);
      cnt.anchor.set(0.5);
      this.boxes.push(box);
      this.labels.push(lbl);
      this.counts.push(cnt);
      this.container.addChild(box, lbl, cnt);
    }

    this.kpsText = new Text({ text: '0.0 KPS', style: mono(12, '#94A3B8', '700') });
    this.kpsText.anchor.set(0.5, 0);
    this.container.addChild(this.kpsText);
  }

  setLabels(keyLabels: readonly [string, string, string, string]): void {
    for (let i = 0; i < 4; i++) this.labels[i].text = keyLabels[i];
  }

  layout(x: number, centerY: number): void {
    this.x = x;
    this.startY = centerY - 96;
    for (let i = 0; i < 4; i++) {
      const y = this.startY + i * 50;
      this.labels[i].position.set(this.x + 24, y + 16);
      this.counts[i].position.set(this.x + 24, y + 34);
    }
    this.kpsText.position.set(this.x + 24, this.startY + 206);
  }

  update(
    pressed: readonly [boolean, boolean, boolean, boolean],
    pressCounts: readonly [number, number, number, number],
    kps: number,
    laneHexes: readonly [string, string, string, string],
    borderColor: number,
  ): void {
    for (let i = 0; i < 4; i++) {
      const isDown = pressed[i];
      const laneCol = hexToNumber(laneHexes[i], 0x38bdf8);
      const oy = this.startY + i * 50;
      const box = this.boxes[i];
      box.clear();
      box
        .roundRect(this.x, oy, 48, 44, 8)
        .fill({ color: isDown ? laneCol : 0x0f172a, alpha: isDown ? 0.88 : 0.72 })
        .stroke({ width: 1.5, color: isDown ? 0xffffff : borderColor, alpha: 0.85 });
      this.counts[i].text = String(pressCounts[i]);
    }
    this.kpsText.text = `${kps.toFixed(1)} KPS`;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
