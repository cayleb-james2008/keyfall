import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { JudgmentType } from '../types/replay';
import type { NoteShape } from '../types/skin';
import { clamp, easeOutCubic, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';
import { makeCanvas } from './proceduralPainters';

const COMBO_MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);
const MILESTONE_DURATION = 0.52;
const TEX_SIZE = 96;

export interface ManiaFeedbackFrame {
  stageX: number;
  laneW: number;
  height: number;
  receptorY: number;
  recH: number;
  comboY: number;
  heldLanes: readonly [boolean, boolean, boolean, boolean];
  laneColors: readonly [number, number, number, number];
  songTimeMs: number;
  dtSeconds: number;
  shape?: NoteShape;
}

function bakeShapeTex(shape: 'diamond' | 'orb', fillAlpha: number, strokeWidth: number): Texture {
  const [c, ctx] = makeCanvas(TEX_SIZE, TEX_SIZE);
  const half = TEX_SIZE / 2;
  const r = half - 6;
  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(half, half - r);
    ctx.lineTo(half + r, half);
    ctx.lineTo(half, half + r);
    ctx.lineTo(half - r, half);
    ctx.closePath();
  } else {
    ctx.arc(half, half, r, 0, Math.PI * 2);
  }
  ctx.fillStyle = `rgba(255,255,255,${fillAlpha})`;
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = strokeWidth;
  ctx.lineJoin = 'round';
  ctx.stroke();
  return Texture.from(c);
}

function bakeCoreTex(): Texture {
  const [c, ctx] = makeCanvas(48, 48);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(24, 24, 20, 0, Math.PI * 2);
  ctx.fill();
  return Texture.from(c);
}

/**
 * Zero-GC visual juice layer for 4K Mania:
 * - Receptor hit flash & pop envelope per lane (pre-baked Sprites, zero Graphics.clear())
 * - Subtle crimson lane-edge flash on MISS (Texture.WHITE Sprites)
 * - Pulsing energy cap right on the strike line for actively held LNs
 * - Expanding combo milestone pulse ring at 50/100/200/300/500/1000
 */
export class ManiaFeedback {
  public readonly container = new Container();
  private readonly spriteLayer = new Container();
  private readonly milestoneGfx = new Graphics();
  private readonly diamondFlashTex: Texture; private readonly orbFlashTex: Texture;
  private readonly diamondHoldTex: Texture; private readonly orbHoldTex: Texture; private readonly holdCoreTex: Texture;
  private readonly flashSprites: Sprite[] = []; private readonly holdSprites: Sprite[] = []; private readonly holdCoreSprites: Sprite[] = [];
  private readonly missLeftSprites: Sprite[] = []; private readonly missRightSprites: Sprite[] = []; private readonly missBandSprites: Sprite[] = [];
  private readonly receptorPop = new Float32Array(4); private readonly receptorRecoil = new Float32Array(4);
  private readonly receptorFlash = new Float32Array(4); private readonly receptorColor = new Uint32Array(4);
  private readonly missFlash = new Float32Array(4);
  private stageKickY = 0; private stageShakeX = 0; private shakeTimer = 0; private shakeDir = 1; private hitsSinceUpdate = 0;
  private milestoneTimer = 0; private milestoneColor = KF_CYAN; private lastMilestone = 0;
  private reduceMotion = false; private milestoneDirty = false;

