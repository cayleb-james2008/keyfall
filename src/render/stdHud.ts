import { Container, Text, TextStyle } from 'pixi.js';
import type { GameSnapshot } from '../types/replay';
import {
  clamp,
  FONT_DISPLAY,
  FONT_MONO,
  JUDGMENT_COLORS,
  JUDGMENT_LABELS,
  KAIROS_CYAN,
  KAIROS_EMBER,
  KAIROS_UP,
} from './colorUtils';

export class StdHud {
  public readonly container = new Container();
  public readonly spinnerOverlay = new Container();
  private readonly judgeText: Text;
  private readonly timingChip: Text;
  private readonly spinnerText: Text;
  private readonly spinnerLabel: Text;
  private lastJudgeStamp = -1;
  private judgeTimer = 0;

  constructor() {
    this.judgeText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 22,
        fontWeight: '800',
        letterSpacing: 3.5,
        fill: '#38BDF8',
        stroke: { color: '#040507', width: 3.5, join: 'round' },
      }),
    });
    this.judgeText.anchor.set(0.5);

    this.timingChip = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 11,
        letterSpacing: 1.2,
        fill: '#F4F4F2',
        stroke: { color: '#040507', width: 2.5, join: 'round' },
      }),
    });
    this.timingChip.anchor.set(0.5);
    this.container.addChild(this.judgeText, this.timingChip);

    this.spinnerText = new Text({ text: '', style: new TextStyle({ fontFamily: FONT_MONO, fontSize: 22, fill: '#F4F4F2' }) });
    this.spinnerText.anchor.set(0.5);
    this.spinnerText.position.set(256, 187);

    this.spinnerLabel = new Text({ text: 'RPM', style: new TextStyle({ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: 3, fill: '#868E95' }) });
    this.spinnerLabel.anchor.set(0.5);
    this.spinnerLabel.position.set(256, 206);

    this.spinnerOverlay.visible = false;
    this.spinnerOverlay.addChild(this.spinnerText, this.spinnerLabel);
  }

  hideSpinner(): void {
    this.spinnerOverlay.visible = false;
  }

  showSpinner(rpm: number): void {
    this.spinnerOverlay.visible = true;
    this.spinnerText.text = String(Math.round(rpm));
  }

  layout(centerX: number, judgeY: number): void {
    this.judgeText.position.set(centerX, judgeY);
    this.timingChip.position.set(centerX, judgeY + 18);
  }

  update(snapshot: GameSnapshot, dtSeconds: number): number | null {
    let triggeredColor: number | null = null;
    if (snapshot.lastJudgment && snapshot.lastJudgmentTimeMs !== this.lastJudgeStamp) {
      this.lastJudgeStamp = snapshot.lastJudgmentTimeMs;
      this.judgeTimer = 0.4;
      triggeredColor = JUDGMENT_COLORS[snapshot.lastJudgment];
      this.judgeText.text = JUDGMENT_LABELS[snapshot.lastJudgment];
      this.judgeText.style.fill = triggeredColor;
      if (snapshot.lastErrorMs !== null && snapshot.lastJudgment !== 'MISS') {
        const ms = Math.round(snapshot.lastErrorMs);
        this.timingChip.text = `${ms > 0 ? '+' : ''}${ms}ms`;
        this.timingChip.style.fill = ms < -2 ? KAIROS_CYAN : ms > 2 ? KAIROS_EMBER : KAIROS_UP;
      } else {
        this.timingChip.text = '';
      }
    }

    this.judgeTimer = Math.max(0, this.judgeTimer - dtSeconds);
    const hasJudge = this.judgeTimer > 0;
    this.judgeText.visible = hasJudge;
    this.timingChip.visible = hasJudge && this.timingChip.text.length > 0;
    this.judgeText.alpha = clamp(this.judgeTimer / 0.2, 0, 1);
    this.timingChip.alpha = this.judgeText.alpha * 0.92;
    return triggeredColor;
  }

  destroy(): void {
    this.spinnerOverlay.destroy({ children: true });
    this.container.destroy({ children: true });
  }
}
