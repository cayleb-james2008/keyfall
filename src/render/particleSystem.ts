import { Container, Sprite, Texture } from 'pixi.js';
import { clamp, easeOutCubic, KF_INK } from './colorUtils';
import { makeCanvas } from './proceduralPainters';

type ParticleKind = 'spark' | 'ring' | 'circleRing' | 'flame';

interface ParticleSlot {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseScale: number;
  life: number;
  maxLife: number;
  sprite: Sprite;
}

const POOL_SIZE = 180;
const RING_TEX_SIZE = 96;
const SPARK_TEX_SIZE = 24;

function bakeSparkTex(): Texture {
  const [c, ctx] = makeCanvas(SPARK_TEX_SIZE, SPARK_TEX_SIZE);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(SPARK_TEX_SIZE / 2, SPARK_TEX_SIZE / 2, SPARK_TEX_SIZE * 0.44, 0, Math.PI * 2);
  ctx.fill();
  return Texture.from(c);
}

function bakeDiamondRingTex(): Texture {
  const [c, ctx] = makeCanvas(RING_TEX_SIZE, RING_TEX_SIZE);
  const half = RING_TEX_SIZE / 2;
  const r = half - 5;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(half, half - r);
  ctx.lineTo(half + r, half);
  ctx.lineTo(half, half + r);
  ctx.lineTo(half - r, half);
  ctx.closePath();
  ctx.stroke();
  return Texture.from(c);
}

function bakeCircleRingTex(): Texture {
  const [c, ctx] = makeCanvas(RING_TEX_SIZE, RING_TEX_SIZE);
  const half = RING_TEX_SIZE / 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.arc(half, half, half - 5, 0, Math.PI * 2);
  ctx.stroke();
  return Texture.from(c);
}

function bakeFlameTex(): Texture {
  const [c, ctx] = makeCanvas(12, 36);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(2, 2, 8, 32, 4);
  ctx.fill();
  return Texture.from(c);
}

export class ParticleSystem {
  public readonly container = new Container();
  private readonly pool: ParticleSlot[] = [];
  private readonly sparkTex: Texture;
  private readonly diamondRingTex: Texture;
  private readonly circleRingTex: Texture;
  private readonly flameTex: Texture;
  private cursor = 0;
  private reduceMotion = false;

  constructor() {
    this.container.eventMode = 'none';
    this.sparkTex = bakeSparkTex();
    this.diamondRingTex = bakeDiamondRingTex();
    this.circleRingTex = bakeCircleRingTex();
    this.flameTex = bakeFlameTex();

    for (let i = 0; i < POOL_SIZE; i++) {
      const sprite = new Sprite(this.sparkTex);
      sprite.anchor.set(0.5);
      sprite.visible = false;
      this.container.addChild(sprite);
      this.pool.push({
        active: false, kind: 'spark', x: 0, y: 0, vx: 0, vy: 0,
        baseScale: 1, life: 0, maxLife: 0.28, sprite,
      });
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) this.clear();
  }

  private acquire(): ParticleSlot {
    for (let i = 0; i < POOL_SIZE; i++) {
      const idx = (this.cursor + i) % POOL_SIZE;
      if (!this.pool[idx].active) {
        this.cursor = (idx + 1) % POOL_SIZE;
        return this.pool[idx];
      }
    }
    const slot = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % POOL_SIZE;
    return slot;
  }

  spawnBurst(x: number, y: number, color: number, count = 8, power = 1, whiteCore = false): void {
    if (this.reduceMotion) return;
    const n = Math.min(count, 18);
    for (let i = 0; i < n; i++) {
      const s = this.acquire();
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.35;
      const speed = (105 + Math.random() * 195) * power;
      const radius = (whiteCore ? 2.2 : 1.9) + Math.random() * 2.4;
      s.active = true;
      s.kind = 'spark';
      s.x = x;
      s.y = y;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed - 32 * power;
      s.baseScale = (radius * 2) / (SPARK_TEX_SIZE * 0.88);
      s.life = 0;
      s.maxLife = 0.21 + Math.random() * 0.14;
      s.sprite.texture = this.sparkTex;
      s.sprite.tint = whiteCore && i % 3 === 0 ? KF_INK : color;
      s.sprite.position.set(x, y);
      s.sprite.scale.set(s.baseScale);
      s.sprite.alpha = 0.96;
      s.sprite.visible = true;
    }
  }

