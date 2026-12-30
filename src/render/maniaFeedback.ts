import { Container, Sprite, Texture } from 'pixi.js';
import type { JudgmentType } from '../types/replay';
import type { NoteShape } from '../types/skin';
import { clamp, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';
import {
  bakeHoldSigilTex,
  bakeMilestoneAstrolabeTex,
  bakeMissVignetteTex,
  bakeReceptorBloomTex,
  bakeStarFlareTex,
} from './vfxTextures';

const COMBO_MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);
const MILESTONE_DURATION = 0.62;
const easeOutQuart = (t: number): number => 1 - Math.pow(1 - t, 4);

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

/**
 * Zero-GC, zero-Graphics visual juice layer for 4K Mania:
 * - Feathered optical receptor bloom & recoil per lane (additive Sprites)
 * - Soft feathered crimson lane-wash vignette on MISS (no hard white stripes)
 * - Rotating engraved hold lock sigil + pulsing star core on held LNs
 * - Counter-rotating Sanctum astrolabe crest on 50/100/200/300/500/1000 milestones
 */
export class ManiaFeedback {
  public readonly container = new Container();
  private readonly spriteLayer = new Container();
  private readonly diamondFlashTex: Texture;
  private readonly orbFlashTex: Texture;
  private readonly diamondHoldTex: Texture;
  private readonly orbHoldTex: Texture;
  private readonly holdCoreTex: Texture;
  private readonly missTex: Texture;
  private readonly astrolabeTex: Texture;
  private readonly flashSprites: Sprite[] = [];
  private readonly holdSprites: Sprite[] = [];
  private readonly holdCoreSprites: Sprite[] = [];
  private readonly missSprites: Sprite[] = [];
  private readonly astrolabeOuter: Sprite;
  private readonly astrolabeInner: Sprite;
  private readonly receptorPop = new Float32Array(4);
  private readonly receptorRecoil = new Float32Array(4);
  private readonly receptorFlash = new Float32Array(4);
  private readonly receptorColor = new Uint32Array(4);
  private readonly missFlash = new Float32Array(4);
  private stageKickY = 0; private stageShakeX = 0; private shakeTimer = 0; private shakeDir = 1; private hitsSinceUpdate = 0;
  private milestoneTimer = 0; private milestoneColor = KF_CYAN; private lastMilestone = 0;
  private reduceMotion = false;

