import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { SongVisualSpec, TimingPoint } from '../types/beatmap';
import type { JudgmentType } from '../types/replay';
import { BeatBarlines } from './beatBarlines';
import { clamp, FONT_MONO, hexToNumber, KF_CYAN } from './colorUtils';
import { HitErrorBar } from './hitErrorBar';
import { KeyOverlay } from './keyOverlay';
import { LiveIncrementalFx } from './liveIncrementalFx';
import { ManiaFeedback } from './maniaFeedback';
import { ManiaHud } from './maniaHud';
import {
  drawManiaHighwayFrame, drawManiaLaneCover, emitManiaHitParticles, layoutManiaNotes,
  type ManiaRenderFrame, type ManiaRenderOptions,
} from './maniaStageDraw';
import { ParticleSystem } from './particleSystem';
import { RivalHighway } from './rivalHighway';
import { createSkinTexturePack, type SkinTexturePack } from './skinTextures';
import { StageBackdrop } from './stageBackdrop';

export type { ManiaRenderFrame, ManiaRenderOptions } from './maniaStageDraw';

export class ManiaRenderer {
  public readonly root = new Container();
  private readonly backdrop: StageBackdrop;
  private readonly stageGfx = new Graphics();
  private readonly barlineGfx = new Graphics();
  private readonly beamLayer = new Container();
  private readonly receptorLayer = new Container();
  private readonly noteLayer = new Container();
  private readonly noteMask = new Graphics();
  private readonly coverGfx = new Graphics();
  private readonly feedback = new ManiaFeedback();
  private readonly liveFx = new LiveIncrementalFx();
  private readonly rivalHighway: RivalHighway | null;
  private readonly keyOverlay: KeyOverlay;
  private readonly hud: ManiaHud;
  private readonly particles = new ParticleSystem();
  private readonly errorBar = new HitErrorBar();
  private readonly barlines = new BeatBarlines();
  private readonly beamSprites: Sprite[] = [];
  private readonly beamAlpha = new Float32Array(4);
  private readonly receptors: Sprite[] = [];
  private readonly keyHintTexts: Text[] = [];
  private readonly noteSpritePool: Sprite[] = [];
  private readonly lnBodyPool: Sprite[] = [];
  private readonly lnCapPool: Sprite[] = [];
  private readonly heldLanes: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  private readonly laneColors: [number, number, number, number] = [KF_CYAN, KF_CYAN, KF_CYAN, KF_CYAN];
  private textures: SkinTexturePack;
  private opts: Required<Omit<ManiaRenderOptions, 'coverUrl' | 'timingPoints' | 'bpm' | 'visuals'>> & {
    coverUrl?: string; timingPoints?: readonly TimingPoint[]; bpm?: number; visuals?: SongVisualSpec;
  };
  private width = 1280; private height = 720; private laneW = 100;
  private stageX = 0; private receptorY = 0; private recH = 28;
  private clipMinY = 0; private clipMaxY = 600;
  private prevPressed: [boolean, boolean, boolean, boolean] = [false, false, false, false];

  constructor(options: ManiaRenderOptions) {
    this.opts = {
      skin: options.skin, keyLabels: options.keyLabels ?? ['D', 'F', 'J', 'K'],
      upscroll: options.upscroll ?? false, scrollSpeed: options.scrollSpeed ?? 24,
      laneCoverPct: options.laneCoverPct ?? 0, bgDim: options.bgDim ?? 0.78,
      reduceMotion: options.reduceMotion ?? false, coverUrl: options.coverUrl,
      timingPoints: options.timingPoints, bpm: options.bpm,
      duelMode: options.duelMode ?? false, rivalName: options.rivalName ?? 'KIRA',
    };
    this.textures = createSkinTexturePack(this.opts.skin);
    this.particles.setReduceMotion(this.opts.reduceMotion);
    this.feedback.setReduceMotion(this.opts.reduceMotion);
    this.liveFx.setReduceMotion(this.opts.reduceMotion);
    this.rivalHighway = this.opts.duelMode ? new RivalHighway(this.opts.rivalName) : null;
    this.rivalHighway?.setReduceMotion(this.opts.reduceMotion);
    this.backdrop = new StageBackdrop(this.opts.skin.colors.stageBg, this.opts.bgDim, this.opts.coverUrl, this.opts.reduceMotion);
    this.backdrop.setAccent(this.opts.skin.colors.accent);
    this.backdrop.setVisuals(options.visuals);
    this.backdrop.setShowEqualizer(true);
    this.keyOverlay = new KeyOverlay(this.opts.keyLabels);
    this.hud = new ManiaHud(this.opts.skin.colors.comboText);
    this.hud.setReduceMotion(this.opts.reduceMotion);
    this.barlines.syncTiming(this.opts.timingPoints, this.opts.bpm);
    this.noteLayer.mask = this.noteMask;

    this.root.addChild(
      this.backdrop.container, ...(this.rivalHighway ? [this.rivalHighway.container] : []),
      this.stageGfx, this.barlineGfx, this.beamLayer,
      this.receptorLayer, this.noteLayer, this.noteMask, this.coverGfx,
      this.feedback.container, this.particles.container, this.liveFx.container,
      this.hud.container, this.errorBar.container, this.keyOverlay.container,
    );

    const hintStyle = new TextStyle({ fontFamily: FONT_MONO, fontSize: 14, fontWeight: '600', fill: '#F4F2ED' });
    for (let i = 0; i < 4; i++) {
      const beam = new Sprite(this.textures.keyBeam);
      beam.anchor.set(0.5, 1); beam.alpha = 0;
      this.beamSprites.push(beam); this.beamLayer.addChild(beam);
      const rec = new Sprite(this.textures.receptor); rec.anchor.set(0.5);
      const hint = new Text({ text: this.opts.keyLabels[i], style: hintStyle }); hint.anchor.set(0.5);
      this.receptors.push(rec); this.keyHintTexts.push(hint); this.receptorLayer.addChild(rec, hint);
    }
    this.resize(this.width, this.height);
  }

