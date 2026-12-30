import { Container, Graphics, Sprite } from 'pixi.js';
import type { StdObject, TimingPoint, Vec2 } from '../types/beatmap';
import { clamp, hexToNumber, KF_CYAN, KF_HIGHWAY, KF_INK } from './colorUtils';
import { HitErrorBar } from './hitErrorBar';
import { ParticleSystem } from './particleSystem';
import { createSkinTexturePack, type SkinTexturePack } from './skinTextures';
import { StageBackdrop } from './stageBackdrop';
import {
  arToPreempt,
  createStdCircleSlot,
  csToRadius,
  drawStdCursorTrail,
  drawStdFollowPoints,
  drawStdPlayfieldFrame,
  drawStdSliderBody,
  drawStdSpinnerDisc,
  type StdCircleSlot,
  type StdRenderFrame,
  type StdRenderOptions,
} from './stdDrawHelpers';
import { StdHud } from './stdHud';

export type { StdRenderFrame, StdRenderOptions } from './stdDrawHelpers';

const TRAIL_CAP = 18;

export class StdRenderer {
  public readonly root = new Container();
  private readonly backdrop: StageBackdrop;
  private readonly playfield = new Container();
  private readonly frameGfx = new Graphics();
  private readonly followGfx = new Graphics();
  private readonly sliderGfx = new Graphics();
  private readonly reverseLayer = new Container();
  private readonly objectLayer = new Container();
  private readonly spinnerGfx = new Graphics();
  private readonly trailGfx = new Graphics();
  private readonly cursorSprite: Sprite;
  private readonly hud = new StdHud();
  private readonly particles = new ParticleSystem();
  private readonly errorBar = new HitErrorBar();
  private readonly circlePool: StdCircleSlot[] = [];
  private readonly reversePool: Sprite[] = [];
  private readonly visibleScratch: StdObject[] = [];
  private readonly vecScratch: Vec2 = { x: 0, y: 0 };

  private readonly trailX = new Float32Array(TRAIL_CAP);
  private readonly trailY = new Float32Array(TRAIL_CAP);
  private trailHead = 0;
  private trailCount = 0;

  private textures: SkinTexturePack;
  private opts: Required<Omit<StdRenderOptions, 'coverUrl' | 'timingPoints' | 'bpm'>> & {
    coverUrl?: string;
    timingPoints?: readonly TimingPoint[];
    bpm?: number;
  };
  private pfScale = 1;
  private pfX = 0;
  private pfY = 0;
  private width = 1280;
  private height = 720;
  private spinnerAngle = 0;

  constructor(options: StdRenderOptions) {
    this.opts = {
      skin: options.skin,
      bgDim: options.bgDim ?? 0.8,
      reduceMotion: options.reduceMotion ?? false,
      ar: options.ar ?? 8.5,
      cs: options.cs ?? 4,
      coverUrl: options.coverUrl,
      timingPoints: options.timingPoints,
      bpm: options.bpm,
    };
    this.textures = createSkinTexturePack(this.opts.skin);
    this.particles.setReduceMotion(this.opts.reduceMotion);
    this.backdrop = new StageBackdrop(this.opts.skin.colors.stageBg, this.opts.bgDim, this.opts.coverUrl, this.opts.reduceMotion);
    this.backdrop.setAccent(this.opts.skin.colors.accent);
    this.backdrop.setShowEqualizer(false);

    this.cursorSprite = new Sprite(this.textures.customCursor ?? this.textures.cursor);
    this.cursorSprite.anchor.set(0.5);

    this.playfield.addChild(
      this.frameGfx, this.followGfx, this.sliderGfx, this.reverseLayer,
      this.objectLayer, this.spinnerGfx, this.hud.spinnerOverlay,
      this.particles.container, this.trailGfx, this.cursorSprite,
    );
    this.root.addChild(this.backdrop.container, this.playfield, this.hud.container, this.errorBar.container);
    this.resize(this.width, this.height);
  }

  private getCircle(idx: number): StdCircleSlot {
    while (this.circlePool.length <= idx) {
      this.circlePool.push(createStdCircleSlot(this.textures, this.objectLayer));
    }
    return this.circlePool[idx];
  }

