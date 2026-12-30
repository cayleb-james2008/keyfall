import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { StdObject, StdSlider, Vec2 } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import { clamp, hexToNumber, JUDGMENT_COLORS, JUDGMENT_LABELS } from './colorUtils';
import { HitErrorBar } from './hitErrorBar';
import { ParticleSystem } from './particleSystem';
import { createSkinTexturePack, type SkinTexturePack } from './skinTextures';

export interface StdRenderOptions {
  skin: SkinConfig;
  bgDim?: number;
  reduceMotion?: boolean;
  ar?: number;
  cs?: number;
}

export interface StdRenderFrame {
  objects: readonly StdObject[];
  completedIds?: ReadonlySet<number>;
  snapshot: GameSnapshot;
  cursor: Vec2;
  spinnerRpm?: number;
  spinnerProgress?: number;
  dtSeconds: number;
  hidden?: boolean;
}

function arToPreempt(ar: number): number {
  return ar < 5 ? 1200 + (600 * (5 - ar)) / 5 : ar === 5 ? 1200 : 1200 - (750 * (ar - 5)) / 5;
}

function csToRadius(cs: number): number {
  return 54.4 - 4.48 * cs;
}

function sampleSliderAt(slider: StdSlider, progress01: number): Vec2 {
  const path = slider.sampledPath;
  if (path.length === 0) return { x: slider.x, y: slider.y };
  if (path.length === 1) return path[0];
  const target = clamp(progress01, 0, 1) * slider.totalLength;
  const lens = slider.pathLengths;
  for (let i = 1; i < path.length; i++) {
    const l0 = lens[i - 1] ?? 0;
    const l1 = lens[i] ?? slider.totalLength;
    if (l1 >= target) {
      const t = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
      return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t };
    }
  }
  return path[path.length - 1];
}

export class StdRenderer {
  public readonly root = new Container();
  private readonly playfield = new Container();
  private readonly frameGfx = new Graphics();
  private readonly followGfx = new Graphics();
  private readonly sliderGfx = new Graphics();
  private readonly objectLayer = new Container();
  private readonly spinnerGfx = new Graphics();
  private readonly spinnerText: Text;
  private readonly trailGfx = new Graphics();
  private readonly cursorSprite: Sprite;
  private readonly judgeText: Text;
  private readonly particles = new ParticleSystem();
  private readonly errorBar = new HitErrorBar();
  private readonly circlePool: Array<{ root: Container; fill: Sprite; overlay: Sprite; approach: Sprite; num: Text }> = [];

  private textures: SkinTexturePack;
  private opts: Required<StdRenderOptions>;
  private trail: Vec2[] = [];
  private pfScale = 1;
  private pfX = 0;
  private pfY = 0;
  private width = 1280;
  private height = 720;
  private lastJudgeStamp = -1;
  private judgeTimer = 0;

  constructor(options: StdRenderOptions) {
    this.opts = {
      skin: options.skin,
      bgDim: options.bgDim ?? 0.78,
      reduceMotion: options.reduceMotion ?? false,
      ar: options.ar ?? 8.5,
      cs: options.cs ?? 4,
    };
    this.textures = createSkinTexturePack(this.opts.skin);
    this.particles.setReduceMotion(this.opts.reduceMotion);

    this.cursorSprite = new Sprite(this.textures.customCursor ?? this.textures.cursor);
    this.cursorSprite.anchor.set(0.5);

    this.spinnerText = new Text({
      text: '',
      style: new TextStyle({ fontFamily: 'JetBrains Mono, monospace', fontSize: 18, fontWeight: '700', fill: '#F8FAFC' }),
    });
    this.spinnerText.anchor.set(0.5);

    this.judgeText = new Text({
      text: '',
      style: new TextStyle({ fontFamily: 'Space Grotesk, Inter, sans-serif', fontSize: 28, fontWeight: '800', letterSpacing: 2, fill: '#38BDF8' }),
    });
    this.judgeText.anchor.set(0.5);

    this.playfield.addChild(this.frameGfx, this.followGfx, this.sliderGfx, this.objectLayer, this.spinnerGfx, this.spinnerText, this.particles.container, this.trailGfx, this.cursorSprite);
    this.root.addChild(this.playfield, this.judgeText, this.errorBar.container);
    this.resize(this.width, this.height);
  }

