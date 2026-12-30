import { BitmapText, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import type { ManiaNote } from '../types/beatmap';
import { ensureKeyfallBitmapFonts, KF_FONT_HUD_MONO } from './bitmapFonts';
import { clamp, FONT_DISPLAY, KF_CYAN, KF_INK, KF_VERMILION } from './colorUtils';
import { KF_GOLD, } from './liveIncrementalFx';
import { makeCanvas } from './proceduralPainters';

export interface DuelRenderState {
  dominance: number;
  rivalCombo: number;
  rivalAccuracy: number;
  rivalLaneFlash: readonly [number, number, number, number];
  clashActive: boolean;
  rivalBroken: boolean;
}

interface ClashBolt {
  active: boolean; x0: number; x1: number; y: number; life: number; maxLife: number; color: number;
  offsets: Float32Array;
}

const BOLT_POOL = 6;
const BOLT_SEGS = 10;
const NOTE_POOL = 64;

function bakeRivalNoteTex(): Texture {
  const [c, ctx] = makeCanvas(64, 16);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(1, 1, 62, 14, 3);
  ctx.fill();
  return Texture.from(c);
}

/**
 * Self-contained right-side Rival 4K Highway + Center Arena Clash Seam + Cross-Stage Energy Bolts.
 * Uses dirty-flagged background, pooled note/receptor/beam Sprites, and BitmapText stats.
 */
export class RivalHighway {
  public readonly container = new Container();
  private readonly bgGfx = new Graphics();
  private readonly receptorLayer = new Container();
  private readonly noteLayer = new Container();
  private readonly seamGfx = new Graphics();
  private readonly noteTex: Texture;
  private readonly noteSprites: Sprite[] = [];
  private readonly receptorSprites: Sprite[] = [];
  private readonly beamSprites: Sprite[] = [];
  private readonly headerText: Text;
  private readonly statsText: BitmapText;
  private readonly brokenText: Text;

  private readonly bolts: ClashBolt[] = [];
  private boltCursor = 0;

  private rivalX = 800; private rivalW = 240; private laneW = 60;
  private receptorY = 560; private stageH = 720; private seamX = 640;
  private playerRightX = 500; private reduceMotion = false;
  private bgDirty = true;
  private lastBroken = false;
  private lastClash = false;
  private lastNotesRef: readonly ManiaNote[] | null = null;
  private rivalCursor = 0;
  private lastSongTimeMs = -Infinity;
  private lastCombo = -1;
  private lastAccRounded = -1;

  constructor(rivalName = 'KIRA') {
    ensureKeyfallBitmapFonts();
    this.container.eventMode = 'none';
    this.noteTex = bakeRivalNoteTex();
    this.container.addChild(this.seamGfx, this.bgGfx, this.receptorLayer, this.noteLayer);

    for (let i = 0; i < 4; i++) {
      const beam = new Sprite(Texture.WHITE);
      beam.tint = KF_VERMILION;
      beam.visible = false;
      const rec = new Sprite(this.noteTex);
      rec.tint = 0x2a1418;
      rec.alpha = 0.55;
      this.beamSprites.push(beam);
      this.receptorSprites.push(rec);
      this.receptorLayer.addChild(beam, rec);
    }

    for (let i = 0; i < NOTE_POOL; i++) {
      const s = new Sprite(this.noteTex);
      s.visible = false;
      this.noteSprites.push(s);
      this.noteLayer.addChild(s);
    }

    this.headerText = new Text({
      text: `RIVAL · ${rivalName}`,
      style: new TextStyle({
        fontFamily: FONT_DISPLAY, fontSize: 13, fontWeight: '700', fill: '#FF3D2E', letterSpacing: 1.8,
      }),
    });
    this.headerText.anchor.set(0.5, 0);

    this.statsText = new BitmapText({
      text: '0x · 100%',
      style: { fontFamily: KF_FONT_HUD_MONO, fontSize: 11, letterSpacing: 0.5 },
    });
    this.statsText.tint = KF_INK;
    this.statsText.anchor.set(0.5, 0);

    this.brokenText = new Text({
      text: 'BROKEN',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY, fontSize: 32, fontWeight: '800', fill: '#FBBF24',
        stroke: { color: '#050507', width: 6, join: 'round' }, letterSpacing: 4,
      }),
    });
    this.brokenText.anchor.set(0.5);
    this.brokenText.visible = false;

    this.container.addChild(this.headerText, this.statsText, this.brokenText);

    for (let i = 0; i < BOLT_POOL; i++) {
      this.bolts.push({
        active: false, x0: 0, x1: 0, y: 0, life: 0, maxLife: 0.24, color: KF_CYAN,
        offsets: new Float32Array(BOLT_SEGS),
      });
    }
  }

  setRivalName(name: string): void {
    const next = `RIVAL · ${name}`;
    if (this.headerText.text !== next) this.headerText.text = next;
  }

  setReduceMotion(value: boolean): void { this.reduceMotion = value; }

  layout(
    width: number, height: number, playerStageX: number, playerStageW: number,
    playerLaneW: number, receptorY: number,
  ): void {
    this.stageH = height;
    this.receptorY = receptorY;
    this.playerRightX = playerStageX + playerStageW;
    this.laneW = Math.max(44, Math.round(playerLaneW * 0.68));
    this.rivalW = this.laneW * 4;
    this.rivalX = Math.min(width - this.rivalW - 36, Math.round(width * 0.72 - this.rivalW * 0.5));
    this.seamX = Math.round((this.playerRightX + this.rivalX) * 0.5);
    this.bgDirty = true;

    const ry = Math.round(this.receptorY) + 0.5;
    for (let i = 0; i < 4; i++) {
      const rec = this.receptorSprites[i];
      rec.position.set(this.rivalX + i * this.laneW + 6, ry - 6);
      rec.width = this.laneW - 12;
      rec.height = 12;
      const beam = this.beamSprites[i];
      beam.position.set(this.rivalX + i * this.laneW + 2, ry);
      beam.width = this.laneW - 4;
    }

    const cx = this.rivalX + this.rivalW * 0.5;
    this.headerText.position.set(cx, Math.max(82, height * 0.12));
    this.statsText.position.set(cx, Math.max(102, height * 0.12 + 20));
    this.brokenText.position.set(cx, height * 0.48);
  }

  fireClashBolt(fromPlayer: boolean, isGold = false): void {
    const slot = this.bolts[this.boltCursor];
    this.boltCursor = (this.boltCursor + 1) % BOLT_POOL;
    slot.active = true;
    slot.x0 = fromPlayer ? this.playerRightX : this.rivalX;
    slot.x1 = fromPlayer ? this.rivalX : this.playerRightX;
    slot.y = this.receptorY - (Math.random() * 80 - 20);
    slot.life = 0; slot.maxLife = 0.22;
    slot.color = isGold ? KF_GOLD : fromPlayer ? KF_CYAN : KF_VERMILION;
    const amp = this.reduceMotion ? 0 : 18;
    for (let i = 0; i < BOLT_SEGS; i++) {
      slot.offsets[i] = i === 0 || i === BOLT_SEGS - 1 ? 0 : (Math.random() * 2 - 1) * amp;
    }
  }

  private redrawBg(rivalBroken: boolean, clashActive: boolean): void {
    const x0 = this.rivalX, x1 = x0 + this.rivalW, ry = Math.round(this.receptorY) + 0.5;
    const borderCol = rivalBroken || clashActive ? KF_GOLD : KF_VERMILION;
    const borderA = rivalBroken ? 0.42 : clashActive ? 0.72 : 0.42;
    const bg = this.bgGfx;
    bg.clear();
    bg.rect(x0, 0, this.rivalW, this.stageH).fill({ color: 0x0c0709, alpha: rivalBroken ? 0.55 : 0.88 });
    for (let i = 1; i < 4; i++) {
      const lx = x0 + i * this.laneW + 0.5;
      bg.moveTo(lx, 0).lineTo(lx, this.stageH).stroke({ width: 1, color: KF_VERMILION, alpha: 0.09 });
    }
    bg.moveTo(x0, 0).lineTo(x0, this.stageH).stroke({ width: 1.5, color: borderCol, alpha: borderA });
    bg.moveTo(x1, 0).lineTo(x1, this.stageH).stroke({ width: 1.5, color: borderCol, alpha: borderA });
    bg.moveTo(x0 + 2, ry).lineTo(x1 - 2, ry).stroke({ width: 1.5, color: KF_VERMILION, alpha: 0.42 });
  }

  update(
    notes: readonly ManiaNote[], songTimeMs: number, nowPos: number,
    scrollPosFn: (ms: number) => number, pxPerMs: number, upscroll: boolean,
    pulse: number, dtSeconds: number, state: DuelRenderState,
  ): void {
    const dt = clamp(dtSeconds, 0, 0.05);
    const dir: 1 | -1 = upscroll ? 1 : -1;
    const x0 = this.rivalX, ry = Math.round(this.receptorY) + 0.5;

    if (this.bgDirty || state.rivalBroken !== this.lastBroken || state.clashActive !== this.lastClash) {
      this.bgDirty = false;
      this.lastBroken = state.rivalBroken;
      this.lastClash = state.clashActive;
      this.redrawBg(state.rivalBroken, state.clashActive);
    }

    for (let i = 0; i < 4; i++) {
      const f = state.rivalLaneFlash[i] ?? 0;
      const rec = this.receptorSprites[i];
      rec.tint = f > 0.05 ? KF_VERMILION : 0x2a1418;
      rec.alpha = f > 0.05 ? 0.35 + f * 0.65 : 0.55;
      const beam = this.beamSprites[i];
      if (f > 0.15 && !this.reduceMotion) {
        const bh = 110 * f;
        beam.y = ry - bh; beam.height = bh; beam.alpha = f * 0.18; beam.visible = true;
      } else {
        beam.visible = false;
      }
    }

    if (notes !== this.lastNotesRef || songTimeMs < this.lastSongTimeMs - 100) {
      this.lastNotesRef = notes;
      this.rivalCursor = 0;
    }
    this.lastSongTimeMs = songTimeMs;
    while (this.rivalCursor < notes.length && notes[this.rivalCursor].timeMs < songTimeMs - 40) this.rivalCursor++;

    let spriteIdx = 0;
    if (!state.rivalBroken) {
      const rivalPxPerMs = pxPerMs * 0.85;
      const noteW = Math.round(this.laneW * 0.78), noteH = Math.max(9, Math.round(this.laneW * 0.2));
      for (let i = this.rivalCursor; i < notes.length && spriteIdx < NOTE_POOL; i++) {
        const n = notes[i];
        const delta = (scrollPosFn(n.timeMs) - nowPos) * rivalPxPerMs;
        if (delta > this.stageH + 60) break;
        const ny = this.receptorY + dir * delta;
        if (ny < -20 || ny > this.stageH + 20) continue;
        const s = this.noteSprites[spriteIdx++];
        s.position.set(x0 + clamp(n.lane, 0, 3) * this.laneW + (this.laneW - noteW) * 0.5, ny - noteH * 0.5);
        s.width = noteW; s.height = noteH;
        s.tint = n.lane === 1 || n.lane === 2 ? KF_VERMILION : 0xd8d4cc;
        s.alpha = 0.88; s.visible = true;
      }
    }
    for (let i = spriteIdx; i < NOTE_POOL; i++) this.noteSprites[i].visible = false;

    const sm = this.seamGfx;
    sm.clear();
    const seamCol = state.clashActive ? KF_GOLD : state.dominance >= 52 ? KF_CYAN : state.dominance <= 48 ? KF_VERMILION : KF_INK;
    const seamA = state.clashActive ? 0.55 + pulse * 0.35 : 0.2 + pulse * 0.14;
    sm.moveTo(this.seamX, 76).lineTo(this.seamX, this.stageH - 40).stroke({ width: state.clashActive ? 5 : 2, color: seamCol, alpha: seamA * 0.38 });
    sm.moveTo(this.seamX, 76).lineTo(this.seamX, this.stageH - 40).stroke({ width: 1.2, color: seamCol, alpha: seamA });

    for (let i = 0; i < BOLT_POOL; i++) {
      const b = this.bolts[i];
      if (!b.active) continue;
      b.life += dt;
      const t = b.life / b.maxLife;
      if (t >= 1) { b.active = false; continue; }
      const alpha = (1 - t) * 0.96, span = b.x1 - b.x0;
      const strokeBolt = (w: number, c: number, a: number) => {
        sm.moveTo(b.x0, b.y);
        for (let k = 1; k < BOLT_SEGS; k++) {
          sm.lineTo(b.x0 + span * (k / (BOLT_SEGS - 1)), b.y + (this.reduceMotion ? 0 : b.offsets[k] * (0.65 + 0.35 * Math.sin(b.life * 100 + k))));
        }
        sm.stroke({ width: w, color: c, alpha: a });
      };
      strokeBolt(6, b.color, alpha * 0.32);
      strokeBolt(2.2, KF_INK, alpha);
    }

    const accRounded = Math.round(state.rivalAccuracy);
    if (state.rivalCombo !== this.lastCombo || accRounded !== this.lastAccRounded) {
      this.lastCombo = state.rivalCombo;
      this.lastAccRounded = accRounded;
      this.statsText.text = `${state.rivalCombo}x · ${accRounded}%`;
    }
    this.brokenText.visible = state.rivalBroken;
    this.headerText.alpha = state.rivalBroken ? 0.55 : 0.95;
  }

  destroy(): void {
    this.noteTex.destroy(true);
    this.container.destroy({ children: true });
  }
}
