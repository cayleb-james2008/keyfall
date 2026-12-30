import { Container, Sprite, Texture } from 'pixi.js';
import { clamp, KF_INK } from './colorUtils';
import { bakeHoldEmberTex, bakeShockRingTex, bakeStarFlareTex, bakeStreakSparkTex } from './vfxTextures';

type ParticleKind = 'spark' | 'ring' | 'circleRing' | 'flame' | 'flare';

interface ParticleSlot {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseScale: number;
  phase: number;
  life: number;
  maxLife: number;
  sprite: Sprite;
}

const POOL_SIZE = 220;
const easeOutQuart = (t: number): number => 1 - Math.pow(1 - t, 4);

export class ParticleSystem {
  public readonly container = new Container();
  private readonly pool: ParticleSlot[] = [];
  private readonly sparkTex: Texture;
  private readonly flareTex: Texture;
  private readonly diamondRingTex: Texture;
  private readonly circleRingTex: Texture;
  private readonly flameTex: Texture;
  private cursor = 0;
  private reduceMotion = false;

  constructor() {
    this.container.eventMode = 'none';
    this.sparkTex = bakeStreakSparkTex();
    this.flareTex = bakeStarFlareTex();
    this.diamondRingTex = bakeShockRingTex('diamond');
    this.circleRingTex = bakeShockRingTex('orb');
    this.flameTex = bakeHoldEmberTex();

    for (let i = 0; i < POOL_SIZE; i++) {
      const sprite = new Sprite(this.sparkTex);
      sprite.anchor.set(0.5);
      sprite.blendMode = 'add';
      sprite.visible = false;
      this.container.addChild(sprite);
      this.pool.push({
        active: false, kind: 'spark', x: 0, y: 0, vx: 0, vy: 0,
        baseScale: 1, phase: 0, life: 0, maxLife: 0.28, sprite,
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
    const n = Math.min(count, 16);
    for (let i = 0; i < n; i++) {
      const s = this.acquire();
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.34;
      const speed = (145 + Math.random() * 240) * power;
      s.active = true;
      s.kind = 'spark';
      s.x = x; s.y = y;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed - 36 * power;
      s.baseScale = (0.34 + Math.random() * 0.28) * Math.min(1.25, power);
      s.phase = Math.random() * 6.28;
      s.life = 0;
      s.maxLife = 0.22 + Math.random() * 0.14;
      s.sprite.texture = this.sparkTex;
      s.sprite.tint = whiteCore && i % 3 === 0 ? KF_INK : color;
      s.sprite.rotation = Math.atan2(s.vy, s.vx);
      s.sprite.position.set(x, y);
      s.sprite.scale.set(s.baseScale * 1.15, s.baseScale * 0.55);
      s.sprite.alpha = 0.96;
      s.sprite.visible = true;
    }
  }

  spawnStarFlare(x: number, y: number, color: number, size = 76): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    s.active = true;
    s.kind = 'flare';
    s.x = x; s.y = y; s.vx = 0; s.vy = 0;
    s.baseScale = size / 96;
    s.phase = 0;
    s.life = 0;
    s.maxLife = 0.14;
    s.sprite.texture = this.flareTex;
    s.sprite.tint = color;
    s.sprite.rotation = 0;
    s.sprite.position.set(x, y);
    s.sprite.scale.set(s.baseScale * 1.25, s.baseScale * 0.8);
    s.sprite.alpha = 0.95;
    s.sprite.visible = true;
  }

  spawnRing(x: number, y: number, color: number, baseSize = 24, maxLife = 0.24, shape: 'diamond' | 'orb' | 'bar' = 'orb'): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    const r = Math.min(40, baseSize * 1.04);
    s.active = true;
    s.kind = 'ring';
    s.x = x; s.y = y; s.vx = 0; s.vy = 0;
    s.baseScale = (r * 2) / 108;
    s.phase = shape === 'diamond' ? 0 : 0.18;
    s.life = 0;
    s.maxLife = maxLife;
    s.sprite.texture = shape === 'diamond' ? this.diamondRingTex : this.circleRingTex;
    s.sprite.tint = color;
    s.sprite.rotation = 0;
    s.sprite.position.set(x, y);
    s.sprite.scale.set(s.baseScale * 0.72);
    s.sprite.alpha = 0.92;
    s.sprite.visible = true;
  }

  spawnDualRing(x: number, y: number, color: number, baseSize = 26, shape: 'diamond' | 'orb' | 'bar' = 'orb'): void {
    if (this.reduceMotion) return;
    this.spawnRing(x, y, color, baseSize, 0.25, shape);
    this.spawnRing(x, y, KF_INK, baseSize * 0.68, 0.17, shape);
  }

  spawnCircleRing(x: number, y: number, color: number, radius = 32, maxLife = 0.28): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    s.active = true;
    s.kind = 'circleRing';
    s.x = x; s.y = y; s.vx = 0; s.vy = 0;
    s.baseScale = (radius * 2) / 108;
    s.phase = 0;
    s.life = 0;
    s.maxLife = maxLife;
    s.sprite.texture = this.circleRingTex;
    s.sprite.tint = color;
    s.sprite.rotation = 0;
    s.sprite.position.set(x, y);
    s.sprite.scale.set(s.baseScale * 0.85);
    s.sprite.alpha = 0.9;
    s.sprite.visible = true;
  }

