import { BitmapText, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { SongVisualSpec, TimingPoint } from '../types/beatmap';
import type { JudgmentType } from '../types/replay';
import type { StageLayoutStyle, VisualMode } from '../types/skin';
import { BeatBarlines } from './beatBarlines';
import { ensureKeyfallBitmapFonts, KF_FONT_HUD_MONO } from './bitmapFonts';
import { clamp, FONT_MONO, hexToNumber, KF_CYAN } from './colorUtils';
import { HitErrorBar } from './hitErrorBar';
import { KeyOverlay } from './keyOverlay';
import { LiveIncrementalFx } from './liveIncrementalFx';
import { ManiaFeedback } from './maniaFeedback';
import { ManiaHud } from './maniaHud';
import {
  drawManiaLaneCover, emitManiaHitParticles, layoutManiaNotes,
  type ManiaRenderFrame, type ManiaRenderOptions,
} from './maniaStageDraw';
import { ParticleSystem } from './particleSystem';
import { RivalHighway } from './rivalHighway';
import { createSkinTexturePack, type SkinTexturePack } from './skinTextures';
import { StageBackdrop } from './stageBackdrop';
import { computeLaneCenterX, computeStageWidth, drawStaticHighwayLayout, getReceptorYRatio } from './stageLayouts';

export type { ManiaRenderFrame, ManiaRenderOptions } from './maniaStageDraw';
const INST_LABELS = ['KICK', 'SNARE', 'LEAD', 'HAT'] as const;

export class ManiaRenderer {
  public readonly root = new Container();
  private readonly backdrop: StageBackdrop; private readonly stageGfx = new Graphics();
  private readonly beamLayer = new Container(); private readonly receptorLayer = new Container();
  private readonly noteLayer = new Container(); private readonly noteMask = new Graphics();
  private readonly coverGfx = new Graphics(); private readonly feedback = new ManiaFeedback();
  private readonly liveFx = new LiveIncrementalFx(); private readonly rivalHighway: RivalHighway | null;
  private readonly keyOverlay: KeyOverlay; private readonly hud: ManiaHud;
  private readonly particles = new ParticleSystem(); private readonly errorBar = new HitErrorBar();
  private readonly barlines = new BeatBarlines();
  private readonly beamSprites: Sprite[] = []; private readonly beamAlpha = new Float32Array(4);
  private readonly receptors: Sprite[] = []; private readonly keyHintTexts: Text[] = []; private readonly instrumentTexts: BitmapText[] = [];
  private readonly noteSpritePool: Sprite[] = []; private readonly lnBodyPool: Sprite[] = []; private readonly lnCapPool: Sprite[] = [];
  private readonly heldLanes: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  private readonly laneColors: [number, number, number, number] = [KF_CYAN, KF_CYAN, KF_CYAN, KF_CYAN];
  private textures: SkinTexturePack;
  private opts: Required<Omit<ManiaRenderOptions, 'coverUrl' | 'timingPoints' | 'bpm' | 'visuals'>> & {
    coverUrl?: string; timingPoints?: readonly TimingPoint[]; bpm?: number; visuals?: SongVisualSpec;
  };
  private width = 1280; private height = 720; private laneW = 100;
  private stageX = 0; private stageW = 400; private receptorY = 0; private recH = 76;
  private clipMinY = 0; private clipMaxY = 600;
  private prevPressed: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  private lastFeverBucket = -1; private stageDirty = true; private coverDirty = true;
  private lastBackdropMs = -1000; private backdropDtAcc = 0;

  constructor(options: ManiaRenderOptions) {
    this.opts = {
      skin: options.skin, keyLabels: options.keyLabels ?? ['D', 'F', 'J', 'K'],
      upscroll: options.upscroll ?? false, scrollSpeed: options.scrollSpeed ?? 24,
      laneCoverPct: options.laneCoverPct ?? 0, bgDim: options.bgDim ?? 0.72,
      reduceMotion: options.reduceMotion ?? false, coverUrl: options.coverUrl,
      timingPoints: options.timingPoints, bpm: options.bpm,
      duelMode: options.duelMode ?? false, rivalName: options.rivalName ?? 'KIRA',
    };
    this.textures = createSkinTexturePack(this.opts.skin);
    this.particles.setReduceMotion(this.opts.reduceMotion); this.feedback.setReduceMotion(this.opts.reduceMotion);
    this.liveFx.setReduceMotion(this.opts.reduceMotion);
    this.rivalHighway = this.opts.duelMode ? new RivalHighway(this.opts.rivalName) : null;
    this.rivalHighway?.setReduceMotion(this.opts.reduceMotion);
    this.backdrop = new StageBackdrop(this.opts.skin.colors.stageBg, this.opts.bgDim, this.opts.coverUrl, this.opts.reduceMotion);
    this.backdrop.setAccent(this.opts.skin.colors.accent); this.backdrop.setVisuals(options.visuals); this.backdrop.setShowEqualizer(true);
    this.keyOverlay = new KeyOverlay(this.opts.keyLabels);
    this.hud = new ManiaHud(this.opts.skin.colors.comboText); this.hud.setReduceMotion(this.opts.reduceMotion);
    this.barlines.syncTiming(this.opts.timingPoints, this.opts.bpm);
    this.noteLayer.mask = this.noteMask;
    this.root.addChild(
      this.backdrop.container, ...(this.rivalHighway ? [this.rivalHighway.container] : []),
      this.stageGfx, this.barlines.container, this.beamLayer, this.receptorLayer, this.noteLayer, this.noteMask, this.coverGfx,
      this.feedback.container, this.particles.container, this.liveFx.container, this.hud.container, this.errorBar.container, this.keyOverlay.container,
    );
    ensureKeyfallBitmapFonts();
    const hintStyle = new TextStyle({ fontFamily: FONT_MONO, fontSize: 14, fontWeight: '600', fill: '#F4F2ED' });
    for (let i = 0; i < 4; i++) {
      const beam = new Sprite(this.textures.keyBeam); beam.anchor.set(0.5, 1); beam.alpha = 0;
      this.beamSprites.push(beam); this.beamLayer.addChild(beam);
      const rec = new Sprite(this.textures.receptor); rec.anchor.set(0.5);
      const hint = new Text({ text: this.opts.keyLabels[i], style: hintStyle }); hint.anchor.set(0.5);
      const inst = new BitmapText({ text: INST_LABELS[i], style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 9, letterSpacing: 1.1 } });
      inst.anchor.set(0.5); inst.tint = 0xb9b6b0;
      this.receptors.push(rec); this.keyHintTexts.push(hint); this.instrumentTexts.push(inst);
      this.receptorLayer.addChild(rec, hint, inst);
    }
    this.resize(this.width, this.height);
  }

  private get layoutStyle(): StageLayoutStyle { return this.opts.skin.layoutStyle ?? 'monolith-center'; }
  public setVideoActive(active: boolean): void { this.backdrop.setVideoActive(active); }
  public setVisualMode(mode: VisualMode): void { this.backdrop.setVisualMode(mode); }
  public fireDuelBolt(fromPlayer: boolean, isGold = false): void { this.rivalHighway?.fireClashBolt(fromPlayer, isGold); }

  public triggerHit(lane: number, judgment: JudgmentType, isHoldTail = false, isGold = false): void {
    const idx = clamp(Math.round(lane), 0, 3) as 0 | 1 | 2 | 3;
    const laneCol = hexToNumber(this.opts.skin.colors.lanes[idx], KF_CYAN);
    this.feedback.triggerHit(idx, judgment, laneCol, isHoldTail);
    if (judgment === 'MAX' && !this.opts.reduceMotion) this.beamAlpha[idx] = Math.min(0.92, Math.max(this.beamAlpha[idx], 0.85));
    if (!this.opts.reduceMotion) emitManiaHitParticles(this.particles, computeLaneCenterX(idx, this.stageX, this.laneW, this.layoutStyle), this.receptorY, this.laneW, laneCol, judgment, isHoldTail, isGold, this.opts.skin.shape === 'diamond' ? 'diamond' : 'orb');
  }
  public triggerPulsePop(lane: number, text: string, isGold = false): void {
    const idx = clamp(Math.round(lane), 0, 3);
    const popY = this.receptorY + (this.opts.upscroll ? this.recH * 1.45 : -this.recH * 1.45);
    this.liveFx.triggerPulsePop(computeLaneCenterX(idx, this.stageX, this.laneW, this.layoutStyle), popY, text, isGold, this.width - 76, 34, idx, this.opts.upscroll ? 1 : -1);
  }
  public triggerChainArc(): void {
    this.liveFx.triggerChainArc(computeLaneCenterX(0, this.stageX, this.laneW, this.layoutStyle), computeLaneCenterX(3, this.stageX, this.laneW, this.layoutStyle), this.receptorY, KF_CYAN);
  }
  public triggerShieldBreak(lane: number): void {
    this.liveFx.triggerShieldBreak(computeLaneCenterX(clamp(Math.round(lane), 0, 3), this.stageX, this.laneW, this.layoutStyle), this.receptorY);
  }
  private fitReceptor(sp: Sprite, pressed: boolean, pop = 0): void {
    const fit = Math.min((this.laneW * 0.86) / Math.max(1, sp.texture.width), (this.laneW * 0.78) / Math.max(1, sp.texture.height)) * (pressed && !this.opts.reduceMotion ? 0.96 : 1.0) * (this.opts.reduceMotion ? 1.0 : 1 + pop * 0.14);
    const cap = Math.round(this.laneW * 0.98);
    sp.width = Math.min(cap, Math.round(sp.texture.width * fit)); sp.height = Math.min(cap, Math.round(sp.texture.height * fit));
  }
  private ensurePool(pool: Sprite[], count: number, tex: Sprite['texture']): Sprite[] {
    while (pool.length < count) { const s = new Sprite(tex); s.anchor.set(0.5); s.visible = false; this.noteLayer.addChild(s); pool.push(s); }
    return pool;
  }

  setOptions(partial: Partial<ManiaRenderOptions>): void {
    const skinChanged = partial.skin && partial.skin.id !== this.opts.skin.id;
    Object.assign(this.opts, partial);
    if (partial.coverUrl !== undefined) void this.backdrop.setCoverUrl(partial.coverUrl);
    if (partial.visuals !== undefined) this.backdrop.setVisuals(partial.visuals);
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
    this.stageDirty = true; this.coverDirty = true; this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width); this.height = Math.max(320, height);
    const rawLane = clamp(this.opts.skin.laneWidthPx * (this.height / 1080), 64, Math.min(120, (this.width * 0.56) / 4));
    this.laneW = Math.max(64, Math.round(rawLane / 2) * 2);
    this.stageW = computeStageWidth(this.laneW, this.layoutStyle);
    this.stageX = this.rivalHighway
      ? Math.max(48, Math.round(this.width * 0.34 - this.stageW * 0.5))
      : Math.round((this.width - this.stageW) / 2);
    this.receptorY = Math.round(this.height * getReceptorYRatio(this.opts.upscroll, this.layoutStyle, this.opts.skin.receptorYRatio));
    this.recH = Math.round(this.laneW * 0.78);

    const overlayX = this.rivalHighway
      ? Math.max(36, this.stageX - 48)
      : Math.min(this.width - 62, this.stageX + this.stageW + 64);
    const maxEqPx = this.rivalHighway ? 16 : Math.max(12, Math.min(44, overlayX - (this.stageX + this.stageW) - 24));
    this.rivalHighway?.layout(this.width, this.height, this.stageX, this.stageW, this.laneW, this.receptorY);
    this.backdrop.resize(this.width, this.height, this.opts.skin.colors.stageBg, this.opts.bgDim);
    this.backdrop.setPlayfieldRect(this.stageX, 0, this.stageW, this.height, 14, 14, maxEqPx);

    const beamH = Math.round(this.height * 0.4);
    for (let i = 0; i < 4; i++) {
      const cx = computeLaneCenterX(i, this.stageX, this.laneW, this.layoutStyle);
      this.receptors[i].position.set(cx, this.receptorY);
      this.fitReceptor(this.receptors[i], this.prevPressed[i]);
      this.keyHintTexts[i].position.set(cx, this.receptorY);
      this.instrumentTexts[i].position.set(cx, this.receptorY + 17);
      const beam = this.beamSprites[i];
      beam.position.set(cx, this.receptorY); beam.width = this.laneW - 2; beam.height = beamH;
      beam.scale.y = this.opts.upscroll ? -Math.abs(beam.scale.y) : Math.abs(beam.scale.y);
    }

    this.hud.layout(this.width, this.height, this.opts.upscroll, this.stageX + this.stageW / 2);
    this.errorBar.setWidth(Math.min(312, Math.max(216, this.stageW * 0.84)));
    const errorY = this.opts.upscroll ? this.height - 40 : Math.min(this.height - 34, Math.round(this.receptorY + this.recH / 2 + 64));
    this.errorBar.container.position.set(Math.round(this.stageX + this.stageW / 2), errorY);
    this.keyOverlay.layout(overlayX, Math.round(this.height * 0.5));

    const padPast = Math.round(this.recH * 0.55);
    this.clipMinY = this.opts.upscroll ? Math.max(0, this.receptorY - padPast) : 0;
    this.clipMaxY = this.opts.upscroll ? Math.max(this.clipMinY + 20, errorY - 28) : Math.min(errorY - 28, this.receptorY + padPast);
    this.noteMask.clear().rect(this.stageX, this.clipMinY, this.stageW, Math.max(1, this.clipMaxY - this.clipMinY)).fill({ color: 0xffffff });
    this.stageDirty = true;
    this.coverDirty = true;
  }

  update(frame: ManiaRenderFrame): void {
    const { notes, snapshot, scrollPosFn, dtSeconds } = frame;
    const borderColor = hexToNumber(this.opts.skin.colors.stageBorder, 0x2a2a32);
    const accentColor = hexToNumber(this.opts.skin.colors.accent, KF_CYAN);
    const pulse = this.opts.reduceMotion ? 0 : clamp(frame.bassEnergy ?? 0, 0, 1);
    const fever = clamp(frame.feverIntensity ?? 0, 0, 1);
    const feverBucket = Math.round(fever * 10);

    if (frame.timingPoints !== undefined || frame.bpm !== undefined) {
      this.barlines.syncTiming(frame.timingPoints ?? this.opts.timingPoints, frame.bpm ?? this.opts.bpm);
    }
    this.backdrop.syncTexture(this.textures.stageBackdrop);
    this.backdropDtAcc += dtSeconds; const bNow = performance.now();
    if (bNow - this.lastBackdropMs >= 16.0) {
      this.lastBackdropMs = bNow; this.backdrop.update(pulse, snapshot.songTimeMs, this.backdropDtAcc, this.opts.reduceMotion ? 0 : frame.midEnergy, frame.fftBins, frame.highEnergy); this.backdropDtAcc = 0;
    }

    if (this.stageDirty || feverBucket !== this.lastFeverBucket) {
      this.stageDirty = false;
      this.lastFeverBucket = feverBucket;
      drawStaticHighwayLayout(this.stageGfx, {
        stageX: this.stageX, stageW: this.stageW, laneW: this.laneW, height: this.height,
        receptorY: this.receptorY, recH: this.recH, upscroll: this.opts.upscroll,
        layoutStyle: this.layoutStyle, stageAlpha: this.opts.skin.stageAlpha ?? 0.9,
        borderColor, accentColor, feverBucket,
      });
    }

    const dir: 1 | -1 = this.opts.upscroll ? 1 : -1;
    const pxPerMs = (this.opts.scrollSpeed / 20) * (this.height / 760) * 1.15;
    const nowPos = scrollPosFn(snapshot.songTimeMs);
    this.barlines.draw(snapshot.songTimeMs, scrollPosFn, nowPos, pxPerMs, this.stageX, this.stageW, this.receptorY, this.clipMinY, this.clipMaxY, this.opts.upscroll);

    const hintAlpha = clamp(1 - Math.max(0, snapshot.songTimeMs - 1500) / 1000, 0, 0.85);
    const instAlpha = snapshot.songTimeMs > 3200 ? 0 : clamp(1 - Math.max(0, snapshot.songTimeMs - 2000) / 1200, 0, 0.72);
    const maxBeamAlpha = clamp(0.24 + this.opts.skin.glowIntensity * 0.42, 0.24, 0.68);
    for (let i = 0; i < 4; i++) {
      const pressed = snapshot.lanePressed[i];
      const cx = computeLaneCenterX(i, this.stageX, this.laneW, this.layoutStyle);
      const laneCol = hexToNumber(this.opts.skin.colors.lanes[i], KF_CYAN);
      this.laneColors[i] = laneCol;
      if (pressed) {
        this.beamAlpha[i] = Math.max(maxBeamAlpha, this.beamAlpha[i] - dtSeconds * 4.2);
        if (!this.prevPressed[i]) this.particles.spawnRing(cx, this.receptorY, laneCol, this.laneW * 0.2, 0.18, this.opts.skin.shape === 'diamond' ? 'diamond' : 'orb');
      } else {
        this.beamAlpha[i] = this.opts.reduceMotion ? 0 : Math.max(0, this.beamAlpha[i] - dtSeconds * 6.5);
      }
      this.beamSprites[i].tint = laneCol; this.beamSprites[i].alpha = this.beamAlpha[i]; this.prevPressed[i] = pressed;
      const rec = this.receptors[i], recoilY = this.feedback.getReceptorRecoilY(i);
      rec.y = this.receptorY + recoilY; this.keyHintTexts[i].y = this.receptorY + recoilY; this.instrumentTexts[i].y = this.receptorY + 17 + recoilY;
      rec.texture = this.textures.customReceptor ?? (pressed ? this.textures.receptorActive : this.textures.receptor);
      rec.tint = this.textures.customReceptor && pressed ? laneCol : 0xffffff;
      this.fitReceptor(rec, pressed, this.feedback.getReceptorPop(i));
      this.keyHintTexts[i].alpha = snapshot.songTimeMs > 2600 ? 0 : hintAlpha;
      this.instrumentTexts[i].alpha = instAlpha;
    }
    this.keyOverlay.update(snapshot.lanePressed, snapshot.lanePressCounts, snapshot.kps, this.opts.skin.colors.lanes, borderColor, dtSeconds);

    layoutManiaNotes({
      notes, noteStates: frame.noteStates, startIdx: frame.startIdx, activeNoteIds: frame.activeNoteIds, heldNoteIds: frame.heldNoteIds, goldNoteIds: frame.goldNoteIds,
      notesPool: this.ensurePool(this.noteSpritePool, 140, this.textures.notes[0]),
      bodyPool: this.ensurePool(this.lnBodyPool, 64, this.textures.lnBodies[0]),
      capPool: this.ensurePool(this.lnCapPool, 64, this.textures.lnCaps[0]),
      textures: this.textures, skin: this.opts.skin, layoutStyle: this.layoutStyle, particles: this.particles,
      stageX: this.stageX, laneW: this.laneW, receptorY: this.receptorY, recH: this.recH,
      clipMinY: this.clipMinY, clipMaxY: this.clipMaxY, height: this.height,
      dir, pxPerMs, nowPos, scrollPosFn, hidden: Boolean(frame.hidden), reduceMotion: this.opts.reduceMotion,
      heldLanesOut: this.heldLanes,
    });

    const comboY = Math.round(this.opts.upscroll ? this.height * 0.57 : this.height * 0.31);
    this.feedback.checkComboMilestone(snapshot.combo, accentColor);
    this.feedback.update({
      stageX: this.stageX, laneW: this.laneW, height: this.height, receptorY: this.receptorY, recH: this.recH,
      comboY, heldLanes: this.heldLanes, laneColors: this.laneColors, songTimeMs: snapshot.songTimeMs, dtSeconds,
      shape: this.opts.skin.shape,
    });
    if (this.coverDirty) {
      this.coverDirty = false;
      drawManiaLaneCover(this.coverGfx, this.stageX, this.stageW, this.height, this.opts.laneCoverPct, this.opts.upscroll);
    }
    const sx = this.feedback.getStageOffsetX(), sy = this.feedback.getStageOffsetY();
    this.stageGfx.position.set(sx, sy); this.barlines.container.position.set(sx, sy); this.beamLayer.position.set(sx, sy);
    this.receptorLayer.position.set(sx, sy); this.noteLayer.position.set(sx, sy); this.feedback.container.position.set(sx, sy);
    this.hud.update(snapshot, dtSeconds);
    this.errorBar.update(snapshot.recentErrors, snapshot.songTimeMs, snapshot.meanErrorMs);
    this.particles.update(dtSeconds);
    this.liveFx.update(dtSeconds);
    if (this.rivalHighway && frame.duelState) {
      this.rivalHighway.update(notes, snapshot.songTimeMs, nowPos, scrollPosFn, pxPerMs, this.opts.upscroll, pulse, dtSeconds, frame.duelState);
    }
  }

  destroy(): void {
    this.rivalHighway?.destroy(); this.barlines.destroy(); this.backdrop.destroy(); this.feedback.destroy(); this.liveFx.destroy();
    this.particles.destroy(); this.errorBar.destroy(); this.keyOverlay.destroy(); this.hud.destroy(); this.textures.destroy(); this.root.destroy({ children: true });
  }
}
export function createManiaRenderer(options: ManiaRenderOptions): ManiaRenderer { return new ManiaRenderer(options); }
