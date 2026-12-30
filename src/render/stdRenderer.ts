import { Container, Graphics, Sprite } from 'pixi.js';
import type { StdObject, TimingPoint, Vec2 } from '../types/beatmap';
import type { JudgmentType } from '../types/replay';
import type { VisualMode } from '../types/skin';
import { clamp, hexToNumber, KF_CYAN, KF_HIGHWAY, KF_INK, KF_VERMILION } from './colorUtils';
import { HitErrorBar } from './hitErrorBar';
import { KF_GOLD, LiveIncrementalFx } from './liveIncrementalFx';
import { ParticleSystem } from './particleSystem';
import { createSkinTexturePack, type SkinTexturePack } from './skinTextures';
import { StageBackdrop } from './stageBackdrop';
import {
  applyStdCircleVisual, arToPreempt, createStdCircleSlot, csToRadius, drawStdCursorTrail,
  drawStdFollowPoints, drawStdPlayfieldFrame, drawStdSliderBody, drawStdSpinnerDisc,
  type StdCircleSlot, type StdRenderFrame as BaseStdRenderFrame, type StdRenderOptions,
} from './stdDrawHelpers';
import { StdFeedback, stdJudgmentBurstColor } from './stdFeedback';
import { StdHud } from './stdHud';
import { StdKeyOverlay } from './stdKeyOverlay';

