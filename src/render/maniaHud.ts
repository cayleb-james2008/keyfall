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

export class ManiaHud {
  public readonly container = new Container();
  private readonly comboText: Text;
  private readonly comboCaption: Text;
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
        fontFamily: FONT_DISPLAY,
        fontSize: 64,
        fontWeight: '700',
        fill: comboColor,
        stroke: { color: '#050507', width: 4, join: 'round' },
      }),
    });
    this.comboText.anchor.set(0.5);

    this.comboCaption = new Text({
      text: 'COMBO',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 10,
        letterSpacing: 3.2,
        fill: '#9A9893',
      }),
    });
    this.comboCaption.anchor.set(0.5);
    this.comboCaption.visible = false;

    this.judgeText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 23,
        fontWeight: '700',
        letterSpacing: 3.2,
        fill: '#38BDF8',
        stroke: { color: '#050507', width: 3.5, join: 'round' },
      }),
    });
    this.judgeText.anchor.set(0.5);

    this.timingChip = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: FONT_MONO,
        fontSize: 11.5,
        letterSpacing: 0.8,
        fill: '#F4F2ED',
        stroke: { color: '#050507', width: 2.5, join: 'round' },
      }),
    });
    this.timingChip.anchor.set(0.5);

    this.container.addChild(this.comboText, this.comboCaption, this.judgeText, this.timingChip);
  }

  setComboColor(color: string): void {
    this.comboText.style.fill = color;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  layout(width: number, height: number, upscroll: boolean): void {
    const cx = Math.round(width / 2);
    const comboY = Math.round(upscroll ? height * 0.57 : height * 0.31);
    const judgeY = Math.round(upscroll ? height * 0.43 : height * 0.5);
    this.comboText.position.set(cx, comboY);
    this.comboCaption.position.set(cx, comboY + 36);
    this.judgeText.position.set(cx, judgeY);
    this.timingChip.position.set(cx, judgeY + 23);
  }

  update(snapshot: GameSnapshot, dtSeconds: number): void {
    if (snapshot.lastJudgment && snapshot.lastJudgmentTimeMs !== this.lastJudgeStamp) {
      this.lastJudgeStamp = snapshot.lastJudgmentTimeMs;
      this.judgePopTimer = 0.42;
      this.judgeText.text = JUDGMENT_LABELS[snapshot.lastJudgment];
      this.judgeText.style.fill = JUDGMENT_COLORS[snapshot.lastJudgment];
      if (snapshot.lastErrorMs !== null && snapshot.lastJudgment !== 'MISS') {
        const rounded = Math.round(snapshot.lastErrorMs);
        const sign = rounded > 0 ? '+' : '';
        const tag = rounded < -2 ? 'EARLY' : rounded > 2 ? 'LATE' : 'EXACT';
        this.timingChip.text = `${sign}${rounded}ms ${tag}`;
        this.timingChip.style.fill = rounded < -2 ? KF_CYAN : rounded > 2 ? KF_VERMILION : KF_OK;
      } else {
        this.timingChip.text = '';
      }
    }

    if (snapshot.combo !== this.lastCombo && snapshot.combo > 0) {
      this.lastCombo = snapshot.combo;
      this.comboPopTimer = 0.14;
    } else if (snapshot.combo === 0) {
      this.lastCombo = 0;
    }

    this.judgePopTimer = Math.max(0, this.judgePopTimer - dtSeconds);
    this.comboPopTimer = Math.max(0, this.comboPopTimer - dtSeconds);

    const hasJudge = this.judgePopTimer > 0;
    this.judgeText.visible = hasJudge;
    this.timingChip.visible = hasJudge && this.timingChip.text.length > 0;
    this.judgeText.alpha = clamp(this.judgePopTimer / 0.18, 0, 1);
    const judgeT = 1 - this.judgePopTimer / 0.42;
    this.judgeText.scale.set(this.reduceMotion ? 1 : 0.94 + easeOutCubic(Math.min(1, judgeT * 3)) * 0.08);
    this.timingChip.alpha = this.judgeText.alpha * 0.94;

    const showCombo = snapshot.combo > 0;
    this.comboText.visible = showCombo;
    this.comboCaption.visible = showCombo;
    if (showCombo) {
      this.comboText.text = String(snapshot.combo);
      const pop = this.reduceMotion ? 1 : 1 + (this.comboPopTimer / 0.14) * 0.11;
      this.comboText.scale.set(pop);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
