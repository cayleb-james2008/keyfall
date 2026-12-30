import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { ManiaNote } from '../types/beatmap';
import { clamp, FONT_DISPLAY, FONT_MONO, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';
import { KF_GOLD } from './liveIncrementalFx';

export interface DuelRenderState {
  dominance: number;
  rivalCombo: number;
  rivalAccuracy: number;
  rivalLaneFlash: readonly [number, number, number, number];
  clashActive: boolean;
  rivalBroken: boolean;
}

interface ClashBolt {
  active: boolean; x0: number; x1: number; y: number; life: number; maxLife: number; color: number;
  offsets: Float32Array;
}

const BOLT_POOL = 6;
const BOLT_SEGS = 10;

/**
 * Self-contained right-side Rival 4K Highway + Center Arena Clash Seam + Cross-Stage Energy Bolts.
 * Visually distinct obsidian/vermilion styling so Rival notes never get confused with Player notes.
 */
export class RivalHighway {
  public readonly container = new Container();
  private readonly bgGfx = new Graphics();
  private readonly noteGfx = new Graphics();
  private readonly seamGfx = new Graphics();
  private readonly headerText: Text;
  private readonly statsText: Text;
  private readonly brokenText: Text;

  private readonly bolts: ClashBolt[] = [];
  private boltCursor = 0;

  private rivalX = 800; private rivalW = 240; private laneW = 60;
  private receptorY = 560; private stageH = 720; private seamX = 640;
  private playerRightX = 500; private reduceMotion = false;

  constructor(rivalName = 'KIRA') {
    this.container.eventMode = 'none';
    this.container.addChild(this.seamGfx, this.bgGfx, this.noteGfx);

    this.headerText = new Text({
      text: `RIVAL · ${rivalName}`,
      style: new TextStyle({
        fontFamily: FONT_DISPLAY, fontSize: 13, fontWeight: '700', fill: '#FF3D2E', letterSpacing: 1.8,
      }),
    });
    this.headerText.anchor.set(0.5, 0);

    this.statsText = new Text({
      text: '0x · 100%',
      style: new TextStyle({
        fontFamily: FONT_MONO, fontSize: 11, fontWeight: '600', fill: '#F4F2ED', letterSpacing: 0.5,
      }),
    });
    this.statsText.anchor.set(0.5, 0);

    this.brokenText = new Text({
      text: 'BROKEN',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY, fontSize: 32, fontWeight: '800', fill: '#FBBF24',
        stroke: { color: '#050507', width: 6, join: 'round' }, letterSpacing: 4,
      }),
    });
    this.brokenText.anchor.set(0.5);
    this.brokenText.visible = false;

    this.container.addChild(this.headerText, this.statsText, this.brokenText);

    for (let i = 0; i < BOLT_POOL; i++) {
      this.bolts.push({
        active: false, x0: 0, x1: 0, y: 0, life: 0, maxLife: 0.24, color: KF_CYAN,
        offsets: new Float32Array(BOLT_SEGS),
      });
    }
  }

  setRivalName(name: string): void {
    this.headerText.text = `RIVAL · ${name}`;
  }

  setReduceMotion(value: boolean): void { this.reduceMotion = value; }

  layout(
    width: number, height: number, playerStageX: number, playerStageW: number,
    playerLaneW: number, receptorY: number,
  ): void {
    this.stageH = height;
    this.receptorY = receptorY;
    this.playerRightX = playerStageX + playerStageW;
    this.laneW = Math.max(44, Math.round(playerLaneW * 0.68));
    this.rivalW = this.laneW * 4;
    this.rivalX = Math.min(width - this.rivalW - 36, Math.round(width * 0.72 - this.rivalW * 0.5));
    this.seamX = Math.round((this.playerRightX + this.rivalX) * 0.5);

    const cx = this.rivalX + this.rivalW * 0.5;
    this.headerText.position.set(cx, Math.max(82, height * 0.12));
    this.statsText.position.set(cx, Math.max(102, height * 0.12 + 20));
    this.brokenText.position.set(cx, height * 0.48);
  }

  fireClashBolt(fromPlayer: boolean, isGold = false): void {
    const slot = this.bolts[this.boltCursor];
    this.boltCursor = (this.boltCursor + 1) % BOLT_POOL;
    slot.active = true;
    slot.x0 = fromPlayer ? this.playerRightX : this.rivalX;
    slot.x1 = fromPlayer ? this.rivalX : this.playerRightX;
    slot.y = this.receptorY - (Math.random() * 80 - 20);
    slot.life = 0; slot.maxLife = 0.22;
    slot.color = isGold ? KF_GOLD : fromPlayer ? KF_CYAN : KF_VERMILION;
    const amp = this.reduceMotion ? 0 : 18;
    for (let i = 0; i < BOLT_SEGS; i++) {
      slot.offsets[i] = i === 0 || i === BOLT_SEGS - 1 ? 0 : (Math.random() * 2 - 1) * amp;
    }
  }

  update(
    notes: readonly ManiaNote[], songTimeMs: number, nowPos: number,
    scrollPosFn: (ms: number) => number, pxPerMs: number, upscroll: boolean,
    pulse: number, dtSeconds: number, state: DuelRenderState,
  ): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    const dir: 1 | -1 = upscroll ? 1 : -1;
    const x0 = this.rivalX, x1 = x0 + this.rivalW, ry = Math.round(this.receptorY) + 0.5;
    const borderCol = state.rivalBroken ? KF_GOLD : state.clashActive ? KF_GOLD : KF_VERMILION;
    const borderA = state.rivalBroken ? 0.42 : clamp(0.28 + pulse * 0.24 + (state.clashActive ? 0.34 : 0), 0.28, 0.88);

    // 1. Background & borders for Rival 4K highway
    const bg = this.bgGfx;
    bg.clear();
    bg.rect(x0, 0, this.rivalW, this.stageH).fill({ color: 0x0c0709, alpha: state.rivalBroken ? 0.55 : 0.88 });
    for (let i = 1; i < 4; i++) {
      const lx = x0 + i * this.laneW + 0.5;
      bg.moveTo(lx, 0).lineTo(lx, this.stageH).stroke({ width: 1, color: KF_VERMILION, alpha: 0.09 });
    }
    bg.moveTo(x0, 0).lineTo(x0, this.stageH).stroke({ width: 1.5, color: borderCol, alpha: borderA });
    bg.moveTo(x1, 0).lineTo(x1, this.stageH).stroke({ width: 1.5, color: borderCol, alpha: borderA });
    bg.moveTo(x0 + 2, ry).lineTo(x1 - 2, ry).stroke({ width: 1.5, color: KF_VERMILION, alpha: 0.42 });

    // Flashing Rival receptors when AI hits each lane
    for (let i = 0; i < 4; i++) {
      const f = state.rivalLaneFlash[i] ?? 0;
      const rx = x0 + i * this.laneW + 6, rw = this.laneW - 12;
      bg.roundRect(rx, ry - 6, rw, 12, 2).fill({
        color: f > 0.05 ? KF_VERMILION : 0x2a1418,
        alpha: f > 0.05 ? 0.35 + f * 0.65 : 0.55,
      });
      if (f > 0.15 && !this.reduceMotion) {
        bg.rect(x0 + i * this.laneW + 2, ry - 110 * f, this.laneW - 4, 110 * f)
          .fill({ color: KF_VERMILION, alpha: f * 0.18 });
      }
    }

    // 2. Live scrolling Rival notes (drawn fast via batched Graphics rects)
    const ng = this.noteGfx;
    ng.clear();
    if (!state.rivalBroken) {
      const rivalPxPerMs = pxPerMs * 0.85;
      const noteW = Math.round(this.laneW * 0.78), noteH = Math.max(9, Math.round(this.laneW * 0.2));
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.timeMs < songTimeMs - 40) continue;
        const delta = (scrollPosFn(n.timeMs) - nowPos) * rivalPxPerMs;
        if (delta > this.stageH + 60) break;
        const ny = this.receptorY + dir * delta;
        if (ny < -20 || ny > this.stageH + 20) continue;
        const nx = x0 + clamp(n.lane, 0, 3) * this.laneW + (this.laneW - noteW) * 0.5;
        const col = n.lane === 1 || n.lane === 2 ? KF_VERMILION : 0xd8d4cc;
        ng.roundRect(nx, ny - noteH * 0.5, noteW, noteH, 2).fill({ color: col, alpha: 0.88 });
      }
    }

    // 3. Center Arena Clash Seam + Cross-Stage Energy Bolts
    const sm = this.seamGfx;
    sm.clear();
    const seamCol = state.clashActive ? KF_GOLD : state.dominance >= 52 ? KF_CYAN : state.dominance <= 48 ? KF_VERMILION : KF_INK;
    const seamA = state.clashActive ? 0.55 + pulse * 0.35 : 0.2 + pulse * 0.14;
    sm.moveTo(this.seamX, 76).lineTo(this.seamX, this.stageH - 40).stroke({ width: state.clashActive ? 5 : 2, color: seamCol, alpha: seamA * 0.38 });
    sm.moveTo(this.seamX, 76).lineTo(this.seamX, this.stageH - 40).stroke({ width: 1.2, color: seamCol, alpha: seamA });

    for (let i = 0; i < BOLT_POOL; i++) {
      const b = this.bolts[i];
      if (!b.active) continue;
      b.life += dt;
      const t = b.life / b.maxLife;
      if (t >= 1) { b.active = false; continue; }
      const alpha = (1 - t) * 0.96, span = b.x1 - b.x0;
      sm.moveTo(b.x0, b.y);
      for (let k = 1; k < BOLT_SEGS; k++) {
        const j = this.reduceMotion ? 0 : b.offsets[k] * (0.65 + 0.35 * Math.sin(b.life * 100 + k));
        sm.lineTo(b.x0 + span * (k / (BOLT_SEGS - 1)), b.y + j);
      }
      sm.stroke({ width: 6, color: b.color, alpha: alpha * 0.32 });
      sm.moveTo(b.x0, b.y);
      for (let k = 1; k < BOLT_SEGS; k++) {
        const j = this.reduceMotion ? 0 : b.offsets[k] * (0.65 + 0.35 * Math.sin(b.life * 100 + k));
        sm.lineTo(b.x0 + span * (k / (BOLT_SEGS - 1)), b.y + j);
      }
      sm.stroke({ width: 2.2, color: KF_INK, alpha });
    }

    // 4. Live stats header & BROKEN overlay
    this.statsText.text = `${state.rivalCombo}x · ${state.rivalAccuracy.toFixed(0)}%`;
    this.brokenText.visible = state.rivalBroken;
    this.headerText.alpha = state.rivalBroken ? 0.55 : 0.95;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
