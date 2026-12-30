import { BitmapText, Container, Sprite, Texture } from 'pixi.js';
import { ensureKeyfallBitmapFonts, KF_FONT_POP } from './bitmapFonts';
import { clamp, easeOutCubic, KF_CYAN, KF_INK } from './colorUtils';
import {
  bakeAegisShardTex,
  bakeChainWaveTex,
  bakeShockRingTex,
  bakeStarFlareTex,
  bakeStreakSparkTex,
} from './vfxTextures';

export const KF_GOLD = 0xfbbf24;

interface PopSlot { active: boolean; x: number; y: number; vy: number; life: number; maxLife: number; baseScale: number; node: BitmapText; }
interface SparkSlot { active: boolean; x0: number; y0: number; cx: number; cy: number; x1: number; y1: number; life: number; maxLife: number; baseScale: number; sprite: Sprite; }
interface ArcSlot { active: boolean; x0: number; x1: number; y: number; life: number; maxLife: number; color: number; wave: Sprite; glintL: Sprite; glintR: Sprite; }
interface ShieldSlot { active: boolean; x: number; y: number; life: number; maxLife: number; ring: Sprite; shards: Sprite[]; }

const POP_POOL = 24;
const SPARK_POOL = 48;
const ARC_POOL = 4;
const SHIELD_POOL = 4;
const STAGGER_SLOTS = 3;
const STAGGER_STEP_PX = 22;
const HEX_ANGLES = new Float32Array(6);
for (let i = 0; i < 6; i++) HEX_ANGLES[i] = (Math.PI / 3) * i - Math.PI / 6;

/** Zero-GC, zero-Graphics pooled PixiJS FX layer for Pulse comets, harmonic Chain Arcs, and Aegis shard breaks. */
export class LiveIncrementalFx {
  public readonly container = new Container();
  private readonly fxLayer = new Container();
  private readonly popLayer = new Container();
  private readonly sparkTex: Texture;
  private readonly waveTex: Texture;
  private readonly flareTex: Texture;
  private readonly ringTex: Texture;
  private readonly shardTex: Texture;
  private readonly pops: PopSlot[] = [];
  private readonly sparks: SparkSlot[] = [];
  private readonly arcs: ArcSlot[] = [];
  private readonly shields: ShieldSlot[] = [];
  private readonly laneStagger = new Uint8Array(4);
  private popCursor = 0; private sparkCursor = 0; private arcCursor = 0; private shieldCursor = 0;
  private reduceMotion = false;

  constructor() {
    ensureKeyfallBitmapFonts();
    this.container.eventMode = 'none';
    this.container.addChild(this.fxLayer, this.popLayer);
    this.sparkTex = bakeStreakSparkTex();
    this.waveTex = bakeChainWaveTex();
    this.flareTex = bakeStarFlareTex();
    this.ringTex = bakeShockRingTex('orb');
    this.shardTex = bakeAegisShardTex();

    for (let i = 0; i < POP_POOL; i++) {
      const node = new BitmapText({ text: '', style: { fontFamily: KF_FONT_POP, fontSize: 17 } });
      node.anchor.set(0.5); node.visible = false;
      this.popLayer.addChild(node);
      this.pops.push({ active: false, x: 0, y: 0, vy: -52, life: 0, maxLife: 0.56, baseScale: 1, node });
    }
    for (let i = 0; i < SPARK_POOL; i++) {
      const sprite = new Sprite(this.sparkTex);
      sprite.anchor.set(0.5); sprite.blendMode = 'add'; sprite.visible = false;
      this.fxLayer.addChild(sprite);
      this.sparks.push({ active: false, x0: 0, y0: 0, cx: 0, cy: 0, x1: 0, y1: 0, life: 0, maxLife: 0.48, baseScale: 0.5, sprite });
    }
    for (let i = 0; i < ARC_POOL; i++) {
      const wave = new Sprite(this.waveTex); wave.anchor.set(0.5); wave.blendMode = 'add'; wave.visible = false;
      const glintL = new Sprite(this.flareTex); glintL.anchor.set(0.5); glintL.blendMode = 'add'; glintL.visible = false;
      const glintR = new Sprite(this.flareTex); glintR.anchor.set(0.5); glintR.blendMode = 'add'; glintR.visible = false;
      this.fxLayer.addChild(wave, glintL, glintR);
      this.arcs.push({ active: false, x0: 0, x1: 0, y: 0, life: 0, maxLife: 0.24, color: KF_CYAN, wave, glintL, glintR });
    }
    for (let i = 0; i < SHIELD_POOL; i++) {
      const ring = new Sprite(this.ringTex); ring.anchor.set(0.5); ring.blendMode = 'add'; ring.visible = false;
      this.fxLayer.addChild(ring);
      const shards: Sprite[] = [];
      for (let k = 0; k < 6; k++) {
        const sh = new Sprite(this.shardTex); sh.anchor.set(0.5); sh.blendMode = 'add'; sh.visible = false;
        this.fxLayer.addChild(sh);
        shards.push(sh);
      }
      this.shields.push({ active: false, x: 0, y: 0, life: 0, maxLife: 0.44, ring, shards });
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) this.clear();
  }

