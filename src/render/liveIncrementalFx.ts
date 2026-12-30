import { BitmapText, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { ensureKeyfallBitmapFonts, KF_FONT_POP } from './bitmapFonts';
import { clamp, easeOutCubic, KF_CYAN, KF_INK } from './colorUtils';
import { makeCanvas } from './proceduralPainters';

export const KF_GOLD = 0xfbbf24;

interface PopSlot { active: boolean; x: number; y: number; vy: number; life: number; maxLife: number; baseScale: number; node: BitmapText; }
interface SparkSlot { active: boolean; x0: number; y0: number; cx: number; cy: number; x1: number; y1: number; life: number; maxLife: number; baseScale: number; sprite: Sprite; }
interface ArcSlot { active: boolean; x0: number; x1: number; y: number; life: number; maxLife: number; color: number; offsets: Float32Array; }
interface ShieldSlot { active: boolean; x: number; y: number; life: number; maxLife: number; }

const POP_POOL = 24;
const SPARK_POOL = 48;
const ARC_POOL = 4;
const SHIELD_POOL = 4;
const ARC_SEGMENTS = 9;
const STAGGER_SLOTS = 3;
const STAGGER_STEP_PX = 22;
const SPARK_TEX_SIZE = 24;
const HEX_ANGLES = new Float32Array(6);
for (let i = 0; i < 6; i++) HEX_ANGLES[i] = (Math.PI / 3) * i - Math.PI / 6;

function bakeArrivalSparkTex(): Texture {
  const [c, ctx] = makeCanvas(SPARK_TEX_SIZE, SPARK_TEX_SIZE);
  const half = SPARK_TEX_SIZE / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half - 1);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SPARK_TEX_SIZE, SPARK_TEX_SIZE);
  return Texture.from(c);
}

/** Zero-GC pooled PixiJS FX layer for live Pulse pops, arrival sparks, Chain Arcs, and Shield breaks. */
export class LiveIncrementalFx {
  public readonly container = new Container();
  private readonly fxGfx = new Graphics();
  private readonly sparkLayer = new Container();
  private readonly popLayer = new Container();
  private readonly sparkTex: Texture;
  private readonly pops: PopSlot[] = [];
  private readonly sparks: SparkSlot[] = [];
  private readonly arcs: ArcSlot[] = [];
  private readonly shields: ShieldSlot[] = [];
  private readonly laneStagger = new Uint8Array(4);
  private popCursor = 0; private sparkCursor = 0; private arcCursor = 0; private shieldCursor = 0;
  private reduceMotion = false; private gfxDirty = false;

