import { Container, Text, TextStyle } from 'pixi.js';
import type { GameSnapshot, JudgmentType } from '../types/replay';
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

const COMBO_MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);

export class ManiaHud {
  public readonly container = new Container();
  private readonly comboText: Text;
  private readonly comboCaption: Text;
  private readonly judgeText: Text;
  private readonly timingChip: Text;
  private baseComboColor: string;
  private lastJudgeStamp = -1;
  private lastJudgment: JudgmentType | null = null;
  private lastCombo = 0;
  private lastMilestone = 0;
  private judgePopTimer = 0;
  private comboPopTimer = 0;
  private milestoneTimer = 0;
  private reduceMotion = false;

  constructor(comboColor: string) {
    this.baseComboColor = comboColor;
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
    this.baseComboColor = color;
    if (this.milestoneTimer <= 0) this.comboText.style.fill = color;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  layout(width: number, height: number, upscroll: boolean, centerX?: number): void {
    const cx = Math.round(centerX ?? width / 2);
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
      this.lastJudgment = snapshot.lastJudgment;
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
      const isMilestone = COMBO_MILESTONES.has(snapshot.combo) && snapshot.combo > this.lastMilestone;
      if (isMilestone) {
        this.lastMilestone = snapshot.combo;
        this.comboPopTimer = 0.28;
        this.milestoneTimer = 0.46;
      } else {
        this.comboPopTimer = 0.14;
      }
    } else if (snapshot.combo === 0) {
      this.lastCombo = 0;
      this.lastMilestone = 0;
      this.milestoneTimer = 0;
    }

    this.judgePopTimer = Math.max(0, this.judgePopTimer - dtSeconds);
    this.comboPopTimer = Math.max(0, this.comboPopTimer - dtSeconds);
    this.milestoneTimer = Math.max(0, this.milestoneTimer - dtSeconds);

    const hasJudge = this.judgePopTimer > 0;
    this.judgeText.visible = hasJudge;
    this.timingChip.visible = hasJudge && this.timingChip.text.length > 0;
    this.judgeText.alpha = clamp(this.judgePopTimer / 0.18, 0, 1);
    const judgeT = 1 - this.judgePopTimer / 0.42;
    const judgeBoost = this.lastJudgment === 'MAX' ? 0.12 : 0.08;
    this.judgeText.scale.set(this.reduceMotion ? 1 : 0.94 + easeOutCubic(Math.min(1, judgeT * 3)) * judgeBoost);
    this.timingChip.alpha = this.judgeText.alpha * 0.94;

    const showCombo = snapshot.combo > 0;
    this.comboText.visible = showCombo;
    this.comboCaption.visible = showCombo;
    if (showCombo) {
      this.comboText.text = String(snapshot.combo);
      const isMilestoning = this.milestoneTimer > 0;
      this.comboText.style.fill = isMilestoning ? KF_CYAN : this.baseComboColor;
      this.comboCaption.text = isMilestoning ? 'MILESTONE' : 'COMBO';
      this.comboCaption.style.fill = isMilestoning ? '#38BDF8' : '#9A9893';
      const popAmp = isMilestoning ? 0.22 : 0.11;
      const popSpan = isMilestoning ? 0.28 : 0.14;
      const pop = this.reduceMotion ? 1 : 1 + (this.comboPopTimer / popSpan) * popAmp;
      this.comboText.scale.set(pop);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