  private spawnPop(x: number, y: number, text: string, tint: number, scale: number, maxLife: number): void {
    const slot = this.pops[this.popCursor];
    this.popCursor = (this.popCursor + 1) % POP_POOL;
    slot.active = true; slot.x = x; slot.y = y; slot.vy = this.reduceMotion ? -14 : -54;
    slot.life = 0; slot.maxLife = maxLife; slot.baseScale = scale;
    if (slot.node.text !== text) slot.node.text = text;
    slot.node.tint = tint; slot.node.position.set(x, y);
    slot.node.scale.set(this.reduceMotion ? scale : scale * 1.2);
    slot.node.alpha = 1; slot.node.visible = true;
  }

  triggerPulsePop(x: number, y: number, text: string, isGold: boolean, targetX: number, targetY: number, laneIndex?: number, staggerDir: -1 | 1 = -1): void {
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
      s.baseScale = isGold ? 0.62 : 0.44;
      s.sprite.tint = color;
      s.sprite.position.set(s.x0, s.y0);
      s.sprite.scale.set(s.baseScale, s.baseScale * 0.65);
      s.sprite.alpha = 0.95;
      s.sprite.visible = true;
    }
  }

  triggerChainArc(x0: number, x1: number, y: number, colorHex = KF_CYAN): void {
    if (this.reduceMotion) return;
    const slot = this.arcs[this.arcCursor];
    this.arcCursor = (this.arcCursor + 1) % ARC_POOL;
    slot.active = true; slot.x0 = x0; slot.x1 = x1; slot.y = y;
    slot.life = 0; slot.maxLife = 0.24; slot.color = colorHex;
    slot.wave.tint = colorHex; slot.wave.visible = true;
    slot.glintL.tint = KF_INK; slot.glintL.visible = true;
    slot.glintR.tint = colorHex; slot.glintR.visible = true;
  }

  triggerShieldBreak(x: number, y: number): void {
    const slot = this.shields[this.shieldCursor];
    this.shieldCursor = (this.shieldCursor + 1) % SHIELD_POOL;
    slot.active = true; slot.x = x; slot.y = y; slot.life = 0; slot.maxLife = 0.44;
    if (!this.reduceMotion) {
      slot.ring.tint = KF_CYAN; slot.ring.position.set(x, y); slot.ring.visible = true;
      for (let k = 0; k < 6; k++) { slot.shards[k].tint = k % 2 === 0 ? KF_CYAN : KF_INK; slot.shards[k].visible = true; }
    }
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
      const px = inv * inv * s.x0 + 2 * inv * t * s.cx + t * t * s.x1;
      const py = inv * inv * s.y0 + 2 * inv * t * s.cy + t * t * s.y1;
      const dx = 2 * inv * (s.cx - s.x0) + 2 * t * (s.x1 - s.cx);
      const dy = 2 * inv * (s.cy - s.y0) + 2 * t * (s.y1 - s.cy);
      s.sprite.position.set(px, py);
      s.sprite.rotation = Math.atan2(dy, dx);
      s.sprite.scale.set(s.baseScale * (1.25 - raw * 0.5), s.baseScale * 0.6 * (1 - raw * 0.3));
      s.sprite.alpha = raw < 0.72 ? 0.94 : (1 - raw) / 0.28;
    }

    for (let i = 0; i < ARC_POOL; i++) {
      const a = this.arcs[i];
      if (!a.active) continue;
      a.life += dt;
      const t = a.life / a.maxLife;
      if (t >= 1) { a.active = false; a.wave.visible = false; a.glintL.visible = false; a.glintR.visible = false; continue; }
      const alpha = (1 - t) * 0.92;
      const span = Math.max(40, Math.abs(a.x1 - a.x0));
      a.wave.position.set((a.x0 + a.x1) * 0.5, a.y);
      a.wave.width = span * 1.12;
      a.wave.height = 38 * (1.15 - t * 0.45);
      a.wave.alpha = alpha;

      const u = easeOutCubic(t);
      a.glintL.position.set(a.x0 + (a.x1 - a.x0) * u, a.y);
      a.glintL.scale.set(0.45 * (1 - t * 0.4));
      a.glintL.alpha = alpha;
      a.glintR.position.set(a.x1 + (a.x0 - a.x1) * u, a.y);
      a.glintR.scale.set(0.38 * (1 - t * 0.4));
      a.glintR.alpha = alpha * 0.88;
    }

    for (let i = 0; i < SHIELD_POOL; i++) {
      const sh = this.shields[i];
      if (!sh.active) continue;
      sh.life += dt;
      const t = sh.life / sh.maxLife;
      if (t >= 1) {
        sh.active = false; sh.ring.visible = false;
        for (let k = 0; k < 6; k++) sh.shards[k].visible = false;
        continue;
      }
      const e = easeOutCubic(t), alpha = (1 - t) * 0.9;
      sh.ring.scale.set(0.32 + e * 0.72);
      sh.ring.alpha = alpha * 0.85;
      const dist = 16 + e * 54;
      for (let k = 0; k < 6; k++) {
        const ang = HEX_ANGLES[k] + e * 0.25;
        const sp = sh.shards[k];
        sp.position.set(sh.x + Math.cos(ang) * dist, sh.y + Math.sin(ang) * dist);
        sp.rotation = ang + e * 0.8;
        sp.scale.set(0.75 * (1 - t * 0.4));
        sp.alpha = alpha;
      }
    }
  }

  clear(): void {
    for (let i = 0; i < POP_POOL; i++) { this.pops[i].active = false; this.pops[i].node.visible = false; }
    for (let i = 0; i < SPARK_POOL; i++) { this.sparks[i].active = false; this.sparks[i].sprite.visible = false; }
    for (let i = 0; i < ARC_POOL; i++) {
      this.arcs[i].active = false; this.arcs[i].wave.visible = false; this.arcs[i].glintL.visible = false; this.arcs[i].glintR.visible = false;
    }
    for (let i = 0; i < SHIELD_POOL; i++) {
      this.shields[i].active = false; this.shields[i].ring.visible = false;
      for (let k = 0; k < 6; k++) this.shields[i].shards[k].visible = false;
    }
    this.laneStagger.fill(0);
  }

  destroy(): void {
    this.clear();
    this.sparkTex.destroy(true);
    this.waveTex.destroy(true);
    this.flareTex.destroy(true);
    this.ringTex.destroy(true);
    this.shardTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