  constructor() {
    ensureKeyfallBitmapFonts();
    this.container.eventMode = 'none';
    this.container.addChild(this.fxGfx, this.sparkLayer, this.popLayer);
    this.sparkTex = bakeArrivalSparkTex();

    for (let i = 0; i < POP_POOL; i++) {
      const node = new BitmapText({
        text: '',
        style: { fontFamily: KF_FONT_POP, fontSize: 17 },
      });
      node.anchor.set(0.5);
      node.visible = false;
      this.popLayer.addChild(node);
      this.pops.push({ active: false, x: 0, y: 0, vy: -52, life: 0, maxLife: 0.56, baseScale: 1, node });
    }
    for (let i = 0; i < SPARK_POOL; i++) {
      const sprite = new Sprite(this.sparkTex);
      sprite.anchor.set(0.5);
      sprite.visible = false;
      this.sparkLayer.addChild(sprite);
      this.sparks.push({ active: false, x0: 0, y0: 0, cx: 0, cy: 0, x1: 0, y1: 0, life: 0, maxLife: 0.48, baseScale: 0.4, sprite });
    }
    for (let i = 0; i < ARC_POOL; i++) {
      this.arcs.push({ active: false, x0: 0, x1: 0, y: 0, life: 0, maxLife: 0.16, color: KF_CYAN, offsets: new Float32Array(ARC_SEGMENTS) });
    }
    for (let i = 0; i < SHIELD_POOL; i++) this.shields.push({ active: false, x: 0, y: 0, life: 0, maxLife: 0.38 });
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) {
      for (let i = 0; i < SPARK_POOL; i++) {
        this.sparks[i].active = false;
        this.sparks[i].sprite.visible = false;
      }
    }
  }

  private spawnPop(x: number, y: number, text: string, tint: number, scale: number, maxLife: number): void {
    const slot = this.pops[this.popCursor];
    this.popCursor = (this.popCursor + 1) % POP_POOL;
    slot.active = true; slot.x = x; slot.y = y; slot.vy = this.reduceMotion ? -14 : -54;
    slot.life = 0; slot.maxLife = maxLife; slot.baseScale = scale;
    if (slot.node.text !== text) slot.node.text = text;
    slot.node.tint = tint;
    slot.node.position.set(x, y);
    slot.node.scale.set(this.reduceMotion ? scale : scale * 1.2);
    slot.node.alpha = 1; slot.node.visible = true;
  }

  triggerPulsePop(
    x: number,
    y: number,
    text: string,
    isGold: boolean,
    targetX: number,
    targetY: number,
    laneIndex?: number,
    staggerDir: -1 | 1 = -1,
  ): void {
    let popY = y;
    if (laneIndex !== undefined && laneIndex >= 0 && laneIndex < 4) {
      const slot = this.laneStagger[laneIndex];
      this.laneStagger[laneIndex] = (slot + 1) % STAGGER_SLOTS;
      popY = y + staggerDir * slot * STAGGER_STEP_PX;
    }
    this.spawnPop(x, popY, text, isGold ? KF_GOLD : KF_INK, isGold ? 1.12 : 0.9, isGold ? 0.68 : 0.54);
    if (this.reduceMotion) return;
    const count = isGold ? 3 : 2;
    const color = isGold ? KF_GOLD : KF_CYAN;
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL;
      const spread = (i - (count - 1) / 2) * 44;
      s.active = true; s.x0 = x + (Math.random() - 0.5) * 14; s.y0 = popY;
      s.cx = (x + targetX) * 0.5 + spread + (Math.random() - 0.5) * 32;
      s.cy = Math.min(popY, targetY) - 48 - Math.random() * 58;
      s.x1 = targetX; s.y1 = targetY; s.life = 0;
      s.maxLife = 0.42 + i * 0.06;
      s.baseScale = (isGold ? 3.8 : 2.6) / (SPARK_TEX_SIZE * 0.32);
      s.sprite.tint = color;
      s.sprite.position.set(s.x0, s.y0);
      s.sprite.scale.set(s.baseScale);
      s.sprite.alpha = 0.94;
      s.sprite.visible = true;
    }
  }

  triggerChainArc(x0: number, x1: number, y: number, colorHex = KF_CYAN): void {
    const slot = this.arcs[this.arcCursor];
    this.arcCursor = (this.arcCursor + 1) % ARC_POOL;
    slot.active = true; slot.x0 = x0; slot.x1 = x1; slot.y = y;
    slot.life = 0; slot.maxLife = 0.16; slot.color = colorHex;
    const amp = this.reduceMotion ? 0 : 17;
    for (let i = 0; i < ARC_SEGMENTS; i++) {
      slot.offsets[i] = (i === 0 || i === ARC_SEGMENTS - 1) ? 0 : (Math.random() * 2 - 1) * amp;
    }
  }

  triggerShieldBreak(x: number, y: number): void {
    const slot = this.shields[this.shieldCursor];
    this.shieldCursor = (this.shieldCursor + 1) % SHIELD_POOL;
    slot.active = true; slot.x = x; slot.y = y; slot.life = 0; slot.maxLife = 0.38;
    this.spawnPop(x, y - 30, 'SHIELD', KF_CYAN, 1.08, 0.64);
  }

  update(dtSeconds: number): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    for (let i = 0; i < POP_POOL; i++) {
      const p = this.pops[i];
      if (!p.active) continue;
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) { p.active = false; p.node.visible = false; continue; }
      p.y += p.vy * (1 - t * 0.55) * dt;
      p.node.position.set(p.x, p.y);
      p.node.scale.set(this.reduceMotion ? p.baseScale : p.baseScale * (1 + (1 - easeOutCubic(Math.min(1, t * 4))) * 0.22));
      p.node.alpha = t < 0.65 ? 1 : clamp((1 - t) / 0.35, 0, 1);
    }

    for (let i = 0; i < SPARK_POOL; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.life += dt;
      const raw = s.life / s.maxLife;
      if (raw >= 1) { s.active = false; s.sprite.visible = false; continue; }
      const t = easeOutCubic(raw), inv = 1 - t;
      s.sprite.position.set(
        inv * inv * s.x0 + 2 * inv * t * s.cx + t * t * s.x1,
        inv * inv * s.y0 + 2 * inv * t * s.cy + t * t * s.y1,
      );
      s.sprite.scale.set(s.baseScale * (1.1 - raw * 0.4));
      s.sprite.alpha = raw < 0.78 ? 0.94 : (1 - raw) / 0.22;
    }

    let anyGfx = false;
    for (let i = 0; i < ARC_POOL && !anyGfx; i++) if (this.arcs[i].active) anyGfx = true;
    for (let i = 0; i < SHIELD_POOL && !anyGfx; i++) if (this.shields[i].active) anyGfx = true;
    if (!anyGfx) { if (this.gfxDirty) { this.fxGfx.clear(); this.gfxDirty = false; } return; }

    const g = this.fxGfx;
    g.clear();
    this.gfxDirty = true;

    for (let i = 0; i < ARC_POOL; i++) {
      const a = this.arcs[i];
      if (!a.active) continue;
      a.life += dt;
      const t = a.life / a.maxLife;
      if (t >= 1) { a.active = false; continue; }
      const alpha = (1 - t) * 0.95, span = a.x1 - a.x0;
      const drawBolt = (width: number, color: number, al: number) => {
        g.moveTo(a.x0, a.y);
        for (let k = 1; k < ARC_SEGMENTS; k++) {
          const jitter = this.reduceMotion ? 0 : a.offsets[k] * (0.7 + 0.3 * Math.sin(a.life * 95 + k));
          g.lineTo(a.x0 + span * (k / (ARC_SEGMENTS - 1)), a.y + jitter);
        }
        g.stroke({ width, color, alpha: al, cap: 'round', join: 'round' });
      };
      drawBolt(6, a.color, alpha * 0.35);
      drawBolt(2.2, KF_INK, alpha);
      g.circle(a.x0, a.y, 4.5).fill({ color: a.color, alpha });
      g.circle(a.x1, a.y, 4.5).fill({ color: a.color, alpha });
    }

    for (let i = 0; i < SHIELD_POOL; i++) {
      const sh = this.shields[i];
      if (!sh.active) continue;
      sh.life += dt;
      const t = sh.life / sh.maxLife;
      if (t >= 1) { sh.active = false; continue; }
      const e = easeOutCubic(t), r = 18 + e * 46, rot = this.reduceMotion ? 0 : e * 0.32;
      const alpha = (1 - t) * 0.92, drift = this.reduceMotion ? 0 : e * 10;
      for (let k = 0; k < 6; k++) {
        const a0 = HEX_ANGLES[k] + rot, a1 = HEX_ANGLES[(k + 1) % 6] + rot, mid = (a0 + a1) * 0.5;
        const ox = Math.cos(mid) * drift, oy = Math.sin(mid) * drift;
        g.moveTo(sh.x + ox + Math.cos(a0) * r, sh.y + oy + Math.sin(a0) * r)
          .lineTo(sh.x + ox + Math.cos(a1) * r, sh.y + oy + Math.sin(a1) * r)
          .stroke({ width: 2.6, color: KF_CYAN, alpha });
      }
      g.circle(sh.x, sh.y, r * 0.72).stroke({ width: 1.2, color: KF_INK, alpha: alpha * 0.55 });
    }
  }

  clear(): void {
    for (let i = 0; i < POP_POOL; i++) { this.pops[i].active = false; this.pops[i].node.visible = false; }
    for (let i = 0; i < SPARK_POOL; i++) { this.sparks[i].active = false; this.sparks[i].sprite.visible = false; }
    for (let i = 0; i < ARC_POOL; i++) this.arcs[i].active = false;
    for (let i = 0; i < SHIELD_POOL; i++) this.shields[i].active = false;
    this.laneStagger.fill(0);
    this.fxGfx.clear(); this.gfxDirty = false;
  }

  destroy(): void {
    this.clear();
    this.sparkTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
