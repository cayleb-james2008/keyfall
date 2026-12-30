import { BitmapText, Container, Sprite, Texture } from 'pixi.js';
import type { GameSnapshot, JudgmentType } from '../types/replay';
import { ensureKeyfallBitmapFonts, KF_FONT_COMBO, KF_FONT_HUD_MONO } from './bitmapFonts';
import {
  clamp,
  FONT_DISPLAY,
  hexToNumber,
  JUDGMENT_COLORS,
  JUDGMENT_LABELS,
  KF_CYAN,
  KF_OK,
  KF_VERMILION,
} from './colorUtils';
import { makeCanvas } from './proceduralPainters';
import { bakeJudgeSlashTex } from './vfxAmbientTextures';

const COMBO_MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);
const JUDGMENTS: readonly JudgmentType[] = ['MAX', '300', '200', '100', '50', 'MISS'];
const TINT_IVORY = 0xfaf7f0, TINT_CYAN_WHITE = 0xcff7fa, TINT_PLATINUM_GOLD = 0xf6e3b4;

const METAL_STOPS: Record<JudgmentType, readonly [string, string, string]> = {
  MAX: ['#FFFFFF', '#D7E5FF', '#D6C390'],
  '300': ['#FFFDF5', '#E8D5A3', '#C6A45B'],
  '200': ['#D1FAE5', '#5EEAD4', '#10B981'],
  '100': ['#FEF3C7', '#FBBF24', '#D97706'],
  '50': ['#F3F4F6', '#9CA3AF', '#6B7280'],
  MISS: ['#FECACA', '#FB7185', '#BE123C'],
};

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

/** Pre-baked 2x high-DPI engraved metallic judgment plate with optical outer halo. */
function bakeJudgmentTexture(j: JudgmentType, text: string, glowHex: number): Texture {
  const scale = 2, w = 280, h = 56;
  const [c, ctx] = makeCanvas(w * scale, h * scale);
  ctx.scale(scale, scale);
  ctx.font = `700 24px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const spaced = text.split('').join('\u200A');
  const cx = w / 2, cy = h / 2;

  ctx.save();
  ctx.shadowColor = `#${glowHex.toString(16).padStart(6, '0')}99`;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 4.6;
  ctx.strokeStyle = '#07080C';
  ctx.strokeText(spaced, cx, cy);
  ctx.restore();

  const [s0, s1, s2] = METAL_STOPS[j];
  const grad = ctx.createLinearGradient(0, cy - 13, 0, cy + 13);
  grad.addColorStop(0, s0);
  grad.addColorStop(0.48, s1);
  grad.addColorStop(1, s2);
  ctx.fillStyle = grad;
  ctx.fillText(spaced, cx, cy);

  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.fillRect(0, cy - 7, w, 1.4);
  ctx.restore();
  return Texture.from(c);
}

export class ManiaHud {
  public readonly container = new Container();
  private readonly comboText: BitmapText;
  private readonly comboCaption: BitmapText;
  private readonly judgeSlash: Sprite;
  private readonly judgeSprite: Sprite;
  private readonly timingChip: BitmapText;
  private readonly slashTex: Texture;
  private readonly judgeTextures: Record<JudgmentType, Texture>;
  private baseComboTint: number; private lastJudgeStamp = -1; private lastJudgment: JudgmentType | null = null;
  private lastCombo = 0; private lastRenderedCombo = -1; private lastMilestone = 0; private lastMilestoneShown = false;
  private lastTimingStr = ''; private judgePopTimer = 0; private slashTimer = 0; private comboPopTimer = 0; private milestoneTimer = 0; private reduceMotion = false;

  constructor(comboColor: string) {
    ensureKeyfallBitmapFonts();
    this.baseComboTint = hexToNumber(comboColor, KF_CYAN);
    this.slashTex = bakeJudgeSlashTex();

    this.judgeTextures = {} as Record<JudgmentType, Texture>;
    for (const j of JUDGMENTS) {
      this.judgeTextures[j] = bakeJudgmentTexture(j, JUDGMENT_LABELS[j], JUDGMENT_COLORS[j]);
    }

    this.comboText = new BitmapText({ text: '0', style: { fontFamily: KF_FONT_COMBO, fontSize: 64 } });
    this.comboText.anchor.set(0.5); this.comboText.tint = this.baseComboTint; this.comboText.visible = false;

    this.comboCaption = new BitmapText({ text: 'COMBO', style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 10, letterSpacing: 3.2 } });
    this.comboCaption.anchor.set(0.5); this.comboCaption.tint = 0x9a9893; this.comboCaption.visible = false;

    this.judgeSlash = new Sprite(this.slashTex);
    this.judgeSlash.anchor.set(0.5); this.judgeSlash.blendMode = 'add'; this.judgeSlash.visible = false;

