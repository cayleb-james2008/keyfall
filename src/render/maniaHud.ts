import { Container, Text, TextStyle } from 'pixi.js';
import type { GameSnapshot } from '../types/replay';
import { clamp, easeOutBack, JUDGMENT_COLORS, JUDGMENT_LABELS } from './colorUtils';

export class ManiaHud {
  public readonly container = new Container();
  private readonly comboText: Text;
  private readonly judgeText: Text;
  private readonly timingChip: Text;
  private lastJudgeStamp = -1;
  private lastCombo = 0;
  private judgePopTimer = 0;
  private comboPopTimer = 0;
  private reduceMotion = false;

  constructor(comboColor: string) {
    this.comboText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'Space Grotesk, Inter, sans-serif',
        fontSize: 56,
        fontWeight: '800',
        fill: comboColor,
      }),
    });
    this.comboText.anchor.set(0.5);

    this.judgeText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'Space Grotesk, Inter, sans-serif',
        fontSize: 30,
        fontWeight: '800',
        letterSpacing: 3,
        fill: '#38BDF8',
      }),
    });
    this.judgeText.anchor.set(0.5);

    this.timingChip = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 13,
        fill: '#E2E8F0',
        fontWeight: '700',
      }),
    });
    this.timingChip.anchor.set(0.5);

    this.container.addChild(this.comboText, this.judgeText, this.timingChip);
  }

  setComboColor(color: string): void {
    this.comboText.style.fill = color;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  layout(width: number, height: number, upscroll: boolean): void {
    this.comboText.position.set(width / 2, upscroll ? height * 0.56 : height * 0.34);
    this.judgeText.position.set(width / 2, upscroll ? height * 0.44 : height * 0.52);
    this.timingChip.position.set(width / 2, this.judgeText.y + 28);
  }

  update(snapshot: GameSnapshot, dtSeconds: number): void {
    if (snapshot.lastJudgment && snapshot.lastJudgmentTimeMs !== this.lastJudgeStamp) {
      this.lastJudgeStamp = snapshot.lastJudgmentTimeMs;
      this.judgePopTimer = 0.42;
      this.judgeText.text = JUDGMENT_LABELS[snapshot.lastJudgment];
      this.judgeText.style.fill = JUDGMENT_COLORS[snapshot.lastJudgment];
      if (snapshot.lastErrorMs !== null && snapshot.lastJudgment !== 'MISS') {
        const tag = snapshot.lastErrorMs < -2 ? 'EARLY' : snapshot.lastErrorMs > 2 ? 'LATE' : 'CENTER';
        const sign = snapshot.lastErrorMs >= 0 ? '+' : '';
        this.timingChip.text = `${tag} ${sign}${Math.round(snapshot.lastErrorMs)}ms`;
        this.timingChip.style.fill = snapshot.lastErrorMs < -2 ? 0x38bdf8 : snapshot.lastErrorMs > 2 ? 0xfbbf24 : 0x34d399;
      } else {
        this.timingChip.text = '';
      }
    }

    if (snapshot.combo !== this.lastCombo && snapshot.combo > 0) {
      this.lastCombo = snapshot.combo;
      this.comboPopTimer = 0.2;
    } else if (snapshot.combo === 0) {
      this.lastCombo = 0;
    }

    this.judgePopTimer = Math.max(0, this.judgePopTimer - dtSeconds);
    this.comboPopTimer = Math.max(0, this.comboPopTimer - dtSeconds);

    this.judgeText.visible = this.judgePopTimer > 0;
    this.timingChip.visible = this.judgePopTimer > 0 && this.timingChip.text.length > 0;
    this.judgeText.alpha = clamp(this.judgePopTimer / 0.22, 0, 1);
    this.judgeText.scale.set(this.reduceMotion ? 1 : 0.86 + easeOutBack(1 - this.judgePopTimer / 0.42) * 0.24);
    this.timingChip.alpha = this.judgeText.alpha * 0.92;

    this.comboText.visible = snapshot.combo > 0;
    this.comboText.text = String(snapshot.combo);
    this.comboText.scale.set(this.reduceMotion ? 1 : 1 + (this.comboPopTimer / 0.2) * 0.16);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
