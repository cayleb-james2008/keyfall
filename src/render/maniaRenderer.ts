import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { ManiaNote } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import { clamp, hexToNumber } from './colorUtils';
import { HitErrorBar } from './hitErrorBar';
import { KeyOverlay } from './keyOverlay';
import { ManiaHud } from './maniaHud';
import { ParticleSystem } from './particleSystem';
import { createSkinTexturePack, type SkinTexturePack } from './skinTextures';
import { StageBackdrop } from './stageBackdrop';

export interface ManiaRenderOptions {
  skin: SkinConfig;
  keyLabels?: [string, string, string, string];
  upscroll?: boolean;
  scrollSpeed?: number;
  laneCoverPct?: number;
  bgDim?: number;
  reduceMotion?: boolean;
  coverUrl?: string;
}

export interface ManiaRenderFrame {
  notes: readonly ManiaNote[];
  activeNoteIds?: ReadonlySet<number>;
  heldNoteIds?: ReadonlySet<number>;
  snapshot: GameSnapshot;
  scrollPosFn: (timeMs: number) => number;
  dtSeconds: number;
  bassEnergy?: number;
  hidden?: boolean;
}

export class ManiaRenderer {
  public readonly root = new Container();
  private readonly backdrop: StageBackdrop;
  private readonly stageGfx = new Graphics();
  private readonly beamGfx = new Graphics();
  private readonly receptorLayer = new Container();
  private readonly noteLayer = new Container();
  private readonly coverGfx = new Graphics();
  private readonly keyOverlay: KeyOverlay;
  private readonly hud: ManiaHud;
  private readonly particles = new ParticleSystem();
  private readonly errorBar = new HitErrorBar();

  private readonly receptors: Sprite[] = [];
  private readonly keyHintTexts: Text[] = [];
  private readonly noteSpritePool: Sprite[] = [];
  private readonly lnBodyPool: Sprite[] = [];
  private readonly lnCapPool: Sprite[] = [];

  private textures: SkinTexturePack;
  private opts: Required<Omit<ManiaRenderOptions, 'coverUrl'>> & { coverUrl?: string };
  private width = 1280;
  private height = 720;
  private laneW = 100;
  private stageX = 0;
  private receptorY = 0;
  private prevPressed: [boolean, boolean, boolean, boolean] = [false, false, false, false];

  constructor(options: ManiaRenderOptions) {
    this.opts = {
      skin: options.skin,
      keyLabels: options.keyLabels ?? ['D', 'F', 'J', 'K'],
      upscroll: options.upscroll ?? false,
      scrollSpeed: options.scrollSpeed ?? 24,
      laneCoverPct: options.laneCoverPct ?? 0,
      bgDim: options.bgDim ?? 0.76,
      reduceMotion: options.reduceMotion ?? false,
      coverUrl: options.coverUrl,
    };
    this.textures = createSkinTexturePack(this.opts.skin);
    this.particles.setReduceMotion(this.opts.reduceMotion);
    this.backdrop = new StageBackdrop(this.opts.skin.colors.stageBg, this.opts.bgDim, this.opts.coverUrl);
    this.keyOverlay = new KeyOverlay(this.opts.keyLabels);
    this.hud = new ManiaHud(this.opts.skin.colors.comboText);
    this.hud.setReduceMotion(this.opts.reduceMotion);

    this.root.addChild(
      this.backdrop.container, this.stageGfx, this.beamGfx, this.receptorLayer,
      this.noteLayer, this.coverGfx, this.particles.container,
      this.hud.container, this.errorBar.container, this.keyOverlay.container,
    );

    const hintStyle = new TextStyle({ fontFamily: 'JetBrains Mono, monospace', fontSize: 18, fill: '#F8FAFC', fontWeight: '700' });
    for (let i = 0; i < 4; i++) {
      const rec = new Sprite(this.textures.receptor);
      rec.anchor.set(0.5);
      const hint = new Text({ text: this.opts.keyLabels[i], style: hintStyle });
      hint.anchor.set(0.5);
      this.receptors.push(rec);
      this.keyHintTexts.push(hint);
      this.receptorLayer.addChild(rec, hint);
    }
    this.resize(this.width, this.height);
  }

  private fitReceptor(sp: Sprite, pressed: boolean): void {
    const maxW = this.laneW * 0.88;
    const maxH = this.opts.skin.shape === 'bar' ? this.laneW * 0.32 : this.laneW * 0.78;
    const tw = Math.max(1, sp.texture.width);
    const th = Math.max(1, sp.texture.height);
    const fit = Math.min(maxW / tw, maxH / th) * (pressed ? 0.92 : 1.0);
    sp.width = tw * fit;
    sp.height = th * fit;
  }

  private ensurePool(pool: Sprite[], count: number, tex: Sprite['texture']): Sprite[] {
    while (pool.length < count) {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.visible = false;
      this.noteLayer.addChild(s);
      pool.push(s);
    }
    return pool;
  }

