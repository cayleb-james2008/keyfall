import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { JudgmentType } from '../types/replay';
import {
  clamp, easeOutBack, easeOutCubic, FONT_DISPLAY, hexToNumber,
  KF_CYAN, KF_INK, KF_OK, KF_VERMILION, KF_WARN,
} from './colorUtils';

interface JudgePopSlot {
  active: boolean; x: number; startY: number; risePx: number;
  life: number; maxLife: number; text: Text;
}

interface RingSlot {
  active: boolean; life: number; maxLife: number; maxScale: number; g: Graphics;
}

const POP_POOL = 18;
const RING_POOL = 18;
const MILESTONES = new Set([50, 100, 200, 300, 500, 1000]);

function stdPopSpec(judgment: JudgmentType, isSliderTick: boolean): { label: string; color: string; size: number } {
  if (isSliderTick) return { label: '+10', color: '#38BDF8', size: 15 };
  if (judgment === 'MAX' || judgment === '300') return { label: '300', color: '#38BDF8', size: 22 };
  if (judgment === '200' || judgment === '100') return { label: '100', color: '#22C55E', size: 21 };
  if (judgment === '50') return { label: '50', color: '#F59E0B', size: 20 };
  return { label: '×', color: '#FF3D2E', size: 25 };
}

/**
 * Pooled in-playfield feedback for osu! Standard (512×384 coordinates):
 * - Floating judgment pops (300/100/50/× and +10 slider ticks) rising & fading at hit (x, y)
 * - Expanding circle hit-rings (1.0 -> 1.42) and combo milestone pulse rings
 */
export class StdFeedback {
  public readonly container = new Container();
  private readonly ringLayer = new Container();
  private readonly popLayer = new Container();
  private readonly pops: JudgePopSlot[] = [];
  private readonly rings: RingSlot[] = [];
  private popCursor = 0;
  private ringCursor = 0;
  private lastMilestone = 0;
  private reduceMotion = false;

  constructor() {
    this.container.eventMode = 'none';
    this.container.addChild(this.ringLayer, this.popLayer);

    for (let i = 0; i < RING_POOL; i++) {
      const g = new Graphics();
      g.visible = false;
      this.ringLayer.addChild(g);
      this.rings.push({ active: false, life: 0, maxLife: 0.26, maxScale: 1.42, g });
    }
    for (let i = 0; i < POP_POOL; i++) {
      const text = new Text({
        text: '300',
        style: new TextStyle({
          fontFamily: FONT_DISPLAY, fontSize: 22, fontWeight: '700', fill: '#38BDF8',
          stroke: { color: '#050507', width: 3.5, join: 'round' },
        }),
      });
      text.anchor.set(0.5);
      text.visible = false;
      this.popLayer.addChild(text);
      this.pops.push({ active: false, x: 0, startY: 0, risePx: 22, life: 0, maxLife: 0.48, text });
    }
  }

  setReduceMotion(value: boolean): void { this.reduceMotion = value; }

  private acquirePop(): JudgePopSlot {
    for (let i = 0; i < POP_POOL; i++) {
      const idx = (this.popCursor + i) % POP_POOL;
      if (!this.pops[idx].active) { this.popCursor = (idx + 1) % POP_POOL; return this.pops[idx]; }
    }
    const slot = this.pops[this.popCursor];
    this.popCursor = (this.popCursor + 1) % POP_POOL;
    return slot;
  }

  private acquireRing(): RingSlot {
    for (let i = 0; i < RING_POOL; i++) {
      const idx = (this.ringCursor + i) % RING_POOL;
      if (!this.rings[idx].active) { this.ringCursor = (idx + 1) % RING_POOL; return this.rings[idx]; }
    }
    const slot = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % RING_POOL;
    return slot;
  }

