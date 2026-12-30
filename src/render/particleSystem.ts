import { Container, Graphics } from 'pixi.js';
import { clamp, easeOutCubic, KF_INK } from './colorUtils';

type ParticleKind = 'spark' | 'ring' | 'circleRing' | 'flame';

interface ParticleSlot {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: number;
  g: Graphics;
}

const POOL_SIZE = 180;

export class ParticleSystem {
  public readonly container = new Container();
  private readonly pool: ParticleSlot[] = [];
  private cursor = 0;
  private reduceMotion = false;

  constructor() {
    this.container.eventMode = 'none';
    for (let i = 0; i < POOL_SIZE; i++) {
      const g = new Graphics();
      g.visible = false;
      this.container.addChild(g);
      this.pool.push({
        active: false, kind: 'spark', x: 0, y: 0, vx: 0, vy: 0,
        size: 3, life: 0, maxLife: 0.28, color: 0xffffff, g,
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
      const sparkCol = whiteCore && i % 3 === 0 ? KF_INK : color;
      s.active = true;
      s.kind = 'spark';
      s.x = x;
      s.y = y;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed - 32 * power;
      s.size = (whiteCore ? 2.2 : 1.9) + Math.random() * 2.4;
      s.life = 0;
      s.maxLife = 0.21 + Math.random() * 0.14;
      s.color = sparkCol;
      s.g.clear();
      s.g.circle(0, 0, s.size).fill({ color: sparkCol });
      s.g.position.set(x, y);
      s.g.scale.set(1);
      s.g.alpha = 0.96;
      s.g.visible = true;
    }
  }

  spawnRing(x: number, y: number, color: number, baseSize = 24, maxLife = 0.21, shape: 'diamond' | 'orb' | 'bar' = 'orb'): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    s.active = true;
    s.kind = 'ring';
    s.x = x;
    s.y = y;
    s.vx = 0;
    s.vy = 0;
    s.size = baseSize;
    s.life = 0;
    s.maxLife = maxLife;
    s.color = color;
    const r = Math.min(34, baseSize * 0.92);
    s.g.clear();
    if (shape === 'diamond') {
      s.g.poly([0, -r, r, 0, 0, r, -r, 0]).stroke({ width: 2.2, color, alpha: 0.92 });
    } else {
      s.g.circle(0, 0, r).stroke({ width: 2.2, color, alpha: 0.92 });
    }
    s.g.position.set(x, y);
    s.g.scale.set(0.86);
    s.g.alpha = 0.92;
    s.g.visible = true;
  }

  spawnDualRing(x: number, y: number, color: number, baseSize = 26, shape: 'diamond' | 'orb' | 'bar' = 'orb'): void {
    if (this.reduceMotion) return;
    this.spawnRing(x, y, color, baseSize * 1.0, 0.22, shape);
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
    s.size = radius;
    s.life = 0;
    s.maxLife = maxLife;
    s.color = color;
    s.g.clear();
    s.g.circle(0, 0, radius).stroke({ width: 2.6, color, alpha: 0.92 });
    s.g.circle(0, 0, radius * 0.9).stroke({ width: 1.2, color: KF_INK, alpha: 0.55 });
    s.g.position.set(x, y);
    s.g.scale.set(0.95);
    s.g.alpha = 0.9;
    s.g.visible = true;
  }

  spawnHoldFlame(x: number, y: number, color: number): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    const emberCol = Math.random() < 0.28 ? KF_INK : color;
    s.active = true;
    s.kind = 'flame';
    s.x = x + (Math.random() - 0.5) * 36;
    s.y = y;
    s.vx = (Math.random() - 0.5) * 20;
    s.vy = -125 - Math.random() * 115;
    s.size = 1.9 + Math.random() * 2.6;
    s.life = 0;
    s.maxLife = 0.2 + Math.random() * 0.12;
    s.color = emberCol;
    s.g.clear();
    s.g.roundRect(-1.1, -s.size * 2.4, 2.2, s.size * 4.8, 1).fill({ color: emberCol });
    s.g.position.set(s.x, s.y);
    s.g.scale.set(1);
    s.g.alpha = 0.88;
    s.g.visible = true;
  }

  update(dtSeconds: number): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    for (const s of this.pool) {
      if (!s.active) continue;
      s.life += dt;
      const t = s.life / s.maxLife;
      if (t >= 1) {
        s.active = false;
        s.g.visible = false;
        continue;
      }
      if (s.kind === 'ring') {
        s.g.position.set(s.x, s.y);
        s.g.scale.set(0.86 + easeOutCubic(t) * 0.34);
        s.g.alpha = (1 - t) * 0.88;
      } else if (s.kind === 'circleRing') {
        s.g.position.set(s.x, s.y);
        s.g.scale.set(0.95 + easeOutCubic(t) * 0.52);
        s.g.alpha = (1 - t) * 0.84;
      } else {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.kind === 'spark') s.vy += 360 * dt;
        s.g.position.set(s.x, s.y);
        s.g.scale.set(1 - t * 0.55);
        s.g.alpha = (1 - t) * (s.kind === 'flame' ? 0.82 : 0.94);
      }
    }
  }

  clear(): void {
    for (const s of this.pool) {
      s.active = false;
      s.g.visible = false;
    }
  }

  destroy(): void {
    this.clear();
    this.container.destroy({ children: true });
  }
}