  private placeReverseArrow(idx: number, x: number, y: number, rot: number, size: number, alpha: number): void {
    while (this.reversePool.length <= idx) {
      const sp = new Sprite(this.textures.reverseArrow);
      sp.anchor.set(0.5);
      sp.visible = false;
      this.reverseLayer.addChild(sp);
      this.reversePool.push(sp);
    }
    const rev = this.reversePool[idx];
    rev.texture = this.textures.reverseArrow;
    rev.position.set(x, y);
    rev.rotation = rot;
    rev.width = rev.height = size;
    rev.alpha = alpha;
    rev.visible = true;
  }

  setOptions(partial: Partial<StdRenderOptions>): void {
    Object.assign(this.opts, partial);
    if (partial.coverUrl !== undefined) void this.backdrop.setCoverUrl(partial.coverUrl);
    if (partial.skin) {
      this.textures.destroy();
      this.textures = createSkinTexturePack(partial.skin);
      this.backdrop.setAccent(partial.skin.colors.accent);
      for (let i = 0; i < this.reversePool.length; i++) this.reversePool[i].texture = this.textures.reverseArrow;
    }
    if (partial.reduceMotion !== undefined) {
      this.particles.setReduceMotion(partial.reduceMotion);
      this.backdrop.setReduceMotion(partial.reduceMotion);
    }
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.pfScale = Math.min((this.width * 0.8) / 512, (this.height * 0.68) / 384);
    const pfW = 512 * this.pfScale;
    const pfH = 384 * this.pfScale;
    this.pfX = Math.round((this.width - pfW) / 2);
    this.pfY = Math.round((this.height - pfH) / 2) - 16;
    this.playfield.position.set(this.pfX, this.pfY);
    this.playfield.scale.set(this.pfScale);

    this.backdrop.resize(this.width, this.height, this.opts.skin.colors.stageBg, this.opts.bgDim);
    this.backdrop.setPlayfieldRect(
      this.pfX - 12 * this.pfScale,
      this.pfY - 12 * this.pfScale,
      pfW + 24 * this.pfScale,
      pfH + 24 * this.pfScale,
      16,
      16,
    );
    drawStdPlayfieldFrame(this.frameGfx);

    const pfBottom = this.pfY + pfH + 12 * this.pfScale;
    const errorY = Math.min(this.height - 34, Math.max(pfBottom + 64, this.height - 42));
    this.hud.layout(Math.round(this.width / 2), Math.round(pfBottom + 18));
    this.errorBar.setWidth(Math.min(320, Math.max(216, this.width * 0.34)));
    this.errorBar.container.position.set(Math.round(this.width / 2), Math.round(errorY));
  }

