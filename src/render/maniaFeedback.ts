import { Container, Graphics } from 'pixi.js';
import type { JudgmentType } from '../types/replay';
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
    const { stageX, laneW, height, receptorY, recH, comboY, heldLanes, laneColors, songTimeMs } = f;

    this.flashGfx.clear();
    this.holdGfx.clear();
    this.milestoneGfx.clear();

    const pulseWave = this.reduceMotion ? 0.9 : 0.82 + Math.sin(songTimeMs * 0.032) * 0.18;

    for (let i = 0; i < 4; i++) {
      this.receptorPop[i] = Math.max(0, this.receptorPop[i] - dt * 8.2);
      this.receptorFlash[i] = Math.max(0, this.receptorFlash[i] - dt * 6.4);
      this.missFlash[i] = Math.max(0, this.missFlash[i] - dt * 4.6);

      const lx = stageX + i * laneW;
      const cx = lx + laneW / 2;

      // Subtle crimson lane-edge flash on MISS
      if (this.missFlash[i] > 0.01) {
        const m = this.missFlash[i];
        const edgeA = m * (this.reduceMotion ? 0.18 : 0.34);
        this.flashGfx.rect(lx + 1, 0, 2.5, height).fill({ color: KF_VERMILION, alpha: edgeA });
        this.flashGfx.rect(lx + laneW - 3.5, 0, 2.5, height).fill({ color: KF_VERMILION, alpha: edgeA });
        this.flashGfx.rect(lx + 2, receptorY - recH * 0.85, laneW - 4, recH * 1.7)
          .fill({ color: KF_VERMILION, alpha: m * 0.14 });
      }

      // Crisp receptor flash pop on hit
      if (this.receptorFlash[i] > 0.01) {
        const rf = this.receptorFlash[i];
        const col = this.receptorColor[i] || laneColors[i];
        const bw = laneW * (0.88 + (1 - rf) * 0.08);
        const bh = Math.max(12, recH * 0.64);
        this.flashGfx.roundRect(cx - bw / 2, receptorY - bh / 2, bw, bh, 4)
          .fill({ color: col, alpha: rf * 0.32 })
          .stroke({ width: 1.8, color: KF_INK, alpha: rf * 0.78 });
      }

      // Active LN pulsing energy cap right at receptorY
      if (heldLanes[i]) {
        const col = laneColors[i];
        const outerW = laneW * (0.84 + pulseWave * 0.08);
        const outerH = Math.max(14, recH * 0.72) * (0.94 + pulseWave * 0.12);
        this.holdGfx.roundRect(cx - outerW / 2, receptorY - outerH / 2, outerW, outerH, 5)
          .fill({ color: col, alpha: 0.28 + pulseWave * 0.16 })
          .stroke({ width: 2, color: col, alpha: 0.86 });
        const coreW = laneW * 0.72;
        const coreH = Math.max(6, recH * 0.3);
        this.holdGfx.roundRect(cx - coreW / 2, receptorY - coreH / 2, coreW, coreH, 3)
          .fill({ color: KF_INK, alpha: 0.76 + pulseWave * 0.2 });
      }
    }

    // Combo milestone pulse ring centered on combo readout
    if (this.milestoneTimer > 0 && !this.reduceMotion) {
      this.milestoneTimer = Math.max(0, this.milestoneTimer - dt);
      const t = 1 - this.milestoneTimer / MILESTONE_DURATION;
      const eased = easeOutCubic(t);
      const midX = stageX + laneW * 2;
      const rOuter = 26 + eased * 102;
      const rInner = 18 + eased * 74;
      const alpha = (1 - t) * 0.86;
      this.milestoneGfx.circle(midX, comboY, rOuter).stroke({ width: 2.6, color: this.milestoneColor, alpha });
      this.milestoneGfx.circle(midX, comboY, rInner).stroke({ width: 1.5, color: KF_INK, alpha: alpha * 0.78 });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