  setOptions(partial: Partial<ManiaRenderOptions>): void {
    const skinChanged = partial.skin && partial.skin.id !== this.opts.skin.id;
    Object.assign(this.opts, partial);
    if (partial.coverUrl !== undefined) void this.backdrop.setCoverUrl(partial.coverUrl);
    if (partial.skin) {
      if (skinChanged || !partial.skin.builtIn) {
        this.textures.destroy();
        this.textures = createSkinTexturePack(partial.skin);
      }
      this.hud.setComboColor(partial.skin.colors.comboText);
    }
    if (partial.keyLabels) {
      for (let i = 0; i < 4; i++) this.keyHintTexts[i].text = partial.keyLabels[i];
      this.keyOverlay.setLabels(partial.keyLabels);
    }
    if (partial.reduceMotion !== undefined) {
      this.particles.setReduceMotion(partial.reduceMotion);
      this.hud.setReduceMotion(partial.reduceMotion);
    }
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    const scale = this.height / 1080;
    this.laneW = Math.round(clamp(this.opts.skin.laneWidthPx * scale, 62, Math.min(120, (this.width * 0.62) / 4)));
    const stageW = this.laneW * 4;
    this.stageX = Math.round((this.width - stageW) / 2);
    this.receptorY = this.opts.upscroll ? Math.round(this.height * 0.16) : Math.round(this.height * 0.8);

    this.backdrop.resize(this.width, this.height, this.opts.skin.colors.stageBg, this.opts.bgDim);
    const recH = this.opts.skin.shape === 'bar' ? this.laneW * 0.32 : this.laneW * 0.78;
    for (let i = 0; i < 4; i++) {
      const cx = this.stageX + (i + 0.5) * this.laneW;
      this.receptors[i].position.set(cx, this.receptorY);
      this.fitReceptor(this.receptors[i], this.prevPressed[i]);
      this.keyHintTexts[i].position.set(cx, this.receptorY);
    }

    this.hud.layout(this.width, this.height, this.opts.upscroll);
    this.errorBar.setWidth(Math.min(320, stageW * 0.82));
    const errorY = this.opts.upscroll
      ? this.height - 34
      : Math.min(this.height - 26, Math.round(this.receptorY + recH / 2 + 52));
    this.errorBar.container.position.set(this.width / 2, errorY);
    this.keyOverlay.layout(Math.min(this.width - 78, this.stageX + stageW + 26), this.height / 2);
  }