  private getCircle(idx: number) {
    while (this.circlePool.length <= idx) {
      const root = new Container();
      const fill = new Sprite(this.textures.hitCircle);
      const overlay = new Sprite(this.textures.hitCircleOverlay);
      const approach = new Sprite(this.textures.approachRing);
      const num = new Text({
        text: '1',
        style: new TextStyle({ fontFamily: 'Space Grotesk, Inter, sans-serif', fontSize: 28, fontWeight: '800', fill: '#090C12' }),
      });
      fill.anchor.set(0.5);
      overlay.anchor.set(0.5);
      approach.anchor.set(0.5);
      num.anchor.set(0.5);
      root.addChild(fill, overlay, num, approach);
      root.visible = false;
      this.objectLayer.addChild(root);
      this.circlePool.push({ root, fill, overlay, approach, num });
    }
    return this.circlePool[idx];
  }

  setOptions(partial: Partial<StdRenderOptions>): void {
    Object.assign(this.opts, partial);
    if (partial.skin) {
      this.textures.destroy();
      this.textures = createSkinTexturePack(partial.skin);
    }
    if (partial.reduceMotion !== undefined) this.particles.setReduceMotion(partial.reduceMotion);
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.pfScale = Math.min((this.width * 0.86) / 512, (this.height * 0.78) / 384);
    this.pfX = (this.width - 512 * this.pfScale) / 2;
    this.pfY = (this.height - 384 * this.pfScale) / 2;
    this.playfield.position.set(this.pfX, this.pfY);
    this.playfield.scale.set(this.pfScale);

    this.frameGfx.clear();
    this.frameGfx.roundRect(-8, -8, 528, 400, 12).fill({ color: 0x06080d, alpha: 0.78 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.12 });
    this.judgeText.position.set(this.width / 2, this.pfY + 384 * this.pfScale + 24);
    this.errorBar.setWidth(Math.min(320, this.width * 0.42));
    this.errorBar.container.position.set(this.width / 2, this.height - 26);
  }

  update(frame: StdRenderFrame): void {
    const now = frame.snapshot.songTimeMs;
    const preempt = arToPreempt(this.opts.ar);
    const fadeIn = Math.min(400, preempt * 0.6);
    const radius = csToRadius(this.opts.cs);
    const palette = this.opts.skin.colors.comboPalette;

    this.followGfx.clear();
    this.sliderGfx.clear();
    this.spinnerGfx.clear();
    this.spinnerText.visible = false;
    for (const c of this.circlePool) c.root.visible = false;

    const visible: StdObject[] = [];
    for (const obj of frame.objects) {
      if (frame.completedIds?.has(obj.id)) continue;
      const endMs = obj.kind === 'circle' ? obj.timeMs + 160 : obj.endTimeMs + 180;
      if (now >= obj.timeMs - preempt && now <= endMs) visible.push(obj);
    }

    // Follow points between consecutive objects
    for (let i = 0; i < visible.length - 1; i++) {
      const a = visible[i];
      const b = visible[i + 1];
      if (b.newCombo || a.kind === 'spinner' || b.kind === 'spinner') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < radius * 2.2) continue;
      const alpha = clamp((now - (a.timeMs - preempt * 0.8)) / 240, 0, 0.35);
      for (let step = 32; step < dist - 28; step += 28) {
        const t = step / dist;
        this.followGfx.circle(a.x + dx * t, a.y + dy * t, 2.2).fill({ color: 0xffffff, alpha });
      }
    }

