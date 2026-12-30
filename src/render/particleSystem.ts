import { Container, Graphics } from 'pixi.js';
import { clamp, easeOutCubic } from './colorUtils';

interface ParticleSlot {
  active: boolean;
  kind: 'spark' | 'ring' | 'flame';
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

const POOL_SIZE = 120;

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
        active: false,
        kind: 'spark',
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 4,
        life: 0,
        maxLife: 0.3,
        color: 0xffffff,
        g,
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

  spawnBurst(x: number, y: number, color: number, count = 8, power = 1): void {
    if (this.reduceMotion) return;
    const n = Math.min(count, 16);
    for (let i = 0; i < n; i++) {
      const s = this.acquire();
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.45;
      const speed = (90 + Math.random() * 190) * power;
      s.active = true;
      s.kind = 'spark';
      s.x = x;
      s.y = y;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed - 40;
      s.size = 2.5 + Math.random() * 3;
      s.life = 0;
      s.maxLife = 0.24 + Math.random() * 0.16;
      s.color = color;
      s.g.clear();
      s.g.circle(0, 0, s.size).fill({ color });
      s.g.visible = true;
    }
  }

  spawnRing(x: number, y: number, color: number, baseSize = 26): void {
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
    s.maxLife = 0.28;
    s.color = color;
    s.g.clear();
    s.g.circle(0, 0, baseSize).stroke({ width: 3.5, color });
    s.g.visible = true;
  }

  spawnHoldFlame(x: number, y: number, color: number): void {
    if (this.reduceMotion) return;
    const s = this.acquire();
    s.active = true;
    s.kind = 'flame';
    s.x = x + (Math.random() - 0.5) * 28;
    s.y = y;
    s.vx = (Math.random() - 0.5) * 28;
    s.vy = -85 - Math.random() * 90;
    s.size = 3 + Math.random() * 4;
    s.life = 0;
    s.maxLife = 0.22 + Math.random() * 0.12;
    s.color = color;
    s.g.clear();
    s.g.roundRect(-s.size * 0.6, -s.size, s.size * 1.2, s.size * 2.1, s.size * 0.5).fill({ color });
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
        const sc = 0.75 + easeOutCubic(t) * 1.55;
        s.g.position.set(s.x, s.y);
        s.g.scale.set(sc);
        s.g.alpha = (1 - t) * 0.85;
      } else {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.kind === 'spark') s.vy += 420 * dt;
        const sc = 1 - t * 0.65;
        s.g.position.set(s.x, s.y);
        s.g.scale.set(sc);
        s.g.alpha = (1 - t) * (s.kind === 'flame' ? 0.75 : 0.95);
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