  spawnJudge(x: number, y: number, judgment: JudgmentType, isSliderTick = false): void {
    const slot = this.acquirePop();
    const spec = stdPopSpec(judgment, isSliderTick);
    slot.active = true;
    slot.x = clamp(x, 18, 494);
    slot.startY = clamp(y, 18, 366);
    slot.risePx = this.reduceMotion ? 0 : isSliderTick ? 14 : 22;
    slot.life = 0;
    slot.maxLife = isSliderTick ? 0.34 : 0.48;
    slot.text.text = spec.label;
    slot.text.style.fill = spec.color;
    slot.text.style.fontSize = spec.size;
    slot.text.position.set(slot.x, slot.startY);
    slot.text.scale.set(this.reduceMotion ? 1 : 0.72);
    slot.text.alpha = 1;
    slot.text.visible = true;
  }

  spawnCircleExpand(x: number, y: number, colorHex: string, radius: number): void {
    const slot = this.acquireRing();
    const col = hexToNumber(colorHex, KF_CYAN);
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.26;
    slot.maxScale = this.reduceMotion ? 1.06 : 1.42;
    slot.g.clear();
    slot.g.circle(0, 0, radius).fill({ color: col, alpha: 0.14 });
    slot.g.circle(0, 0, radius).stroke({ width: 3.2, color: col, alpha: 0.92 });
    slot.g.circle(0, 0, radius * 0.94).stroke({ width: 1.4, color: KF_INK, alpha: 0.7 });
    slot.g.position.set(x, y);
    slot.g.scale.set(1);
    slot.g.alpha = 0.92;
    slot.g.visible = true;
  }

  spawnTickRing(x: number, y: number, color = KF_CYAN): void {
    if (this.reduceMotion) return;
    const slot = this.acquireRing();
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.2;
    slot.maxScale = 1.54;
    slot.g.clear();
    slot.g.circle(0, 0, 12).stroke({ width: 2.2, color, alpha: 0.9 });
    slot.g.circle(0, 0, 7).fill({ color: KF_INK, alpha: 0.32 });
    slot.g.position.set(x, y);
    slot.g.scale.set(0.95);
    slot.g.alpha = 0.9;
    slot.g.visible = true;
  }

  checkComboMilestone(combo: number, accentHex: string): void {
    if (combo === 0 || combo < this.lastMilestone) { this.lastMilestone = 0; return; }
    if (MILESTONES.has(combo) && combo > this.lastMilestone) {
      this.lastMilestone = combo;
      if (this.reduceMotion) return;
      const slot = this.acquireRing();
      const col = hexToNumber(accentHex, KF_CYAN);
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.48;
      slot.maxScale = 2.15;
      slot.g.clear();
      slot.g.circle(0, 0, 56).stroke({ width: 2.6, color: col, alpha: 0.85 });
      slot.g.circle(0, 0, 44).stroke({ width: 1.4, color: KF_INK, alpha: 0.65 });
      slot.g.position.set(256, 192);
      slot.g.scale.set(0.75);
      slot.g.alpha = 0.85;
      slot.g.visible = true;
    }
  }

  update(dtSeconds: number): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    for (let i = 0; i < RING_POOL; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life += dt;
      const t = r.life / r.maxLife;
      if (t >= 1) { r.active = false; r.g.visible = false; continue; }
      r.g.scale.set(1 + (r.maxScale - 1) * easeOutCubic(t));
      r.g.alpha = (1 - t) * 0.88;
    }
    for (let i = 0; i < POP_POOL; i++) {
      const p = this.pops[i];
      if (!p.active) continue;
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) { p.active = false; p.text.visible = false; continue; }
      p.text.scale.set(this.reduceMotion ? 1 : 0.72 + easeOutBack(Math.min(1, t * 4)) * 0.28);
      p.text.position.set(p.x, p.startY - easeOutCubic(t) * p.risePx);
      p.text.alpha = t < 0.55 ? 1 : clamp(1 - (t - 0.55) / 0.45, 0, 1);
    }
  }

  destroy(): void { this.container.destroy({ children: true }); }
}

export function stdJudgmentBurstColor(judgment: JudgmentType): number {
  if (judgment === 'MAX' || judgment === '300') return KF_CYAN;
  if (judgment === '200' || judgment === '100') return KF_OK;
  if (judgment === '50') return KF_WARN;
  return KF_VERMILION;
}