export interface StdRenderFrame extends BaseStdRenderFrame {
  goldNoteIds?: ReadonlySet<number>;
  feverIntensity?: number;
  midEnergy?: number;
  highEnergy?: number;
  fftBins?: Uint8Array;
}
export type { StdRenderOptions } from './stdDrawHelpers';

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
  private readonly feedback = new StdFeedback();
  private readonly liveFx = new LiveIncrementalFx();
  private readonly trailGfx = new Graphics();
  private readonly cursorSprite: Sprite;
  private readonly hud = new StdHud();
  private readonly keyOverlay: StdKeyOverlay;
  private readonly particles = new ParticleSystem();
  private readonly errorBar = new HitErrorBar();
  private readonly circlePool: StdCircleSlot[] = [];
  private readonly reversePool: Sprite[] = [];
  private readonly visibleScratch: StdObject[] = [];
  private readonly vecScratch: Vec2 = { x: 0, y: 0 };
  private readonly trailX = new Float32Array(TRAIL_CAP);
  private readonly trailY = new Float32Array(TRAIL_CAP);
  private trailHead = 0; private trailCount = 0;
  private textures: SkinTexturePack;
  private opts: Required<Omit<StdRenderOptions, 'coverUrl' | 'timingPoints' | 'bpm'>> & {
    coverUrl?: string; timingPoints?: readonly TimingPoint[]; bpm?: number;
  };
  private pfScale = 1; private pfX = 0; private pfY = 0;
  private width = 1280; private height = 720;
  private spinnerAngle = 0; private cursorScale = 1; private prevCursorPressed = false;
  private followScale = 1.54; private externalHitSignaled = false; private lastFeverBucket = -1;

  constructor(options: StdRenderOptions) {
    this.opts = {
      skin: options.skin, stdKeyLabels: options.stdKeyLabels ?? ['W', 'E'],
      bgDim: options.bgDim ?? 0.72, reduceMotion: options.reduceMotion ?? false,
      ar: options.ar ?? 8.5, cs: options.cs ?? 4,
      coverUrl: options.coverUrl, timingPoints: options.timingPoints, bpm: options.bpm,
    };
    this.textures = createSkinTexturePack(this.opts.skin);
    this.particles.setReduceMotion(this.opts.reduceMotion);
    this.feedback.setReduceMotion(this.opts.reduceMotion);
    this.liveFx.setReduceMotion(this.opts.reduceMotion);
    this.hud.setReduceMotion(this.opts.reduceMotion);
    this.backdrop = new StageBackdrop(this.opts.skin.colors.stageBg, this.opts.bgDim, this.opts.coverUrl, this.opts.reduceMotion);
    this.backdrop.setAccent(this.opts.skin.colors.accent);
    this.backdrop.setShowEqualizer(false);
    this.keyOverlay = new StdKeyOverlay(this.opts.stdKeyLabels);
    this.cursorSprite = new Sprite(this.textures.customCursor ?? this.textures.cursor);
    this.cursorSprite.anchor.set(0.5);

    this.playfield.addChild(
      this.frameGfx, this.followGfx, this.sliderGfx, this.reverseLayer,
      this.objectLayer, this.spinnerGfx, this.hud.spinnerOverlay,
      this.feedback.container, this.particles.container, this.trailGfx, this.cursorSprite,
    );
    this.root.addChild(
      this.backdrop.container, this.playfield, this.liveFx.container,
      this.hud.container, this.errorBar.container, this.keyOverlay.container,
    );
    this.resize(this.width, this.height);
  }

  public setVideoActive(active: boolean): void { this.backdrop.setVideoActive(active); }
  public setVisualMode(mode: VisualMode): void { this.backdrop.setVisualMode(mode); }

  public triggerHit(x: number, y: number, judgment: JudgmentType, isSliderTick = false): void {
    this.externalHitSignaled = true;
    this.feedback.spawnJudge(x, y, judgment, isSliderTick);
    if (this.opts.reduceMotion) return;
    if (isSliderTick) {
      this.feedback.spawnTickRing(x, y, KF_CYAN);
      this.particles.spawnBurst(x, y, KF_CYAN, 4, 0.52, false);
      return;
    }
    if (judgment === 'MISS') return;
    const isBest = judgment === 'MAX' || judgment === '300';
    const count = isBest ? 10 : judgment === '100' || judgment === '200' ? 6 : 4;
    this.particles.spawnBurst(x, y, stdJudgmentBurstColor(judgment), count, isBest ? 0.85 : 0.62, isBest);
  }

  public triggerCircleExpand(x: number, y: number, colorHex: string, radius: number): void {
    this.feedback.spawnCircleExpand(x, y, colorHex, radius);
  }

  public triggerPulsePop(x: number, y: number, text: string, isGold = false): void {
    this.liveFx.triggerPulsePop(this.pfX + x * this.pfScale, this.pfY + y * this.pfScale, text, isGold, this.width - 76, 34);
  }

  public triggerShieldBreak(x: number, y: number): void {
    this.liveFx.triggerShieldBreak(this.pfX + x * this.pfScale, this.pfY + y * this.pfScale);
  }

  private getCircle(idx: number): StdCircleSlot {
    while (this.circlePool.length <= idx) this.circlePool.push(createStdCircleSlot(this.textures, this.objectLayer));
    return this.circlePool[idx];
  }

  private placeReverseArrow(idx: number, x: number, y: number, rot: number, size: number, alpha: number): void {
    while (this.reversePool.length <= idx) {
      const sp = new Sprite(this.textures.reverseArrow);
      sp.anchor.set(0.5); sp.visible = false;
      this.reverseLayer.addChild(sp); this.reversePool.push(sp);
    }
    const rev = this.reversePool[idx];
    rev.texture = this.textures.reverseArrow;
    rev.position.set(x, y); rev.rotation = rot; rev.width = rev.height = size; rev.alpha = alpha; rev.visible = true;
  }

  setOptions(partial: Partial<StdRenderOptions>): void {
    Object.assign(this.opts, partial);
    if (partial.coverUrl !== undefined) void this.backdrop.setCoverUrl(partial.coverUrl);
    if (partial.stdKeyLabels) this.keyOverlay.setLabels(partial.stdKeyLabels);
    if (partial.skin) {
      this.textures.destroy();
      this.textures = createSkinTexturePack(partial.skin);
      this.backdrop.setAccent(partial.skin.colors.accent);
      for (let i = 0; i < this.reversePool.length; i++) this.reversePool[i].texture = this.textures.reverseArrow;
    }
    if (partial.reduceMotion !== undefined) {
      this.particles.setReduceMotion(partial.reduceMotion); this.feedback.setReduceMotion(partial.reduceMotion);
      this.liveFx.setReduceMotion(partial.reduceMotion); this.hud.setReduceMotion(partial.reduceMotion);
      this.backdrop.setReduceMotion(partial.reduceMotion);
    }
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width); this.height = Math.max(320, height);
    this.pfScale = Math.min((this.width * 0.8) / 512, (this.height * 0.68) / 384);
    const pfW = 512 * this.pfScale, pfH = 384 * this.pfScale;
    this.pfX = Math.round((this.width - pfW) / 2);
    this.pfY = Math.round((this.height - pfH) / 2) - 16;
    this.playfield.position.set(this.pfX, this.pfY);
    this.playfield.scale.set(this.pfScale);

    this.backdrop.resize(this.width, this.height, this.opts.skin.colors.stageBg, this.opts.bgDim);
    this.backdrop.setPlayfieldRect(this.pfX - 12 * this.pfScale, this.pfY - 12 * this.pfScale, pfW + 24 * this.pfScale, pfH + 24 * this.pfScale, 16, 16);
    drawStdPlayfieldFrame(this.frameGfx);
    this.lastFeverBucket = 0;

    const pfBottom = this.pfY + pfH + 12 * this.pfScale;
    const errorY = Math.min(this.height - 34, Math.max(pfBottom + 64, this.height - 42));
    this.hud.layout(Math.round(this.width / 2), Math.round(pfBottom + 18));
    this.errorBar.setWidth(Math.min(320, Math.max(216, this.width * 0.34)));
    this.errorBar.container.position.set(Math.round(this.width / 2), Math.round(errorY));
    this.keyOverlay.layout(Math.min(this.width - 60, Math.round(this.pfX + pfW + 32)), Math.round(this.pfY + pfH * 0.5));
  }

  update(frame: StdRenderFrame): void {
    const now = frame.snapshot.songTimeMs, dt = clamp(frame.dtSeconds, 0, 0.05);
    const preempt = arToPreempt(this.opts.ar), fadeIn = Math.min(400, preempt * 0.6), radius = csToRadius(this.opts.cs);
    const palette = this.opts.skin.colors.comboPalette;
    const borderCol = hexToNumber(this.opts.skin.colors.sliderBorder, KF_INK);
    const trackCol = hexToNumber(this.opts.skin.colors.sliderTrack, KF_HIGHWAY);
    const approachCol = hexToNumber(this.opts.skin.colors.approachRing, KF_CYAN);
    const pulse = this.opts.reduceMotion ? 0 : clamp(frame.bassEnergy ?? 0, 0, 1);
    const fever = clamp(frame.feverIntensity ?? 0, 0, 1);
    const feverBucket = Math.round(fever * 10);

    if (feverBucket !== this.lastFeverBucket) {
      drawStdPlayfieldFrame(this.frameGfx);
      if (feverBucket > 0) {
        this.frameGfx.roundRect(-12, -12, 536, 408, 4).stroke({
          width: 2.2, color: fever > 0.65 ? KF_GOLD : KF_VERMILION, alpha: clamp(0.24 + fever * 0.6, 0.24, 0.84),
        });
      }
      this.lastFeverBucket = feverBucket;
    }

    this.backdrop.syncTexture(this.textures.stageBackdrop);
    this.backdrop.update(pulse, now, dt, this.opts.reduceMotion ? 0 : frame.midEnergy, frame.fftBins, frame.highEnergy);

    const isTracking = Boolean(frame.activeSliderTracking), targetFollow = isTracking ? 1.72 : 1.54;
    this.followScale = this.opts.reduceMotion ? targetFollow : this.followScale + (targetFollow - this.followScale) * (1 - Math.exp(-dt * 18));

    this.sliderGfx.clear(); this.spinnerGfx.clear(); this.hud.hideSpinner();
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

    let cIdx = 0, rIdx = 0;
    const beatScale = this.opts.reduceMotion ? 1 : 0.94 + Math.sin(now * 0.014) * 0.08;
    for (let i = visible.length - 1; i >= 0; i--) {
      const obj = visible[i];
      const alpha = clamp((now - (obj.timeMs - preempt)) / fadeIn, 0, 1);
      const isGold = frame.goldNoteIds?.has(obj.id) ?? false;
      const col = isGold ? KF_GOLD : hexToNumber(palette[obj.comboIndex % palette.length] ?? '#38BDF8', KF_CYAN);
      const ringCol = isGold ? KF_GOLD : approachCol;

      if (obj.kind === 'spinner') {
        const rpm = frame.spinnerRpm ?? 0, prog = frame.spinnerProgress ?? 0;
        if (!this.opts.reduceMotion) this.spinnerAngle += ((rpm / 60) * Math.PI * 2 + 0.65) * dt;
        drawStdSpinnerDisc(this.spinnerGfx, prog, rpm, col, this.spinnerAngle);
        this.hud.showSpinner(rpm, prog >= 1);
        continue;
      }
      if (obj.kind === 'slider' && obj.sampledPath.length > 1) {
        drawStdSliderBody(this.sliderGfx, obj, radius, borderCol, trackCol, col, alpha, now, this.vecScratch, this.followScale, isTracking);
        if (obj.slides > 1) {
          const p = obj.sampledPath, tail = p[p.length - 1], prev = p[p.length - 2];
          this.placeReverseArrow(rIdx++, tail.x, tail.y, Math.atan2(prev.y - tail.y, prev.x - tail.x), radius * 1.12 * beatScale, alpha);
          if (obj.slides > 2 && now >= obj.timeMs) this.placeReverseArrow(rIdx++, p[0].x, p[0].y, Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x), radius * 1.12 * beatScale, alpha);
        }
      }
      applyStdCircleVisual(this.getCircle(cIdx++), obj, this.textures, radius, col, ringCol, alpha, clamp((obj.timeMs - now) / preempt, 0, 1), Boolean(frame.hidden), now);
    }

    this.trailHead = (this.trailHead + 1) % TRAIL_CAP;
    this.trailX[this.trailHead] = clamp(frame.cursor.x, -40, 552);
    this.trailY[this.trailHead] = clamp(frame.cursor.y, -40, 424);
    this.trailCount = Math.min(this.opts.reduceMotion ? 1 : TRAIL_CAP, this.trailCount + 1);
    drawStdCursorTrail(this.trailGfx, this.trailX, this.trailY, this.trailHead, this.trailCount, TRAIL_CAP, hexToNumber(this.opts.skin.colors.cursorTrail, KF_CYAN));

    const pressed = Boolean(frame.cursorPressed || frame.snapshot.lanePressed[0] || frame.snapshot.lanePressed[1]);
    if (this.opts.reduceMotion) { this.cursorScale = 1; } else {
      if (pressed && !this.prevCursorPressed) this.cursorScale = 1.22;
      this.cursorScale += ((pressed ? 1.18 : 1.0) - this.cursorScale) * (1 - Math.exp(-dt * 20));
    }
    this.prevCursorPressed = pressed;
    this.cursorSprite.texture = this.textures.customCursor ?? this.textures.cursor;
    this.cursorSprite.position.set(frame.cursor.x, frame.cursor.y);
    this.cursorSprite.width = this.cursorSprite.height = Math.round(38 * this.cursorScale);

    const judgeColor = this.hud.update(frame.snapshot, dt);
    if (judgeColor !== null && !this.externalHitSignaled) this.particles.spawnBurst(frame.cursor.x, frame.cursor.y, judgeColor, 8, 0.72);
    this.feedback.checkComboMilestone(frame.snapshot.combo, this.opts.skin.colors.accent);
    this.feedback.update(dt);
    this.keyOverlay.update(
      [frame.snapshot.lanePressed[0], frame.snapshot.lanePressed[1]],
      [frame.snapshot.lanePressCounts[0], frame.snapshot.lanePressCounts[1]],
      frame.snapshot.kps, [palette[0] ?? '#38BDF8', palette[1] ?? '#FF3D2E'],
      hexToNumber(this.opts.skin.colors.stageBorder, 0x2a2a32), dt,
    );
    this.errorBar.update(frame.snapshot.recentErrors, now, frame.snapshot.meanErrorMs);
    this.particles.update(dt);
    this.liveFx.update(dt);
  }

  screenToPlayfield(screenX: number, screenY: number): Vec2 {
    return { x: (screenX - this.pfX) / this.pfScale, y: (screenY - this.pfY) / this.pfScale };
  }

  destroy(): void {
    this.backdrop.destroy(); this.feedback.destroy(); this.liveFx.destroy();
    this.keyOverlay.destroy(); this.particles.destroy(); this.errorBar.destroy();
    this.hud.destroy(); this.textures.destroy(); this.root.destroy({ children: true });
  }
}

export function createStdRenderer(options: StdRenderOptions): StdRenderer { return new StdRenderer(options); }
