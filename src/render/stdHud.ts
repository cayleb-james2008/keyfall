import { Container, Text, TextStyle } from 'pixi.js';
import type { GameSnapshot } from '../types/replay';
import {
  clamp,
  easeOutCubic,
  FONT_DISPLAY,
  FONT_MONO,
  JUDGMENT_COLORS,
  JUDGMENT_LABELS,
  KF_CYAN,
  KF_OK,
  KF_VERMILION,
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
  private reduceMotion = false;

  constructor() {
    this.judgeText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 22,
        fontWeight: '700',
        letterSpacing: 3,
        fill: '#38BDF8',
        stroke: { color: '#050507', width: 3.5, join: 'round' },
      }),
    });
    this.judgeText.anchor.set(0.5);

    this.timingChip = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 11,
        letterSpacing: 0.8,
        fill: '#F4F2ED',
        stroke: { color: '#050507', width: 2.5, join: 'round' },
      }),
    });
    this.timingChip.anchor.set(0.5);
    this.container.addChild(this.judgeText, this.timingChip);

    this.spinnerText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 24,
        fontWeight: '700',
        fill: '#F4F2ED',
      }),
    });
    this.spinnerText.anchor.set(0.5);
    this.spinnerText.position.set(256, 186);

    this.spinnerLabel = new Text({
      text: 'RPM',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 10,
        letterSpacing: 2.6,
        fill: '#9A9893',
      }),
    });
    this.spinnerLabel.anchor.set(0.5);
    this.spinnerLabel.position.set(256, 207);

    this.spinnerOverlay.visible = false;
    this.spinnerOverlay.addChild(this.spinnerText, this.spinnerLabel);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  hideSpinner(): void {
    this.spinnerOverlay.visible = false;
  }

  showSpinner(rpm: number, completed = false): void {
    this.spinnerOverlay.visible = true;
    this.spinnerText.text = String(Math.round(rpm));
    this.spinnerText.style.fill = completed ? '#38BDF8' : '#F4F2ED';
    this.spinnerLabel.text = completed ? 'CLEAR' : 'RPM';
    this.spinnerLabel.style.fill = completed ? '#38BDF8' : '#9A9893';
  }

  layout(centerX: number, judgeY: number): void {
    this.judgeText.position.set(centerX, judgeY);
    this.timingChip.position.set(centerX, judgeY + 19);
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
        this.timingChip.style.fill = ms < -2 ? KF_CYAN : ms > 2 ? KF_VERMILION : KF_OK;
      } else {
        this.timingChip.text = '';
      }
    }

    this.judgeTimer = Math.max(0, this.judgeTimer - dtSeconds);
    const hasJudge = this.judgeTimer > 0;
    this.judgeText.visible = hasJudge;
    this.timingChip.visible = hasJudge && this.timingChip.text.length > 0;
    this.judgeText.alpha = clamp(this.judgeTimer / 0.2, 0, 1);
    const t = 1 - this.judgeTimer / 0.4;
    this.judgeText.scale.set(this.reduceMotion ? 1 : 0.92 + easeOutCubic(Math.min(1, t * 3.2)) * 0.1);
    this.timingChip.alpha = this.judgeText.alpha * 0.92;
    return triggeredColor;
  }

  destroy(): void {
    this.spinnerOverlay.destroy({ children: true });
    this.container.destroy({ children: true });
  }
}