  constructor() {
    this.container.eventMode = 'none';
    this.diamondFlashTex = bakeShapeTex('diamond', 0.28, 3.2);
    this.orbFlashTex = bakeShapeTex('orb', 0.26, 3.2);
    this.diamondHoldTex = bakeShapeTex('diamond', 0.34, 3.8);
    this.orbHoldTex = bakeShapeTex('orb', 0.34, 3.8);
    this.holdCoreTex = bakeCoreTex();

    for (let i = 0; i < 4; i++) {
      const ml = new Sprite(Texture.WHITE);
      const mr = new Sprite(Texture.WHITE);
      const mb = new Sprite(Texture.WHITE);
      ml.tint = KF_VERMILION; mr.tint = KF_VERMILION; mb.tint = KF_VERMILION;
      ml.visible = false; mr.visible = false; mb.visible = false;

      const fs = new Sprite(this.orbFlashTex);
      fs.anchor.set(0.5); fs.visible = false;

      const hs = new Sprite(this.orbHoldTex);
      hs.anchor.set(0.5); hs.visible = false;

      const hc = new Sprite(this.holdCoreTex);
      hc.anchor.set(0.5); hc.tint = KF_INK; hc.visible = false;

      this.missLeftSprites.push(ml);
      this.missRightSprites.push(mr);
      this.missBandSprites.push(mb);
      this.flashSprites.push(fs);
      this.holdSprites.push(hs);
      this.holdCoreSprites.push(hc);
      this.spriteLayer.addChild(ml, mr, mb, fs, hs, hc);
    }

    this.container.addChild(this.spriteLayer, this.milestoneGfx);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) {
      this.receptorPop.fill(0);
      this.receptorRecoil.fill(0);
      this.missFlash.fill(0);
      this.stageKickY = 0;
      this.stageShakeX = 0;
      this.shakeTimer = 0;
      this.milestoneTimer = 0;
    }
  }

  triggerHit(lane: number, judgment: JudgmentType, laneColor: number, isHoldTail = false): void {
    const idx = clamp(Math.round(lane), 0, 3);
    if (judgment === 'MISS') {
      this.missFlash[idx] = this.reduceMotion ? 0.45 : 1.0;
      if (!this.reduceMotion) { this.shakeTimer = 0.16; this.shakeDir = idx < 2 ? -1 : 1; }
      return;
    }
    this.hitsSinceUpdate += 1;
    if (!this.reduceMotion && !isHoldTail) {
      this.receptorRecoil[idx] = judgment === 'MAX' ? 5.2 : judgment === '300' ? 4.0 : 2.6;
      if (idx === 0) this.stageKickY = Math.max(this.stageKickY, judgment === 'MAX' ? 3.2 : 2.2);
      if (this.hitsSinceUpdate >= 2) this.stageKickY = Math.max(this.stageKickY, 3.6);
    }
    if (judgment === 'MAX') {
      this.receptorPop[idx] = isHoldTail ? 0.85 : 1.0;
      this.receptorFlash[idx] = 1.0;
      this.receptorColor[idx] = KF_CYAN;
    } else if (judgment === '300') {
      this.receptorPop[idx] = isHoldTail ? 0.58 : 0.72;
      this.receptorFlash[idx] = 0.78;
      this.receptorColor[idx] = laneColor;
    } else {
      this.receptorPop[idx] = 0.36;
      this.receptorFlash[idx] = 0.42;
      this.receptorColor[idx] = laneColor;
    }
  }

  getReceptorPop(lane: number): number { return this.reduceMotion ? 0 : this.receptorPop[lane] ?? 0; }
  getReceptorRecoilY(lane: number): number { return this.reduceMotion ? 0 : this.receptorRecoil[lane] ?? 0; }
  getStageOffsetX(): number { return this.reduceMotion ? 0 : this.stageShakeX; }
  getStageOffsetY(): number { return this.reduceMotion ? 0 : this.stageKickY; }

  checkComboMilestone(combo: number, accentColor: number): boolean {
    if (combo === 0 || combo < this.lastMilestone) {
      this.lastMilestone = 0;
      return false;
    }
    if (COMBO_MILESTONES.has(combo) && combo > this.lastMilestone) {
      this.lastMilestone = combo;
      if (!this.reduceMotion) {
        this.milestoneTimer = MILESTONE_DURATION;
        this.milestoneColor = accentColor;
      }
      return true;
    }
    return false;
  }

  update(f: ManiaFeedbackFrame): void {
    const dt = clamp(f.dtSeconds, 0, 0.05);
    this.hitsSinceUpdate = 0;
    const decay15 = Math.max(0, 1 - dt * 15);
    this.stageKickY *= decay15;
    if (this.stageKickY < 0.04) this.stageKickY = 0;
    if (this.shakeTimer > 0 && !this.reduceMotion) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      this.stageShakeX = Math.sin(this.shakeTimer * 78) * (this.shakeTimer / 0.16) * 3.8 * this.shakeDir;
    } else {
      this.stageShakeX = 0;
    }
    const { stageX, laneW, height, receptorY, recH, comboY, heldLanes, laneColors, songTimeMs, shape } = f;
    const isDiamond = shape === 'diamond';
    const flashTex = isDiamond ? this.diamondFlashTex : this.orbFlashTex;
    const holdTex = isDiamond ? this.diamondHoldTex : this.orbHoldTex;
    const pulseWave = this.reduceMotion ? 0.9 : 0.82 + Math.sin(songTimeMs * 0.032) * 0.18;

    for (let i = 0; i < 4; i++) {
      this.receptorPop[i] = Math.max(0, this.receptorPop[i] - dt * 8.2);
      this.receptorRecoil[i] *= decay15;
      if (this.receptorRecoil[i] < 0.05) this.receptorRecoil[i] = 0;
      this.receptorFlash[i] = Math.max(0, this.receptorFlash[i] - dt * 6.4);
      this.missFlash[i] = Math.max(0, this.missFlash[i] - dt * 4.6);

      const lx = stageX + i * laneW, cx = lx + laneW * 0.5;
      const m = this.missFlash[i];
      if (m > 0.01) {
        const edgeA = m * (this.reduceMotion ? 0.18 : 0.34);
        const ml = this.missLeftSprites[i];
        ml.position.set(lx + 1, 0); ml.width = 2.5; ml.height = height; ml.alpha = edgeA; ml.visible = true;
        const mr = this.missRightSprites[i];
        mr.position.set(lx + laneW - 3.5, 0); mr.width = 2.5; mr.height = height; mr.alpha = edgeA; mr.visible = true;
        const mb = this.missBandSprites[i];
        mb.position.set(lx + 2, receptorY - recH * 0.85); mb.width = laneW - 4; mb.height = recH * 1.7; mb.alpha = m * 0.14; mb.visible = true;
      } else {
        this.missLeftSprites[i].visible = false;
        this.missRightSprites[i].visible = false;
        this.missBandSprites[i].visible = false;
      }

      const rf = this.receptorFlash[i];
      const fs = this.flashSprites[i];
      if (rf > 0.01) {
        const rad = laneW * (0.28 + (1 - rf) * 0.08);
        fs.texture = flashTex;
        fs.tint = this.receptorColor[i] || laneColors[i];
        fs.position.set(cx, receptorY);
        fs.scale.set((rad * 2) / (TEX_SIZE - 12));
        fs.alpha = rf * 0.86;
        fs.visible = true;
      } else {
        fs.visible = false;
      }

      const hs = this.holdSprites[i];
      const hc = this.holdCoreSprites[i];
      if (heldLanes[i]) {
        const r = laneW * (0.3 + pulseWave * 0.04);
        hs.texture = holdTex;
        hs.tint = laneColors[i];
        hs.position.set(cx, receptorY);
        hs.scale.set((r * 2) / (TEX_SIZE - 12));
        hs.alpha = 0.72 + pulseWave * 0.24;
        hs.visible = true;
        hc.position.set(cx, receptorY);
        hc.scale.set((laneW * 0.28) / 40);
        hc.alpha = 0.76 + pulseWave * 0.2;
        hc.visible = true;
      } else {
        hs.visible = false;
        hc.visible = false;
      }
    }

    const activeMilestone = this.milestoneTimer > 0 && !this.reduceMotion;
    if (activeMilestone || this.milestoneDirty) {
      this.milestoneGfx.clear();
      this.milestoneDirty = activeMilestone;
      if (activeMilestone) {
        this.milestoneTimer = Math.max(0, this.milestoneTimer - dt);
        const t = 1 - this.milestoneTimer / MILESTONE_DURATION, eased = easeOutCubic(t), midX = stageX + laneW * 2;
        const alpha = (1 - t) * 0.86;
        this.milestoneGfx.circle(midX, comboY, 26 + eased * 102).stroke({ width: 2.6, color: this.milestoneColor, alpha });
        this.milestoneGfx.circle(midX, comboY, 18 + eased * 74).stroke({ width: 1.5, color: KF_INK, alpha: alpha * 0.78 });
      }
    }
  }

  destroy(): void {
    this.diamondFlashTex.destroy(true);
    this.orbFlashTex.destroy(true);
    this.diamondHoldTex.destroy(true);
    this.orbHoldTex.destroy(true);
    this.holdCoreTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