  spawnHoldFlame(x: number, y: number, color: number): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    s.active = true;
    s.kind = 'flame';
    s.x = x + (Math.random() - 0.5) * 34;
    s.y = y + (Math.random() - 0.5) * 6;
    s.vx = (Math.random() - 0.5) * 18;
    s.vy = -105 - Math.random() * 110;
    s.baseScale = 0.42 + Math.random() * 0.36;
    s.phase = Math.random() * 6.28;
    s.life = 0;
    s.maxLife = 0.28 + Math.random() * 0.16;
    s.sprite.texture = this.flameTex;
    s.sprite.tint = Math.random() < 0.28 ? KF_INK : color;
    s.sprite.rotation = 0;
    s.sprite.position.set(s.x, s.y);
    s.sprite.scale.set(s.baseScale * 0.72, s.baseScale);
    s.sprite.alpha = 0.0;
    s.sprite.visible = true;
  }

  update(dtSeconds: number): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    const drag = Math.max(0.7, 1 - dt * 3.8);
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
        const e = easeOutQuart(t);
        s.sprite.scale.set(s.baseScale * (0.72 + e * 0.52));
        s.sprite.rotation = s.phase * e;
        s.sprite.alpha = (1 - t) * 0.88;
      } else if (s.kind === 'circleRing') {
        const e = easeOutQuart(t);
        s.sprite.scale.set(s.baseScale * (0.85 + e * 0.62));
        s.sprite.alpha = (1 - t) * 0.82;
      } else if (s.kind === 'flare') {
        const e = easeOutQuart(t);
        s.sprite.scale.set(s.baseScale * (1.25 + e * 0.35), s.baseScale * Math.max(0.08, 0.9 * (1 - t)));
        s.sprite.alpha = (1 - t) * 0.92;
      } else if (s.kind === 'spark') {
        s.vx *= drag;
        s.vy = s.vy * drag + 220 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const speed = Math.hypot(s.vx, s.vy);
        s.sprite.rotation = Math.atan2(s.vy, s.vx);
        s.sprite.position.set(s.x, s.y);
        const fade = 1 - t;
        s.sprite.scale.set(s.baseScale * (0.45 + speed / 290) * fade, s.baseScale * 0.5 * fade);
        s.sprite.alpha = fade * 0.96;
      } else {
        s.x += (s.vx + Math.sin(s.life * 16 + s.phase) * 26) * dt;
        s.y += s.vy * dt;
        s.sprite.position.set(s.x, s.y);
        const fadeIn = t < 0.16 ? t / 0.16 : 1;
        const fadeOut = 1 - Math.max(0, (t - 0.16) / 0.84);
        s.sprite.scale.set(s.baseScale * (0.68 + t * 0.25), s.baseScale * (0.85 + t * 0.4));
        s.sprite.alpha = fadeIn * fadeOut * 0.72;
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
    this.flareTex.destroy(true);
    this.diamondRingTex.destroy(true);
    this.circleRingTex.destroy(true);
    this.flameTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
