import { Container, Graphics } from 'pixi.js';
import type { JudgmentType } from '../types/replay';
import type { NoteShape } from '../types/skin';
import { clamp, easeOutCubic, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';

const COMBO_MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);
const MILESTONE_DURATION = 0.52;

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
 * Zero-GC visual juice layer for 4K Mania:
 * - Receptor hit flash & pop envelope per lane
 * - Subtle crimson lane-edge flash on MISS
 * - Pulsing energy cap right on the strike line for actively held LNs
 * - Expanding combo milestone pulse ring at 50/100/200/300/500/1000
 */
export class ManiaFeedback {
  public readonly container = new Container();
  private readonly flashGfx = new Graphics();
  private readonly holdGfx = new Graphics();
  private readonly milestoneGfx = new Graphics();

  private readonly receptorPop = new Float32Array(4);
  private readonly receptorFlash = new Float32Array(4);
  private readonly receptorColor = new Uint32Array(4);
  private readonly missFlash = new Float32Array(4);

  private milestoneTimer = 0;
  private milestoneColor = KF_CYAN;
  private lastMilestone = 0;
  private reduceMotion = false;
  private flashDirty = false;
  private holdDirty = false;
  private milestoneDirty = false;

  constructor() {
    this.container.eventMode = 'none';
    this.container.addChild(this.flashGfx, this.holdGfx, this.milestoneGfx);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) {
      this.receptorPop.fill(0);
      this.missFlash.fill(0);
      this.milestoneTimer = 0;
    }
  }

  triggerHit(lane: number, judgment: JudgmentType, laneColor: number, isHoldTail = false): void {
    const idx = clamp(Math.round(lane), 0, 3);
    if (judgment === 'MISS') {
      this.missFlash[idx] = this.reduceMotion ? 0.45 : 1.0;
      return;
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

  getReceptorPop(lane: number): number {
    return this.reduceMotion ? 0 : this.receptorPop[lane] ?? 0;
  }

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
    const { stageX, laneW, height, receptorY, recH, comboY, heldLanes, laneColors, songTimeMs, shape } = f;
    const isDiamond = shape === 'diamond';
    let anyFlash = false, anyHold = false;
    for (let i = 0; i < 4; i++) {
      this.receptorPop[i] = Math.max(0, this.receptorPop[i] - dt * 8.2);
      this.receptorFlash[i] = Math.max(0, this.receptorFlash[i] - dt * 6.4);
      this.missFlash[i] = Math.max(0, this.missFlash[i] - dt * 4.6);
      if (this.missFlash[i] > 0.01 || this.receptorFlash[i] > 0.01) anyFlash = true;
      if (heldLanes[i]) anyHold = true;
    }

    if (anyFlash || this.flashDirty) {
      this.flashGfx.clear();
      this.flashDirty = anyFlash;
      if (anyFlash) {
        for (let i = 0; i < 4; i++) {
          const lx = stageX + i * laneW, cx = lx + laneW / 2;
          if (this.missFlash[i] > 0.01) {
            const m = this.missFlash[i], edgeA = m * (this.reduceMotion ? 0.18 : 0.34);
            this.flashGfx.rect(lx + 1, 0, 2.5, height).fill({ color: KF_VERMILION, alpha: edgeA });
            this.flashGfx.rect(lx + laneW - 3.5, 0, 2.5, height).fill({ color: KF_VERMILION, alpha: edgeA });
            this.flashGfx.rect(lx + 2, receptorY - recH * 0.85, laneW - 4, recH * 1.7).fill({ color: KF_VERMILION, alpha: m * 0.14 });
          }
          if (this.receptorFlash[i] > 0.01) {
            const rf = this.receptorFlash[i], col = this.receptorColor[i] || laneColors[i];
            const rad = laneW * (0.28 + (1 - rf) * 0.08);
            if (isDiamond) {
              this.flashGfx.poly([cx, receptorY - rad, cx + rad, receptorY, cx, receptorY + rad, cx - rad, receptorY])
                .fill({ color: col, alpha: rf * 0.24 }).stroke({ width: 1.8, color: KF_INK, alpha: rf * 0.78 });
            } else {
              this.flashGfx.circle(cx, receptorY, rad)
                .fill({ color: col, alpha: rf * 0.22 }).stroke({ width: 1.8, color: KF_INK, alpha: rf * 0.78 });
            }
          }
        }
      }
    }

    if (anyHold || this.holdDirty) {
      this.holdGfx.clear();
      this.holdDirty = anyHold;
      if (anyHold) {
        const pulseWave = this.reduceMotion ? 0.9 : 0.82 + Math.sin(songTimeMs * 0.032) * 0.18;
        for (let i = 0; i < 4; i++) {
          if (!heldLanes[i]) continue;
          const cx = stageX + i * laneW + laneW / 2, col = laneColors[i];
          const r = laneW * (0.3 + pulseWave * 0.04);
          if (isDiamond) {
            this.holdGfx.poly([cx, receptorY - r, cx + r, receptorY, cx, receptorY + r, cx - r, receptorY])
              .fill({ color: col, alpha: 0.26 + pulseWave * 0.16 }).stroke({ width: 2, color: col, alpha: 0.88 });
          } else {
            this.holdGfx.circle(cx, receptorY, r)
              .fill({ color: col, alpha: 0.26 + pulseWave * 0.16 }).stroke({ width: 2, color: col, alpha: 0.88 });
          }
          const coreR = laneW * 0.14;
          this.holdGfx.circle(cx, receptorY, coreR).fill({ color: KF_INK, alpha: 0.76 + pulseWave * 0.2 });
        }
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
    this.container.destroy({ children: true });
  }
}
