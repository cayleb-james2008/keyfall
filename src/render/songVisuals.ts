import { Container, Graphics } from 'pixi.js';
import type { SongVisualSpec } from '../types/beatmap';
import { clamp, hexToNumber, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';

interface Mote { x: number; y: number; vx: number; vy: number; r: number; a: number; phase: number; }
interface Shard { x: number; y: number; size: number; rot: number; vRot: number; driftX: number; driftY: number; sides: number; accent: boolean; }

const MOTE_COUNT = 26;
const SHARD_COUNT = 14;

/**
 * Zero-GC per-song audio-reactive visual stage rendered strictly behind the dim scrim / playfield.
 * Supports four refined themes derived from each song's real album cover & dynamics.
 */
export class SongVisualsLayer {
  public readonly container = new Container();
  private readonly gfx = new Graphics();
  private spec: SongVisualSpec = {
    theme: 'horizon-pulse', primary: '#38BDF8', secondary: '#F4F2ED', accent: '#FF3D2E',
    bgTint: '#050507', bloom: 0.45, bpm: 120,
  };
  private primaryCol = KF_CYAN;
  private secondaryCol = KF_INK;
  private accentCol = KF_VERMILION;
  private width = 1280;
  private height = 720;
  private reduceMotion = false;
  private smoothBass = 0;
  private smoothMid = 0;

  private readonly motes: Mote[] = [];
  private readonly shards: Shard[] = [];

  constructor() {
    this.container.eventMode = 'none';
    this.container.addChild(this.gfx);
    for (let i = 0; i < MOTE_COUNT; i++) {
      this.motes.push({
        x: Math.random(), y: Math.random(),
        vx: (Math.random() - 0.5) * 0.015, vy: -0.008 - Math.random() * 0.018,
        r: 1.2 + Math.random() * 2.4, a: 0.14 + Math.random() * 0.28, phase: Math.random() * Math.PI * 2,
      });
    }
    for (let i = 0; i < SHARD_COUNT; i++) {
      this.shards.push({
        x: Math.random(), y: Math.random(),
        size: 18 + Math.random() * 38, rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.35, driftX: (Math.random() - 0.5) * 0.02,
        driftY: -0.01 - Math.random() * 0.02, sides: i % 2 === 0 ? 3 : 4, accent: i % 3 === 0,
      });
    }
  }

  setSpec(spec?: SongVisualSpec): void {
    if (!spec) return;
    this.spec = spec;
    this.primaryCol = hexToNumber(spec.primary, KF_CYAN);
    this.secondaryCol = hexToNumber(spec.secondary, KF_INK);
    this.accentCol = hexToNumber(spec.accent, KF_VERMILION);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) this.gfx.clear();
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
  }

  update(bassEnergy: number, midEnergy: number, songTimeMs: number, dtSeconds: number): void {
    const g = this.gfx;
    g.clear();
    if (this.reduceMotion) return;

    const dt = clamp(dtSeconds, 0.001, 0.05);
    this.smoothBass += (clamp(bassEnergy, 0, 1) - this.smoothBass) * 0.25;
    this.smoothMid += (clamp(midEnergy, 0, 1) - this.smoothMid) * 0.22;

    const b = this.smoothBass, m = this.smoothMid, bloom = clamp(this.spec.bloom || 0.45, 0.2, 0.85);
    const tSec = songTimeMs * 0.001;
    const bpm = Math.max(60, Math.min(240, this.spec.bpm || 120));
    const beatPos = tSec * (bpm / 60);
    const beatFrac = beatPos - Math.floor(beatPos);
    const beatHit = Math.exp(-beatFrac * 4.5);

    switch (this.spec.theme) {
      case 'noir-grain':
        this.drawNoirGrain(g, tSec, b, beatHit, bloom, dt);
        break;
      case 'prism-shards':
        this.drawPrismShards(g, b, m, beatHit, bloom, dt);
        break;
      case 'vinyl-orbit':
        this.drawVinylOrbit(g, tSec, b, beatHit, bloom);
        break;
      default:
        this.drawHorizonPulse(g, tSec, b, m, beatFrac, beatHit, bloom);
        break;
    }
  }

  private drawNoirGrain(g: Graphics, tSec: number, b: number, beat: number, bloom: number, dt: number): void {
    const w = this.width, h = this.height;
    const shaftA = (0.045 + b * 0.065 + beat * 0.04) * bloom;
    for (let i = 0; i < 3; i++) {
      const sway = Math.sin(tSec * (0.28 + i * 0.09) + i * 2.1) * w * 0.08;
      const topX = w * (0.18 + i * 0.32) + sway;
      const spread = 84 + i * 24 + b * 28;
      g.poly([topX - spread * 0.35, 0, topX + spread * 0.35, 0, topX + spread * 1.15, h, topX - spread * 0.75, h])
        .fill({ color: i === 1 ? this.accentCol : this.primaryCol, alpha: shaftA });
    }
    for (const p of this.motes) {
      p.x = (p.x + p.vx * dt + 1) % 1;
      p.y = (p.y + p.vy * (1 + b * 1.2) * dt + 1) % 1;
      const pulse = 0.6 + 0.4 * Math.sin(tSec * 2.2 + p.phase);
      g.circle(p.x * w, p.y * h, p.r * (1 + beat * 0.45))
        .fill({ color: this.secondaryCol, alpha: p.a * pulse * bloom * 1.3 });
    }
  }

  private drawHorizonPulse(g: Graphics, tSec: number, b: number, m: number, frac: number, beat: number, bloom: number): void {
    const cx = this.width * 0.5, cy = this.height * 0.52;
    const maxR = Math.hypot(this.width, this.height) * 0.46;
    for (let i = 0; i < 3; i++) {
      const phase = (frac + i / 3) % 1;
      const r = 64 + phase * maxR;
      const alpha = (1 - phase) * (0.14 + b * 0.22) * bloom;
      g.circle(cx, cy, r).stroke({ width: 1.4 + beat * 1.2, color: i === 0 ? this.accentCol : this.primaryCol, alpha });
    }
    const ribs = 14, yBase = this.height * 0.78;
    for (let i = 0; i < ribs; i++) {
      const u = i / (ribs - 1);
      const y = yBase + (u - 0.5) * this.height * 0.28;
      const wave = Math.sin(tSec * 2.6 + i * 0.55) * (12 + m * 28);
      const xOff = this.width * 0.06;
      g.moveTo(xOff, y + wave * 0.4)
        .quadraticCurveTo(cx, y - wave, this.width - xOff, y + wave * 0.4)
        .stroke({ width: 1, color: i % 3 === 0 ? this.accentCol : this.primaryCol, alpha: (0.06 + m * 0.14) * bloom });
    }
  }

  private drawPrismShards(g: Graphics, b: number, m: number, beat: number, bloom: number, dt: number): void {
    const w = this.width, h = this.height;
    for (const s of this.shards) {
      s.x = (s.x + s.driftX * (1 + b * 1.6) * dt + 1) % 1;
      s.y = (s.y + s.driftY * (1 + m * 1.4) * dt + 1) % 1;
      s.rot += s.vRot * (1 + beat * 1.8) * dt;
      const px = s.x * w, py = s.y * h, rad = s.size * (1 + beat * 0.22);
      const pts: number[] = [];
      for (let k = 0; k < s.sides; k++) {
        const a = s.rot + (Math.PI * 2 * k) / s.sides;
        pts.push(px + Math.cos(a) * rad, py + Math.sin(a) * rad);
      }
      const col = s.accent ? this.accentCol : this.primaryCol;
      g.poly(pts).fill({ color: col, alpha: (0.035 + b * 0.055) * bloom })
        .stroke({ width: 1.1, color: col, alpha: (0.14 + beat * 0.22) * bloom });
    }
  }

  private drawVinylOrbit(g: Graphics, tSec: number, b: number, beat: number, bloom: number): void {
    const cx = this.width * 0.5, cy = this.height * 0.5;
    const baseR = Math.min(this.width, this.height) * 0.24;
    for (let i = 0; i < 6; i++) {
      const r = baseR + i * 58 + b * 16;
      const alpha = (0.06 + (i % 2 === 0 ? 0.05 : 0.02) + beat * 0.08) * bloom;
      g.circle(cx, cy, r).stroke({ width: 1, color: i % 2 === 0 ? this.primaryCol : this.secondaryCol, alpha });
    }
    for (let i = 0; i < 4; i++) {
      const r = baseR + (i + 1) * 86;
      const ang = tSec * (0.28 + i * 0.14) * (i % 2 === 0 ? 1 : -1) + i * 1.5;
      const px = cx + Math.cos(ang) * r, py = cy + Math.sin(ang) * r;
      g.circle(px, py, 3.5 + beat * 3.5).fill({ color: i % 2 === 0 ? this.accentCol : this.primaryCol, alpha: 0.45 * bloom });
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