  public triggerHit(lane: number, judgment: JudgmentType, isHoldTail = false, isGold = false): void {
    const idx = clamp(Math.round(lane), 0, 3) as 0 | 1 | 2 | 3;
    const cx = this.stageX + idx * this.laneW + this.laneW / 2;
    const laneCol = hexToNumber(this.opts.skin.colors.lanes[idx], KF_CYAN);
    this.feedback.triggerHit(idx, judgment, laneCol, isHoldTail);
    if (!this.opts.reduceMotion) emitManiaHitParticles(this.particles, cx, this.receptorY, this.laneW, laneCol, judgment, isHoldTail, isGold);
  }

  public fireDuelBolt(fromPlayer: boolean, isGold = false): void {
    this.rivalHighway?.fireClashBolt(fromPlayer, isGold);
  }

  public triggerPulsePop(lane: number, text: string, isGold = false): void {
    const idx = clamp(Math.round(lane), 0, 3);
    const cx = this.stageX + idx * this.laneW + this.laneW / 2;
    const popY = this.receptorY + (this.opts.upscroll ? this.recH * 0.85 : -this.recH * 0.85);
    this.liveFx.triggerPulsePop(cx, popY, text, isGold, this.width - 76, 34);
  }

  public triggerChainArc(): void {
    this.liveFx.triggerChainArc(this.stageX + this.laneW * 0.5, this.stageX + this.laneW * 3.5, this.receptorY, KF_CYAN);
  }

  public triggerShieldBreak(lane: number): void {
    const idx = clamp(Math.round(lane), 0, 3);
    this.liveFx.triggerShieldBreak(this.stageX + idx * this.laneW + this.laneW / 2, this.receptorY);
  }

  private fitReceptor(sp: Sprite, pressed: boolean, pop = 0): void {
    const maxW = this.laneW * 0.86;
    const maxH = this.opts.skin.shape === 'bar' ? this.laneW * 0.28 : this.laneW * 0.76;
    const baseFit = Math.min(maxW / Math.max(1, sp.texture.width), maxH / Math.max(1, sp.texture.height));
    const fit = baseFit * (pressed && !this.opts.reduceMotion ? 0.96 : 1.0) * (this.opts.reduceMotion ? 1.0 : 1 + pop * 0.14);
    const cap = Math.round(this.laneW * 0.98);
    sp.width = Math.min(cap, Math.round(sp.texture.width * fit));
    sp.height = Math.min(cap, Math.round(sp.texture.height * fit));
  }

  private ensurePool(pool: Sprite[], count: number, tex: Sprite['texture']): Sprite[] {
    while (pool.length < count) {
      const s = new Sprite(tex); s.anchor.set(0.5); s.visible = false;
      this.noteLayer.addChild(s); pool.push(s);
    }
    return pool;
  }

