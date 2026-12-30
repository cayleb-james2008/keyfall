import { BitmapText, Container, Sprite, Texture } from 'pixi.js';
import type { GameSnapshot, JudgmentType } from '../types/replay';
import { ensureKeyfallBitmapFonts, KF_FONT_COMBO, KF_FONT_HUD_MONO } from './bitmapFonts';
import {
  clamp,
  easeOutCubic,
  FONT_DISPLAY,
  hexToNumber,
  JUDGMENT_COLORS,
  JUDGMENT_LABELS,
  KF_CYAN,
  KF_OK,
  KF_VERMILION,
} from './colorUtils';
import { makeCanvas } from './proceduralPainters';

const COMBO_MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);
const JUDGMENTS: readonly JudgmentType[] = ['MAX', '300', '200', '100', '50', 'MISS'];
const TINT_IVORY = 0xfaf7f0, TINT_CYAN_WHITE = 0xcff7fa, TINT_PLATINUM_GOLD = 0xf6e3b4;

function lerpHex(a: number, b: number, t: number): number {
  const k = clamp(t, 0, 1);
  const r = Math.round(((a >> 16) & 0xff) + (((b >> 16) & 0xff) - ((a >> 16) & 0xff)) * k);
  const g = Math.round(((a >> 8) & 0xff) + (((b >> 8) & 0xff) - ((a >> 8) & 0xff)) * k);
  const bl = Math.round((a & 0xff) + ((b & 0xff) - (a & 0xff)) * k);
  return (r << 16) | (g << 8) | bl;
}

function comboWarmthTint(combo: number, base: number): number {
  if (combo >= 100) return TINT_PLATINUM_GOLD;
  if (combo >= 50) return lerpHex(TINT_CYAN_WHITE, TINT_PLATINUM_GOLD, (combo - 50) / 50);
  if (combo >= 25) return lerpHex(TINT_IVORY, TINT_CYAN_WHITE, (combo - 25) / 25);
  return lerpHex(base, TINT_IVORY, combo / 25);
}

function bakeJudgmentTexture(text: string, colorNum: number): Texture {
  const scale = 2, w = 260, h = 44;
  const [c, ctx] = makeCanvas(w * scale, h * scale);
  ctx.scale(scale, scale); ctx.font = `700 23px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = 4.5; ctx.strokeStyle = '#050507';
  const spaced = text.split('').join('\u200A');
  ctx.strokeText(spaced, w / 2, h / 2);
  ctx.fillStyle = `#${colorNum.toString(16).padStart(6, '0')}`; ctx.fillText(spaced, w / 2, h / 2);
  return Texture.from(c);
}

export class ManiaHud {
  public readonly container = new Container();
  private readonly comboText: BitmapText;
  private readonly comboCaption: BitmapText;
  private readonly judgeSprite: Sprite;
  private readonly timingChip: BitmapText;
  private readonly judgeTextures: Record<JudgmentType, Texture>;
  private baseComboTint: number; private lastJudgeStamp = -1; private lastJudgment: JudgmentType | null = null;
  private lastCombo = 0; private lastRenderedCombo = -1; private lastMilestone = 0; private lastMilestoneShown = false;
  private lastTimingStr = ''; private judgePopTimer = 0; private comboPopTimer = 0; private milestoneTimer = 0; private reduceMotion = false;

  constructor(comboColor: string) {
    ensureKeyfallBitmapFonts();
    this.baseComboTint = hexToNumber(comboColor, KF_CYAN);

    this.judgeTextures = {} as Record<JudgmentType, Texture>;
    for (const j of JUDGMENTS) {
      this.judgeTextures[j] = bakeJudgmentTexture(JUDGMENT_LABELS[j], JUDGMENT_COLORS[j]);
    }

    this.comboText = new BitmapText({
      text: '0',
      style: { fontFamily: KF_FONT_COMBO, fontSize: 64 },
    });
    this.comboText.anchor.set(0.5);
    this.comboText.tint = this.baseComboTint;
    this.comboText.visible = false;

    this.comboCaption = new BitmapText({
      text: 'COMBO',
      style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 10, letterSpacing: 3.2 },
    });
    this.comboCaption.anchor.set(0.5);
    this.comboCaption.tint = 0x9a9893;
    this.comboCaption.visible = false;