  update(frame: StdRenderFrame): void {
    const now = frame.snapshot.songTimeMs;
    const preempt = arToPreempt(this.opts.ar);
    const fadeIn = Math.min(400, preempt * 0.6);
    const radius = csToRadius(this.opts.cs);
    const palette = this.opts.skin.colors.comboPalette;
    const borderCol = hexToNumber(this.opts.skin.colors.sliderBorder, KF_INK);
    const trackCol = hexToNumber(this.opts.skin.colors.sliderTrack, KF_HIGHWAY);
    const approachCol = hexToNumber(this.opts.skin.colors.approachRing, KF_CYAN);
    const pulse = this.opts.reduceMotion ? 0 : clamp(frame.bassEnergy ?? 0, 0, 1);

    this.backdrop.syncTexture(this.textures.stageBackdrop);
    this.backdrop.update(pulse, now, frame.dtSeconds);

    this.sliderGfx.clear();
    this.spinnerGfx.clear();
    this.hud.hideSpinner();
    for (let i = 0; i < this.circlePool.length; i++) this.circlePool[i].root.visible = false;
    for (let i = 0; i < this.reversePool.length; i++) this.reversePool[i].visible = false;

    const visible = this.visibleScratch;
    visible.length = 0;
    for (let i = 0; i < frame.objects.length; i++) {
      const obj = frame.objects[i];
      if (frame.completedIds?.has(obj.id)) continue;
      const endMs = obj.kind === 'circle' ? obj.timeMs + 160 : obj.endTimeMs + 180;
      if (now >= obj.timeMs - preempt && now <= endMs) visible.push(obj);
    }

    drawStdFollowPoints(this.followGfx, visible, now, preempt, radius);

    let cIdx = 0;
    let rIdx = 0;
    const beatScale = this.opts.reduceMotion ? 1 : 0.94 + Math.sin(now * 0.014) * 0.08;
    for (let i = visible.length - 1; i >= 0; i--) {
      const obj = visible[i];
      const alpha = clamp((now - (obj.timeMs - preempt)) / fadeIn, 0, 1);
      const col = hexToNumber(palette[obj.comboIndex % palette.length] ?? '#38BDF8', KF_CYAN);

      if (obj.kind === 'spinner') {
        const rpm = frame.spinnerRpm ?? 0;
        if (!this.opts.reduceMotion) this.spinnerAngle += ((rpm / 60) * Math.PI * 2 + 0.65) * frame.dtSeconds;
        drawStdSpinnerDisc(this.spinnerGfx, frame.spinnerProgress ?? 0, rpm, col, this.spinnerAngle);
        this.hud.showSpinner(rpm);
        continue;
      }

      if (obj.kind === 'slider' && obj.sampledPath.length > 1) {
        drawStdSliderBody(this.sliderGfx, obj, radius, borderCol, trackCol, col, alpha, now, this.vecScratch);
        if (obj.slides > 1) {
          const p = obj.sampledPath;
          const tail = p[p.length - 1];
          const prev = p[p.length - 2];
          this.placeReverseArrow(rIdx++, tail.x, tail.y, Math.atan2(prev.y - tail.y, prev.x - tail.x), radius * 1.12 * beatScale, alpha);
          if (obj.slides > 2 && now >= obj.timeMs) {
            this.placeReverseArrow(rIdx++, p[0].x, p[0].y, Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x), radius * 1.12 * beatScale, alpha);
          }
        }
      }

      const c = this.getCircle(cIdx++);
      c.root.visible = true;
      c.root.position.set(obj.x, obj.y);
      c.root.alpha = frame.hidden ? alpha * clamp((obj.timeMs - now) / 260, 0, 1) : alpha;
      c.core.texture = this.textures.hitCircleCore;
      c.core.width = c.core.height = radius * 2;
      c.fill.texture = this.textures.hitCircle;
      c.fill.tint = col;
      c.fill.width = c.fill.height = radius * 2;
      c.overlay.texture = this.textures.customHitCircle ?? this.textures.hitCircleOverlay;
      c.overlay.width = c.overlay.height = radius * 2;
      c.num.text = String(obj.comboNumber);
      c.num.style.fontSize = Math.round(radius * 0.98);
      const tLeft = clamp((obj.timeMs - now) / preempt, 0, 1);
      c.approach.texture = this.textures.approachRing;
      c.approach.visible = now <= obj.timeMs;
      c.approach.tint = approachCol;
      c.approach.alpha = alpha * 0.92;
      c.approach.width = c.approach.height = radius * (2 + tLeft * 2.4);
    }

    const maxTrail = this.opts.reduceMotion ? 1 : TRAIL_CAP;
    this.trailHead = (this.trailHead + 1) % TRAIL_CAP;
    this.trailX[this.trailHead] = clamp(frame.cursor.x, -40, 552);
    this.trailY[this.trailHead] = clamp(frame.cursor.y, -40, 424);
    this.trailCount = Math.min(maxTrail, this.trailCount + 1);
    drawStdCursorTrail(this.trailGfx, this.trailX, this.trailY, this.trailHead, this.trailCount, TRAIL_CAP, hexToNumber(this.opts.skin.colors.cursorTrail, KF_CYAN));

    this.cursorSprite.texture = this.textures.customCursor ?? this.textures.cursor;
    this.cursorSprite.position.set(frame.cursor.x, frame.cursor.y);
    this.cursorSprite.width = this.cursorSprite.height = 38;

    const judgeColor = this.hud.update(frame.snapshot, frame.dtSeconds);
    if (judgeColor !== null) this.particles.spawnBurst(frame.cursor.x, frame.cursor.y, judgeColor, 8, 0.72);

    this.errorBar.update(frame.snapshot.recentErrors, now, frame.snapshot.meanErrorMs);
    this.particles.update(frame.dtSeconds);
  }

  screenToPlayfield(screenX: number, screenY: number): Vec2 {
    return { x: (screenX - this.pfX) / this.pfScale, y: (screenY - this.pfY) / this.pfScale };
  }

  destroy(): void {
    this.backdrop.destroy();
    this.particles.destroy();
    this.errorBar.destroy();
    this.hud.destroy();
    this.textures.destroy();
    this.root.destroy({ children: true });
  }
}

export function createStdRenderer(options: StdRenderOptions): StdRenderer {
  return new StdRenderer(options);
}