  constructor() {
    this.container.eventMode = 'none';
    this.diamondFlashTex = bakeReceptorBloomTex('diamond');
    this.orbFlashTex = bakeReceptorBloomTex('orb');
    this.diamondHoldTex = bakeHoldSigilTex('diamond');
    this.orbHoldTex = bakeHoldSigilTex('orb');
    this.holdCoreTex = bakeStarFlareTex();
    this.missTex = bakeMissVignetteTex();
    this.astrolabeTex = bakeMilestoneAstrolabeTex();

    this.astrolabeOuter = new Sprite(this.astrolabeTex);
    this.astrolabeOuter.anchor.set(0.5); this.astrolabeOuter.blendMode = 'add'; this.astrolabeOuter.visible = false;
    this.astrolabeInner = new Sprite(this.astrolabeTex);
    this.astrolabeInner.anchor.set(0.5); this.astrolabeInner.blendMode = 'add'; this.astrolabeInner.visible = false;
    this.spriteLayer.addChild(this.astrolabeOuter, this.astrolabeInner);

    for (let i = 0; i < 4; i++) {
      const ms = new Sprite(this.missTex);
      ms.anchor.set(0.5, 1); ms.tint = KF_VERMILION; ms.blendMode = 'add'; ms.visible = false;

      const fs = new Sprite(this.orbFlashTex);
      fs.anchor.set(0.5); fs.blendMode = 'add'; fs.visible = false;

      const hs = new Sprite(this.orbHoldTex);
      hs.anchor.set(0.5); hs.blendMode = 'add'; hs.visible = false;

      const hc = new Sprite(this.holdCoreTex);
      hc.anchor.set(0.5); hc.tint = KF_INK; hc.blendMode = 'add'; hc.visible = false;

      this.missSprites.push(ms);
      this.flashSprites.push(fs);
      this.holdSprites.push(hs);
      this.holdCoreSprites.push(hc);
      this.spriteLayer.addChild(ms, fs, hs, hc);
    }

    this.container.addChild(this.spriteLayer);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) {
      this.receptorPop.fill(0); this.receptorRecoil.fill(0); this.missFlash.fill(0);
      this.stageKickY = 0; this.stageShakeX = 0; this.shakeTimer = 0; this.milestoneTimer = 0;
      this.astrolabeOuter.visible = false; this.astrolabeInner.visible = false;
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
    const pulseWave = this.reduceMotion ? 0.9 : 0.8 + Math.sin(songTimeMs * 0.028) * 0.2;
    const washH = Math.min(260, Math.round(height * 0.36));

    for (let i = 0; i < 4; i++) {
      this.receptorPop[i] = Math.max(0, this.receptorPop[i] - dt * 8.2);
      this.receptorRecoil[i] *= decay15;
      if (this.receptorRecoil[i] < 0.05) this.receptorRecoil[i] = 0;
      this.receptorFlash[i] = Math.max(0, this.receptorFlash[i] - dt * 6.0);
      this.missFlash[i] = Math.max(0, this.missFlash[i] - dt * 4.2);

      const lx = stageX + i * laneW, cx = lx + laneW * 0.5;
      const m = this.missFlash[i];
      const ms = this.missSprites[i];
      if (m > 0.01) {
        ms.position.set(cx, receptorY + recH * 0.45);
        ms.width = laneW * 0.96;
        ms.height = washH * (0.72 + m * 0.28);
        ms.alpha = m * m * (this.reduceMotion ? 0.42 : 0.72);
        ms.visible = true;
      } else {
        ms.visible = false;
      }

      const rf = this.receptorFlash[i];
      const fs = this.flashSprites[i];
      if (rf > 0.01) {
        const rad = laneW * (0.4 + (1 - rf) * 0.14);
        fs.texture = flashTex;
        fs.tint = this.receptorColor[i] || laneColors[i];
        fs.position.set(cx, receptorY);
        fs.scale.set((rad * 2) / 116);
        fs.alpha = rf * 0.88;
        fs.visible = true;
      } else {
        fs.visible = false;
      }

      const hs = this.holdSprites[i];
      const hc = this.holdCoreSprites[i];
      if (heldLanes[i]) {
        const r = laneW * (0.38 + pulseWave * 0.05);
        hs.texture = holdTex;
        hs.tint = laneColors[i];
        hs.position.set(cx, receptorY);
        hs.scale.set((r * 2) / 116);
        if (!this.reduceMotion && !isDiamond) hs.rotation += dt * 1.4;
        else hs.rotation = 0;
        hs.alpha = 0.68 + pulseWave * 0.28;
        hs.visible = true;

        hc.position.set(cx, receptorY);
        hc.scale.set((laneW * (0.58 + pulseWave * 0.14)) / 96);
        hc.tint = laneColors[i];
        hc.alpha = 0.78 + pulseWave * 0.2;
        hc.visible = true;
      } else {
        hs.visible = false;
        hc.visible = false;
      }
    }

    if (this.milestoneTimer > 0 && !this.reduceMotion) {
      this.milestoneTimer = Math.max(0, this.milestoneTimer - dt);
      const t = 1 - this.milestoneTimer / MILESTONE_DURATION;
      const e = easeOutQuart(t);
      const midX = stageX + laneW * 2;
      const alpha = (1 - t) * 0.78;
      this.astrolabeOuter.position.set(midX, comboY);
      this.astrolabeOuter.tint = this.milestoneColor;
      this.astrolabeOuter.scale.set(0.36 + e * 0.78);
      this.astrolabeOuter.rotation = e * 0.42;
      this.astrolabeOuter.alpha = alpha;
      this.astrolabeOuter.visible = true;

      this.astrolabeInner.position.set(midX, comboY);
      this.astrolabeInner.tint = KF_INK;
      this.astrolabeInner.scale.set(0.22 + e * 0.48);
      this.astrolabeInner.rotation = -e * 0.58;
      this.astrolabeInner.alpha = alpha * 0.72;
      this.astrolabeInner.visible = true;
    } else {
      this.astrolabeOuter.visible = false;
      this.astrolabeInner.visible = false;
    }
  }

  destroy(): void {
    this.diamondFlashTex.destroy(true);
    this.orbFlashTex.destroy(true);
    this.diamondHoldTex.destroy(true);
    this.orbHoldTex.destroy(true);
    this.holdCoreTex.destroy(true);
    this.missTex.destroy(true);
    this.astrolabeTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