  spawnRing(x: number, y: number, color: number, baseSize = 24, maxLife = 0.21, shape: 'diamond' | 'orb' | 'bar' = 'orb'): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    const r = Math.min(34, baseSize * 0.92);
    s.active = true;
    s.kind = 'ring';
    s.x = x;
    s.y = y;
    s.vx = 0;
    s.vy = 0;
    s.baseScale = (r * 2) / (RING_TEX_SIZE - 10);
    s.life = 0;
    s.maxLife = maxLife;
    s.sprite.texture = shape === 'diamond' ? this.diamondRingTex : this.circleRingTex;
    s.sprite.tint = color;
    s.sprite.position.set(x, y);
    s.sprite.scale.set(s.baseScale * 0.86);
    s.sprite.alpha = 0.92;
    s.sprite.visible = true;
  }

  spawnDualRing(x: number, y: number, color: number, baseSize = 26, shape: 'diamond' | 'orb' | 'bar' = 'orb'): void {
    if (this.reduceMotion) return;
    this.spawnRing(x, y, color, baseSize, 0.22, shape);
    this.spawnRing(x, y, KF_INK, baseSize * 0.72, 0.16, shape);
  }

  spawnCircleRing(x: number, y: number, color: number, radius = 32, maxLife = 0.26): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    s.active = true;
    s.kind = 'circleRing';
    s.x = x;
    s.y = y;
    s.vx = 0;
    s.vy = 0;
    s.baseScale = (radius * 2) / (RING_TEX_SIZE - 10);
    s.life = 0;
    s.maxLife = maxLife;
    s.sprite.texture = this.circleRingTex;
    s.sprite.tint = color;
    s.sprite.position.set(x, y);
    s.sprite.scale.set(s.baseScale * 0.95);
    s.sprite.alpha = 0.9;
    s.sprite.visible = true;
  }

  spawnHoldFlame(x: number, y: number, color: number): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    const size = 1.9 + Math.random() * 2.6;
    s.active = true;
    s.kind = 'flame';
    s.x = x + (Math.random() - 0.5) * 36;
    s.y = y;
    s.vx = (Math.random() - 0.5) * 20;
    s.vy = -125 - Math.random() * 115;
    s.baseScale = size / 3.2;
    s.life = 0;
    s.maxLife = 0.2 + Math.random() * 0.12;
    s.sprite.texture = this.flameTex;
    s.sprite.tint = Math.random() < 0.28 ? KF_INK : color;
    s.sprite.position.set(s.x, s.y);
    s.sprite.scale.set(s.baseScale * 0.65, s.baseScale);
    s.sprite.alpha = 0.88;
    s.sprite.visible = true;
  }

  update(dtSeconds: number): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    for (let i = 0; i < POOL_SIZE; i++) {
      const s = this.pool[i];
      if (!s.active) continue;
      s.life += dt;
      const t = s.life / s.maxLife;
      if (t >= 1) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      if (s.kind === 'ring') {
        s.sprite.scale.set(s.baseScale * (0.86 + easeOutCubic(t) * 0.34));
        s.sprite.alpha = (1 - t) * 0.88;
      } else if (s.kind === 'circleRing') {
        s.sprite.scale.set(s.baseScale * (0.95 + easeOutCubic(t) * 0.52));
        s.sprite.alpha = (1 - t) * 0.84;
      } else {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.kind === 'spark') s.vy += 360 * dt;
        s.sprite.position.set(s.x, s.y);
        const k = 1 - t * 0.55;
        s.sprite.scale.set(s.kind === 'flame' ? s.baseScale * 0.65 * k : s.baseScale * k, s.baseScale * k);
        s.sprite.alpha = (1 - t) * (s.kind === 'flame' ? 0.82 : 0.94);
      }
    }
  }

  clear(): void {
    for (let i = 0; i < POOL_SIZE; i++) {
      this.pool[i].active = false;
      this.pool[i].sprite.visible = false;
    }
  }

  destroy(): void {
    this.clear();
    this.sparkTex.destroy(true);
    this.diamondRingTex.destroy(true);
    this.circleRingTex.destroy(true);
    this.flameTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