  setOptions(partial: Partial<ManiaRenderOptions>): void {
    const skinChanged = partial.skin && partial.skin.id !== this.opts.skin.id;
    Object.assign(this.opts, partial);
    if (partial.coverUrl !== undefined) void this.backdrop.setCoverUrl(partial.coverUrl);
    if (partial.timingPoints !== undefined || partial.bpm !== undefined) this.barlines.syncTiming(this.opts.timingPoints, this.opts.bpm);
    if (partial.skin) {
      if (skinChanged || !partial.skin.builtIn) {
        this.textures.destroy();
        this.textures = createSkinTexturePack(partial.skin);
        for (let i = 0; i < 4; i++) this.beamSprites[i].texture = this.textures.keyBeam;
      }
      this.hud.setComboColor(partial.skin.colors.comboText);
      this.backdrop.setAccent(partial.skin.colors.accent);
    }
    if (partial.keyLabels) {
      for (let i = 0; i < 4; i++) this.keyHintTexts[i].text = partial.keyLabels[i];
      this.keyOverlay.setLabels(partial.keyLabels);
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
    const rawLane = clamp(this.opts.skin.laneWidthPx * (this.height / 1080), 64, Math.min(120, (this.width * 0.56) / 4));
    this.laneW = Math.max(64, Math.round(rawLane / 2) * 2);
    const stageW = this.laneW * 4;
    this.stageX = this.rivalHighway
      ? Math.max(48, Math.round(this.width * 0.34 - stageW * 0.5))
      : Math.round((this.width - stageW) / 2);
    this.receptorY = this.opts.upscroll ? Math.round(this.height * 0.16) : Math.round(this.height * 0.78);
    this.recH = this.opts.skin.shape === 'bar' ? Math.round(this.laneW * 0.28) : Math.round(this.laneW * 0.76);

    const overlayX = this.rivalHighway
      ? Math.max(36, this.stageX - 48)
      : Math.min(this.width - 62, this.stageX + stageW + 64);
    const maxEqPx = this.rivalHighway ? 16 : Math.max(12, Math.min(40, overlayX - (this.stageX + stageW) - 24));
    this.rivalHighway?.layout(this.width, this.height, this.stageX, stageW, this.laneW, this.receptorY);
    this.backdrop.resize(this.width, this.height, this.opts.skin.colors.stageBg, this.opts.bgDim);
    this.backdrop.setPlayfieldRect(this.stageX, 0, stageW, this.height, 14, 14, maxEqPx);

    const beamH = Math.round(this.height * 0.4);
    for (let i = 0; i < 4; i++) {
      const cx = this.stageX + i * this.laneW + this.laneW / 2;
      this.receptors[i].position.set(cx, this.receptorY);
      this.fitReceptor(this.receptors[i], this.prevPressed[i]);
      this.keyHintTexts[i].position.set(cx, this.receptorY);
      const beam = this.beamSprites[i];
      beam.position.set(cx, this.receptorY); beam.width = this.laneW - 2; beam.height = beamH;
      beam.scale.y = this.opts.upscroll ? -Math.abs(beam.scale.y) : Math.abs(beam.scale.y);
    }

    this.hud.layout(this.width, this.height, this.opts.upscroll, this.stageX + stageW / 2);
    this.errorBar.setWidth(Math.min(312, Math.max(216, stageW * 0.84)));
    const errorY = this.opts.upscroll ? this.height - 40 : Math.min(this.height - 34, Math.round(this.receptorY + this.recH / 2 + 64));
    this.errorBar.container.position.set(Math.round(this.stageX + stageW / 2), errorY);
    this.keyOverlay.layout(overlayX, Math.round(this.height * 0.5));

    const padPast = Math.round(this.recH * 0.55);
    this.clipMinY = this.opts.upscroll ? Math.max(0, this.receptorY - padPast) : 0;
    this.clipMaxY = this.opts.upscroll ? Math.max(this.clipMinY + 20, errorY - 28) : Math.min(errorY - 28, this.receptorY + padPast);
    this.noteMask.clear().rect(this.stageX, this.clipMinY, stageW, Math.max(1, this.clipMaxY - this.clipMinY)).fill({ color: 0xffffff });
  }

  update(frame: ManiaRenderFrame): void {
    const { notes, snapshot, scrollPosFn, dtSeconds } = frame;
    const stageW = this.laneW * 4;
    const borderColor = hexToNumber(this.opts.skin.colors.stageBorder, 0x2a2a32);
    const pulse = this.opts.reduceMotion ? 0 : clamp(frame.bassEnergy ?? 0, 0, 1);
    const fever = clamp(frame.feverIntensity ?? 0, 0, 1);

    if (frame.timingPoints !== undefined || frame.bpm !== undefined) {
      this.barlines.syncTiming(frame.timingPoints ?? this.opts.timingPoints, frame.bpm ?? this.opts.bpm);
    }
    this.backdrop.syncTexture(this.textures.stageBackdrop);
    this.backdrop.update(pulse, snapshot.songTimeMs, dtSeconds, this.opts.reduceMotion ? 0 : frame.midEnergy);
    drawManiaHighwayFrame(this.stageGfx, this.stageX, stageW, this.laneW, this.height, this.receptorY, pulse, fever);

    const dir: 1 | -1 = this.opts.upscroll ? 1 : -1;
    const pxPerMs = (this.opts.scrollSpeed / 20) * (this.height / 760) * 1.15;
    const nowPos = scrollPosFn(snapshot.songTimeMs);
    this.barlineGfx.clear();
    this.barlines.draw(this.barlineGfx, snapshot.songTimeMs, scrollPosFn, nowPos, pxPerMs, this.stageX, stageW, this.receptorY, this.clipMinY, this.clipMaxY, this.opts.upscroll);

    const hintAlpha = clamp(1 - Math.max(0, snapshot.songTimeMs - 1500) / 1000, 0, 0.85);
    const maxBeamAlpha = clamp(0.24 + this.opts.skin.glowIntensity * 0.42, 0.24, 0.68);
    for (let i = 0; i < 4; i++) {
      const pressed = snapshot.lanePressed[i];
      const cx = this.stageX + i * this.laneW + this.laneW / 2;
      const laneCol = hexToNumber(this.opts.skin.colors.lanes[i], KF_CYAN);
      this.laneColors[i] = laneCol;
      if (pressed) {
        this.beamAlpha[i] = maxBeamAlpha;
        if (!this.prevPressed[i]) this.particles.spawnRing(cx, this.receptorY, laneCol, this.laneW * 0.2);
      } else {
        this.beamAlpha[i] = this.opts.reduceMotion ? 0 : Math.max(0, this.beamAlpha[i] - dtSeconds * 6.5);
      }
      this.beamSprites[i].tint = laneCol; this.beamSprites[i].alpha = this.beamAlpha[i]; this.prevPressed[i] = pressed;
      const rec = this.receptors[i];
      rec.texture = this.textures.customReceptor ?? (pressed ? this.textures.receptorActive : this.textures.receptor);
      rec.tint = this.textures.customReceptor && pressed ? laneCol : 0xffffff;
      this.fitReceptor(rec, pressed, this.feedback.getReceptorPop(i));
      this.keyHintTexts[i].alpha = snapshot.songTimeMs > 2600 ? 0 : hintAlpha;
    }
    this.keyOverlay.update(snapshot.lanePressed, snapshot.lanePressCounts, snapshot.kps, this.opts.skin.colors.lanes, borderColor, dtSeconds);

    layoutManiaNotes({
      notes, activeNoteIds: frame.activeNoteIds, heldNoteIds: frame.heldNoteIds, goldNoteIds: frame.goldNoteIds,
      notesPool: this.ensurePool(this.noteSpritePool, 140, this.textures.notes[0]),
      bodyPool: this.ensurePool(this.lnBodyPool, 64, this.textures.lnBodies[0]),
      capPool: this.ensurePool(this.lnCapPool, 64, this.textures.lnCaps[0]),
      textures: this.textures, skin: this.opts.skin, particles: this.particles,
      stageX: this.stageX, laneW: this.laneW, receptorY: this.receptorY, recH: this.recH,
      clipMinY: this.clipMinY, clipMaxY: this.clipMaxY, height: this.height,
      dir, pxPerMs, nowPos, scrollPosFn, hidden: Boolean(frame.hidden), reduceMotion: this.opts.reduceMotion,
      heldLanesOut: this.heldLanes,
    });

    const comboY = Math.round(this.opts.upscroll ? this.height * 0.57 : this.height * 0.31);
    this.feedback.checkComboMilestone(snapshot.combo, hexToNumber(this.opts.skin.colors.accent, KF_CYAN));
    this.feedback.update({
      stageX: this.stageX, laneW: this.laneW, height: this.height, receptorY: this.receptorY, recH: this.recH,
      comboY, heldLanes: this.heldLanes, laneColors: this.laneColors, songTimeMs: snapshot.songTimeMs, dtSeconds,
    });

    drawManiaLaneCover(this.coverGfx, this.stageX, stageW, this.height, this.opts.laneCoverPct, this.opts.upscroll);
    this.hud.update(snapshot, dtSeconds);
    this.errorBar.update(snapshot.recentErrors, snapshot.songTimeMs, snapshot.meanErrorMs);
    this.particles.update(dtSeconds);
    this.liveFx.update(dtSeconds);
    if (this.rivalHighway && frame.duelState) {
      this.rivalHighway.update(notes, snapshot.songTimeMs, nowPos, scrollPosFn, pxPerMs, this.opts.upscroll, pulse, dtSeconds, frame.duelState);
    }
  }

  destroy(): void {
    this.rivalHighway?.destroy();
    this.backdrop.destroy(); this.feedback.destroy(); this.liveFx.destroy();
    this.particles.destroy(); this.errorBar.destroy(); this.keyOverlay.destroy();
    this.hud.destroy(); this.textures.destroy(); this.root.destroy({ children: true });
  }
}

export function createManiaRenderer(options: ManiaRenderOptions): ManiaRenderer { return new ManiaRenderer(options); }