    this.judgeSprite = new Sprite(this.judgeTextures.MAX);
    this.judgeSprite.anchor.set(0.5); this.judgeSprite.scale.set(0.5); this.judgeSprite.visible = false;

    this.timingChip = new BitmapText({ text: '', style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 11.5, letterSpacing: 0.8 } });
    this.timingChip.anchor.set(0.5); this.timingChip.visible = false;

    this.container.addChild(this.comboText, this.comboCaption, this.judgeSlash, this.judgeSprite, this.timingChip);
  }

  setComboColor(color: string): void {
    this.baseComboTint = hexToNumber(color, KF_CYAN);
    if (this.milestoneTimer <= 0) this.comboText.tint = this.baseComboTint;
  }

  setReduceMotion(value: boolean): void { this.reduceMotion = value; }

  layout(width: number, height: number, upscroll: boolean, centerX?: number): void {
    const cx = Math.round(centerX ?? width / 2);
    const comboY = Math.round(upscroll ? height * 0.57 : height * 0.31);
    const judgeY = Math.round(upscroll ? height * 0.43 : height * 0.5);
    this.comboText.position.set(cx, comboY);
    this.comboCaption.position.set(cx, comboY + 36);
    this.judgeSlash.position.set(cx, judgeY);
    this.judgeSprite.position.set(cx, judgeY);
    this.timingChip.position.set(cx, judgeY + 23);
  }

  update(snapshot: GameSnapshot, dtSeconds: number): void {
    if (snapshot.lastJudgment && snapshot.lastJudgmentTimeMs !== this.lastJudgeStamp) {
      this.lastJudgeStamp = snapshot.lastJudgmentTimeMs;
      this.lastJudgment = snapshot.lastJudgment;
      this.judgePopTimer = 0.44;
      this.slashTimer = snapshot.lastJudgment === 'MAX' || snapshot.lastJudgment === '300' ? 0.16 : 0;
      this.judgeSprite.texture = this.judgeTextures[snapshot.lastJudgment];
      this.judgeSlash.tint = snapshot.lastJudgment === 'MAX' ? 0x7f9df2 : 0xd6c390;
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
        this.lastMilestone = snapshot.combo; this.comboPopTimer = 0.28; this.milestoneTimer = 0.52;
      } else {
        this.comboPopTimer = 0.14;
      }
    } else if (snapshot.combo === 0) {
      this.lastCombo = 0; this.lastMilestone = 0; this.milestoneTimer = 0;
    }

    this.judgePopTimer = Math.max(0, this.judgePopTimer - dtSeconds);
    this.slashTimer = Math.max(0, this.slashTimer - dtSeconds);
    this.comboPopTimer = Math.max(0, this.comboPopTimer - dtSeconds);
    this.milestoneTimer = Math.max(0, this.milestoneTimer - dtSeconds);

    const hasJudge = this.judgePopTimer > 0;
    this.judgeSprite.visible = hasJudge;
    this.timingChip.visible = hasJudge && this.lastTimingStr.length > 0;
    const judgeAlpha = clamp(this.judgePopTimer / 0.18, 0, 1);
    this.judgeSprite.alpha = judgeAlpha;
    const elapsed = 0.44 - this.judgePopTimer;
    // Crisp spring-damped arrival: 1.16 -> 0.98 -> 1.00 over ~110ms.
    const spring = this.reduceMotion ? 1 : elapsed < 0.055 ? 1.16 - (elapsed / 0.055) * 0.18 : elapsed < 0.12 ? 0.98 + ((elapsed - 0.055) / 0.065) * 0.02 : 1;
    const boost = this.lastJudgment === 'MAX' ? 1.04 : 1.0;
    this.judgeSprite.scale.set(0.5 * spring * boost);
    this.timingChip.alpha = judgeAlpha * 0.94;

    if (this.slashTimer > 0 && !this.reduceMotion) {
      const st = 1 - this.slashTimer / 0.16;
      this.judgeSlash.visible = true;
      this.judgeSlash.scale.set(0.65 + st * 0.72, (1 - st) * 0.9);
      this.judgeSlash.alpha = (1 - st) * 0.78;
    } else {
      this.judgeSlash.visible = false;
    }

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
      const popAmp = isMilestoning ? 0.28 : 0.18;
      const popSpan = isMilestoning ? 0.28 : 0.14;
      const pt = clamp(this.comboPopTimer / popSpan, 0, 1);
      this.comboText.scale.set(this.reduceMotion ? 1 : 1 + pt * pt * popAmp);
    }
  }

  destroy(): void {
    this.slashTex.destroy(true);
    for (const j of JUDGMENTS) this.judgeTextures[j].destroy(true);
    this.container.destroy({ children: true });
  }
}