    let cIdx = 0;
    for (let i = visible.length - 1; i >= 0; i--) {
      const obj = visible[i];
      const alpha = clamp((now - (obj.timeMs - preempt)) / fadeIn, 0, 1);
      const col = hexToNumber(palette[obj.comboIndex % palette.length] ?? '#38BDF8');

      if (obj.kind === 'spinner') {
        const prog = clamp(frame.spinnerProgress ?? 0, 0, 1);
        this.spinnerGfx.circle(256, 192, 130).stroke({ width: 6, color: 0x334155, alpha: 0.7 });
        this.spinnerGfx.circle(256, 192, 130 * (1 - prog * 0.45)).stroke({ width: 5, color: col, alpha: 0.9 });
        this.spinnerGfx.arc(256, 192, 140, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog).stroke({ width: 6, color: 0x38bdf8, alpha: 0.95 });
        this.spinnerText.visible = true;
        this.spinnerText.position.set(256, 192);
        this.spinnerText.text = `${Math.round(frame.spinnerRpm ?? 0)} RPM`;
        continue;
      }

      if (obj.kind === 'slider' && obj.sampledPath.length > 1) {
        const drawPath = (w: number, color: number, a: number) => {
          this.sliderGfx.moveTo(obj.sampledPath[0].x, obj.sampledPath[0].y);
          for (let p = 1; p < obj.sampledPath.length; p++) this.sliderGfx.lineTo(obj.sampledPath[p].x, obj.sampledPath[p].y);
          this.sliderGfx.stroke({ width: w, color, alpha: a, cap: 'round', join: 'round' });
        };
        drawPath(radius * 2.02, hexToNumber(this.opts.skin.colors.sliderBorder), alpha * 0.9);
        drawPath(radius * 1.72, hexToNumber(this.opts.skin.colors.sliderTrack), alpha * 0.88);
        drawPath(radius * 1.5, col, alpha * 0.24);

        if (now >= obj.timeMs && now <= obj.endTimeMs) {
          const span = Math.max(1, obj.endTimeMs - obj.timeMs);
          const raw = ((now - obj.timeMs) / span) * obj.slides;
          const slideIdx = Math.floor(raw);
          const frac = slideIdx % 2 === 0 ? raw - slideIdx : 1 - (raw - slideIdx);
          const ball = sampleSliderAt(obj, frac);
          this.sliderGfx.circle(ball.x, ball.y, radius * 1.48).stroke({ width: 3, color: 0xffffff, alpha: 0.85 });
          this.sliderGfx.circle(ball.x, ball.y, radius * 0.78).fill({ color: col, alpha: 0.95 }).stroke({ width: 3, color: 0xffffff, alpha: 0.95 });
        }
      }

      const c = this.getCircle(cIdx++);
      c.root.visible = true;
      c.root.position.set(obj.x, obj.y);
      c.root.alpha = frame.hidden ? alpha * clamp((obj.timeMs - now) / 260, 0, 1) : alpha;
      c.fill.texture = this.textures.hitCircle;
      c.fill.tint = col;
      c.fill.width = c.fill.height = radius * 2;
      c.overlay.texture = this.textures.customHitCircle ?? this.textures.hitCircleOverlay;
      c.overlay.width = c.overlay.height = radius * 2;
      c.num.text = String(obj.comboNumber);
      c.num.style.fontSize = Math.round(radius * 0.95);
      const tLeft = clamp((obj.timeMs - now) / preempt, 0, 1);
      c.approach.visible = now <= obj.timeMs;
      c.approach.tint = hexToNumber(this.opts.skin.colors.approachRing);
      c.approach.width = c.approach.height = radius * (2 + tLeft * 2.5);
    }

    // Silky cursor + tapered trail
    this.trail.push({ x: clamp(frame.cursor.x, -40, 552), y: clamp(frame.cursor.y, -40, 424) });
    if (this.trail.length > (this.opts.reduceMotion ? 1 : 14)) this.trail.shift();
    this.trailGfx.clear();
    const trailColor = hexToNumber(this.opts.skin.colors.cursorTrail);
    for (let i = 1; i < this.trail.length; i++) {
      const f = i / this.trail.length;
      this.trailGfx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y).lineTo(this.trail[i].x, this.trail[i].y);
      this.trailGfx.stroke({ width: 10 * f, color: trailColor, alpha: f * 0.48, cap: 'round' });
    }
    this.cursorSprite.texture = this.textures.customCursor ?? this.textures.cursor;
    this.cursorSprite.position.set(frame.cursor.x, frame.cursor.y);
    this.cursorSprite.width = this.cursorSprite.height = 38;

    if (frame.snapshot.lastJudgment && frame.snapshot.lastJudgmentTimeMs !== this.lastJudgeStamp) {
      this.lastJudgeStamp = frame.snapshot.lastJudgmentTimeMs;
      this.judgeTimer = 0.38;
      this.judgeText.text = JUDGMENT_LABELS[frame.snapshot.lastJudgment];
      this.judgeText.style.fill = JUDGMENT_COLORS[frame.snapshot.lastJudgment];
      this.particles.spawnBurst(frame.cursor.x, frame.cursor.y, JUDGMENT_COLORS[frame.snapshot.lastJudgment], 8, 0.7);
    }
    this.judgeTimer = Math.max(0, this.judgeTimer - frame.dtSeconds);
    this.judgeText.visible = this.judgeTimer > 0;
    this.judgeText.alpha = clamp(this.judgeTimer / 0.2, 0, 1);

    this.errorBar.update(frame.snapshot.recentErrors, now, frame.snapshot.meanErrorMs);
    this.particles.update(frame.dtSeconds);
  }

  screenToPlayfield(screenX: number, screenY: number): Vec2 {
    return { x: (screenX - this.pfX) / this.pfScale, y: (screenY - this.pfY) / this.pfScale };
  }

  destroy(): void {
    this.particles.destroy();
    this.errorBar.destroy();
    this.textures.destroy();
    this.root.destroy({ children: true });
  }
}

export function createStdRenderer(options: StdRenderOptions): StdRenderer {
  return new StdRenderer(options);
}