    this.judgeSprite = new Sprite(this.judgeTextures.MAX);
    this.judgeSprite.anchor.set(0.5);
    this.judgeSprite.scale.set(0.5);
    this.judgeSprite.visible = false;

    this.timingChip = new BitmapText({
      text: '',
      style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 11.5, letterSpacing: 0.8 },
    });
    this.timingChip.anchor.set(0.5);
    this.timingChip.visible = false;

    this.container.addChild(this.comboText, this.comboCaption, this.judgeSprite, this.timingChip);
  }

  setComboColor(color: string): void {
    this.baseComboTint = hexToNumber(color, KF_CYAN);
    if (this.milestoneTimer <= 0) this.comboText.tint = this.baseComboTint;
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
    this.judgeSprite.position.set(cx, judgeY);
    this.timingChip.position.set(cx, judgeY + 23);
  }

  update(snapshot: GameSnapshot, dtSeconds: number): void {
    if (snapshot.lastJudgment && snapshot.lastJudgmentTimeMs !== this.lastJudgeStamp) {
      this.lastJudgeStamp = snapshot.lastJudgmentTimeMs;
      this.lastJudgment = snapshot.lastJudgment;
      this.judgePopTimer = 0.42;
      this.judgeSprite.texture = this.judgeTextures[snapshot.lastJudgment];
      if (snapshot.lastErrorMs !== null && snapshot.lastJudgment !== 'MISS') {
        const rounded = Math.round(snapshot.lastErrorMs);
        const sign = rounded > 0 ? '+' : '';
        const tag = rounded < -2 ? 'EARLY' : rounded > 2 ? 'LATE' : 'EXACT';
        const nextTiming = `${sign}${rounded}ms ${tag}`;
        if (nextTiming !== this.lastTimingStr) {
          this.lastTimingStr = nextTiming;
          this.timingChip.text = nextTiming;
        }
        this.timingChip.tint = rounded < -2 ? KF_CYAN : rounded > 2 ? KF_VERMILION : KF_OK;
      } else if (this.lastTimingStr !== '') {
        this.lastTimingStr = '';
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
    this.judgeSprite.visible = hasJudge;
    this.timingChip.visible = hasJudge && this.lastTimingStr.length > 0;
    const judgeAlpha = clamp(this.judgePopTimer / 0.18, 0, 1);
    this.judgeSprite.alpha = judgeAlpha;
    const judgeT = 1 - this.judgePopTimer / 0.42;
    const judgeBoost = this.lastJudgment === 'MAX' ? 0.12 : 0.08;
    const judgeScale = this.reduceMotion ? 1 : 0.94 + easeOutCubic(Math.min(1, judgeT * 3)) * judgeBoost;
    this.judgeSprite.scale.set(0.5 * judgeScale);
    this.timingChip.alpha = judgeAlpha * 0.94;

    const showCombo = snapshot.combo > 0;
    this.comboText.visible = showCombo;
    this.comboCaption.visible = showCombo;
    if (showCombo) {
      if (snapshot.combo !== this.lastRenderedCombo) {
        this.lastRenderedCombo = snapshot.combo;
        this.comboText.text = String(snapshot.combo);
      }
      const isMilestoning = this.milestoneTimer > 0;
      this.comboText.tint = isMilestoning ? KF_CYAN : comboWarmthTint(snapshot.combo, this.baseComboTint);
      if (isMilestoning !== this.lastMilestoneShown) {
        this.lastMilestoneShown = isMilestoning;
        this.comboCaption.text = isMilestoning ? 'MILESTONE' : 'COMBO';
        this.comboCaption.tint = isMilestoning ? KF_CYAN : 0x9a9893;
      }
      const popAmp = isMilestoning ? 0.28 : 0.2;
      const popSpan = isMilestoning ? 0.28 : 0.14;
      const pt = clamp(this.comboPopTimer / popSpan, 0, 1);
      const pop = this.reduceMotion ? 1 : 1 + pt * pt * popAmp;
      this.comboText.scale.set(pop);
    }
  }

  destroy(): void {
    for (const j of JUDGMENTS) this.judgeTextures[j].destroy(true);
    this.container.destroy({ children: true });
  }
}