  update(frame: ManiaRenderFrame): void {
    const { notes, snapshot, scrollPosFn, dtSeconds } = frame;
    const stageW = this.laneW * 4;
    const borderColor = hexToNumber(this.opts.skin.colors.stageBorder, 0x1e293b);
    const accentColor = hexToNumber(this.opts.skin.colors.accent, 0x38bdf8);
    const pulse = clamp(frame.bassEnergy ?? 0, 0, 1);

    this.backdrop.syncTexture(this.textures.stageBackdrop);

    this.stageGfx.clear();
    this.stageGfx.rect(this.stageX, 0, stageW, this.height).fill({ color: 0x05070b, alpha: 0.9 });
    for (let i = 1; i < 4; i++) {
      this.stageGfx.rect(this.stageX + i * this.laneW - 0.5, 0, 1, this.height).fill({ color: 0xffffff, alpha: 0.08 });
    }
    const railW = 2 + pulse * 2.5;
    const railCol = pulse > 0.25 ? accentColor : borderColor;
    this.stageGfx.rect(this.stageX - railW, 0, railW, this.height).fill({ color: railCol, alpha: 0.65 + pulse * 0.35 });
    this.stageGfx.rect(this.stageX + stageW, 0, railW, this.height).fill({ color: railCol, alpha: 0.65 + pulse * 0.35 });

    this.beamGfx.clear();
    const beamH = this.height * 0.42;
    const hintAlpha = clamp(1 - Math.max(0, snapshot.songTimeMs - 1500) / 1000, 0, 0.85);
    for (let i = 0; i < 4; i++) {
      const pressed = snapshot.lanePressed[i];
      const cx = this.stageX + (i + 0.5) * this.laneW;
      const laneCol = hexToNumber(this.opts.skin.colors.lanes[i], 0x38bdf8);
      if (pressed) {
        const y0 = this.opts.upscroll ? this.receptorY : this.receptorY - beamH;
        this.beamGfx.rect(this.stageX + i * this.laneW, y0, this.laneW, beamH).fill({ color: laneCol, alpha: 0.16 * this.opts.skin.glowIntensity + 0.06 });
        if (!this.prevPressed[i]) this.particles.spawnRing(cx, this.receptorY, laneCol, this.laneW * 0.22);
      }
      this.prevPressed[i] = pressed;
      this.receptors[i].texture = this.textures.customReceptor ?? (pressed ? this.textures.receptorActive : this.textures.receptor);
      this.receptors[i].tint = this.textures.customReceptor && pressed ? laneCol : 0xffffff;
      this.fitReceptor(this.receptors[i], pressed);
      this.keyHintTexts[i].alpha = snapshot.songTimeMs > 2600 ? 0 : hintAlpha;
    }
    this.keyOverlay.update(snapshot.lanePressed, snapshot.lanePressCounts, snapshot.kps, this.opts.skin.colors.lanes, borderColor);

    const dir = this.opts.upscroll ? 1 : -1;
    const pxPerMs = (this.opts.scrollSpeed / 20) * (this.height / 760) * 1.15;
    const nowPos = scrollPosFn(snapshot.songTimeMs);
    const noteH = this.opts.skin.shape === 'bar' ? Math.max(18, this.laneW * 0.34 * this.opts.skin.noteHeightRatio) : this.laneW * 0.76;

    let nIdx = 0;
    let bIdx = 0;
    let cIdx = 0;
    const notesPool = this.ensurePool(this.noteSpritePool, 140, this.textures.notes[0]);
    const bodyPool = this.ensurePool(this.lnBodyPool, 64, this.textures.lnBodies[0]);
    const capPool = this.ensurePool(this.lnCapPool, 64, this.textures.lnCaps[0]);
    for (const s of notesPool) s.visible = false;
    for (const s of bodyPool) s.visible = false;
    for (const s of capPool) s.visible = false;

    for (const note of notes) {
      if (frame.activeNoteIds && !frame.activeNoteIds.has(note.id)) continue;
      const endMs = note.endTimeMs ?? note.timeMs;
      const headDelta = (scrollPosFn(note.timeMs) - nowPos) * pxPerMs;
      const tailDelta = (scrollPosFn(endMs) - nowPos) * pxPerMs;
      if (headDelta > this.height + 120 || tailDelta < -180) continue;

      const lane = clamp(note.lane, 0, 3) as 0 | 1 | 2 | 3;
      const cx = this.stageX + (lane + 0.5) * this.laneW;
      const headY = this.receptorY + dir * headDelta;
      const tailY = this.receptorY + dir * tailDelta;
      const hiddenAlpha = frame.hidden ? clamp(1 - Math.max(0, 120 - headDelta) / 90, 0, 1) : 1;
      const isHeld = frame.heldNoteIds?.has(note.id) ?? false;

      if (note.endTimeMs !== null && note.endTimeMs > note.timeMs && bIdx < bodyPool.length && cIdx < capPool.length) {
        const clampedHeadY = isHeld ? this.receptorY : headY;
        const body = bodyPool[bIdx++];
        body.texture = this.textures.lnBodies[lane];
        body.width = this.laneW * 0.7;
        body.height = Math.max(1, Math.abs(tailY - clampedHeadY));
        body.position.set(cx, (clampedHeadY + tailY) / 2);
        body.alpha = hiddenAlpha * 0.92;
        body.visible = true;
        const cap = capPool[cIdx++];
        cap.texture = this.textures.lnCaps[lane];
        cap.width = this.laneW * 0.74;
        cap.height = Math.max(12, noteH * 0.7);
        cap.position.set(cx, tailY);
        cap.alpha = hiddenAlpha;
        cap.visible = true;
        if (isHeld && Math.random() < 0.35) this.particles.spawnHoldFlame(cx, this.receptorY, hexToNumber(this.opts.skin.colors.lanes[lane]));
      }

      if (nIdx < notesPool.length && !(isHeld && note.endTimeMs !== null)) {
        const sp = notesPool[nIdx++];
        sp.texture = this.textures.notes[lane];
        sp.tint = this.opts.skin.assets.noteSprites?.[lane] ? hexToNumber(this.opts.skin.colors.lanes[lane]) : 0xffffff;
        sp.width = this.laneW * (this.opts.skin.shape === 'bar' ? 0.92 : 0.76);
        sp.height = noteH;
        sp.position.set(cx, headY);
        sp.alpha = hiddenAlpha;
        sp.visible = true;
      }
    }

    this.coverGfx.clear();
    if (this.opts.laneCoverPct > 0) {
      const ch = this.height * clamp(this.opts.laneCoverPct / 100, 0, 0.65);
      this.coverGfx.rect(this.stageX, this.opts.upscroll ? this.height - ch : 0, stageW, ch).fill({ color: 0x05070b, alpha: 0.96 });
    }

    this.hud.update(snapshot, dtSeconds);
    this.errorBar.update(snapshot.recentErrors, snapshot.songTimeMs, snapshot.meanErrorMs);
    this.particles.update(dtSeconds);
  }

  destroy(): void {
    this.backdrop.destroy();
    this.particles.destroy();
    this.errorBar.destroy();
    this.keyOverlay.destroy();
    this.hud.destroy();
    this.textures.destroy();
    this.root.destroy({ children: true });
  }
}

export function createManiaRenderer(options: ManiaRenderOptions): ManiaRenderer {
  return new ManiaRenderer(options);
}
