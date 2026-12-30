import type { Graphics, Sprite } from 'pixi.js';
import type { ManiaNote, TimingPoint } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import { clamp, hexToNumber, KAIROS_CYAN, KAIROS_EMBER, KAIROS_INK } from './colorUtils';
import type { ParticleSystem } from './particleSystem';
import type { SkinTexturePack } from './skinTextures';

export interface ManiaRenderOptions {
  skin: SkinConfig;
  keyLabels?: [string, string, string, string];
  upscroll?: boolean;
  scrollSpeed?: number;
  laneCoverPct?: number;
  bgDim?: number;
  reduceMotion?: boolean;
  coverUrl?: string;
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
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
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
}

export interface ManiaNoteDrawCtx {
  notes: readonly ManiaNote[];
  activeNoteIds?: ReadonlySet<number>;
  heldNoteIds?: ReadonlySet<number>;
  notesPool: Sprite[];
  bodyPool: Sprite[];
  capPool: Sprite[];
  textures: SkinTexturePack;
  skin: SkinConfig;
  particles: ParticleSystem;
  stageX: number;
  laneW: number;
  receptorY: number;
  recH: number;
  clipMinY: number;
  clipMaxY: number;
  height: number;
  dir: 1 | -1;
  pxPerMs: number;
  nowPos: number;
  scrollPosFn: (timeMs: number) => number;
  hidden: boolean;
  reduceMotion: boolean;
}

export function drawManiaHighwayFrame(
  g: Graphics,
  stageX: number,
  stageW: number,
  laneW: number,
  height: number,
  receptorY: number,
  pulse: number,
): void {
  g.clear();
  const x0 = stageX;
  const x1 = x0 + stageW;

  // Pitch-black #040507 lane core.
  g.rect(x0, 0, stageW, height).fill({ color: 0x040507, alpha: 0.94 });

  // Ultra-faint inner column hairlines.
  for (let i = 1; i < 4; i++) {
    const lx = x0 + i * laneW + 0.5;
    g.moveTo(lx, 0).lineTo(lx, height).stroke({ width: 1, color: KAIROS_INK, alpha: 0.07 });
  }

  // Crisp horizontal strike-line receptor rail + external datum wings.
  const ry = Math.round(receptorY) + 0.5;
  g.moveTo(x0, ry).lineTo(x1, ry).stroke({ width: 1, color: KAIROS_INK, alpha: 0.3 });
  g.moveTo(x0 - 8, ry).lineTo(x0, ry).stroke({ width: 1.5, color: KAIROS_INK, alpha: 0.72 });
  g.moveTo(x1, ry).lineTo(x1 + 8, ry).stroke({ width: 1.5, color: KAIROS_INK, alpha: 0.72 });

  // Crisp 1px side rails flanking the highway.
  const railCol = pulse > 0.48 ? KAIROS_EMBER : pulse > 0.2 ? KAIROS_CYAN : KAIROS_INK;
  const railAlpha = 0.28 + pulse * 0.36;
  g.moveTo(x0 - 0.5, 0).lineTo(x0 - 0.5, height).stroke({ width: 1, color: railCol, alpha: railAlpha });
  g.moveTo(x1 + 0.5, 0).lineTo(x1 + 0.5, height).stroke({ width: 1, color: railCol, alpha: railAlpha });

  // Bright pure-white L-shaped corner brackets at top & bottom of the highway.
  const bLen = 18;
  const topY = 8;
  const botY = height - 8;
  g.rect(x0 - 1, topY, bLen, 2).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x0 - 1, topY, 2, bLen).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x1 - bLen + 1, topY, bLen, 2).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x1 - 1, topY, 2, bLen).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x0 - 1, botY - 2, bLen, 2).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x0 - 1, botY - bLen, 2, bLen).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x1 - bLen + 1, botY - 2, bLen, 2).fill({ color: KAIROS_INK, alpha: 0.94 });
  g.rect(x1 - 1, botY - bLen, 2, bLen).fill({ color: KAIROS_INK, alpha: 0.94 });
}

export function drawManiaLaneCover(
  g: Graphics,
  stageX: number,
  stageW: number,
  height: number,
  laneCoverPct: number,
  upscroll: boolean,
): void {
  g.clear();
  if (laneCoverPct <= 0) return;
  const ch = Math.round(height * clamp(laneCoverPct / 100, 0, 0.65));
  const cy = upscroll ? height - ch : 0;
  g.rect(stageX, cy, stageW, ch).fill({ color: 0x040507, alpha: 0.97 });
  const edgeY = upscroll ? cy : ch;
  g.moveTo(stageX, edgeY).lineTo(stageX + stageW, edgeY).stroke({ width: 1.5, color: KAIROS_INK, alpha: 0.5 });
}

export function layoutManiaNotes(ctx: ManiaNoteDrawCtx): void {
  const { notesPool, bodyPool, capPool, skin, laneW, stageX, receptorY, recH, clipMinY, clipMaxY, height, dir, pxPerMs, nowPos, scrollPosFn } = ctx;
  for (let i = 0; i < notesPool.length; i++) notesPool[i].visible = false;
  for (let i = 0; i < bodyPool.length; i++) bodyPool[i].visible = false;
  for (let i = 0; i < capPool.length; i++) capPool[i].visible = false;

  const maxNoteW = Math.round(laneW * (skin.shape === 'bar' ? 0.86 : 0.78));
  const noteH = skin.shape === 'bar' ? Math.max(16, Math.round(laneW * 0.3 * skin.noteHeightRatio)) : maxNoteW;
  const pastLimitPx = recH * 0.55;

  let nIdx = 0;
  let bIdx = 0;
  let cIdx = 0;
  for (let i = 0; i < ctx.notes.length; i++) {
    const note = ctx.notes[i];
    if (ctx.activeNoteIds && !ctx.activeNoteIds.has(note.id)) continue;
    const headDelta = (scrollPosFn(note.timeMs) - nowPos) * pxPerMs;
    const tailDelta = (scrollPosFn(note.endTimeMs ?? note.timeMs) - nowPos) * pxPerMs;
    if (headDelta > height + 120 || tailDelta < -pastLimitPx) continue;

    const lane = clamp(note.lane, 0, 3) as 0 | 1 | 2 | 3;
    const cx = stageX + lane * laneW + laneW / 2;
    const headY = receptorY + dir * headDelta;
    const tailY = receptorY + dir * tailDelta;
    const hiddenAlpha = ctx.hidden ? clamp(1 - Math.max(0, 120 - headDelta) / 90, 0, 1) : 1;
    const isHeld = ctx.heldNoteIds?.has(note.id) ?? false;
    const isLn = note.endTimeMs !== null && note.endTimeMs > note.timeMs;

    if (isLn && bIdx < bodyPool.length && cIdx < capPool.length) {
      const clampedHeadY = isHeld ? receptorY : clamp(headY, clipMinY, clipMaxY);
      const clampedTailY = clamp(tailY, clipMinY, clipMaxY);
      const bodyLen = Math.abs(clampedTailY - clampedHeadY);
      const tailFade = tailDelta < 0 ? clamp(1 + tailDelta / pastLimitPx, 0, 1) : 1;
      if (bodyLen > 1 && tailFade > 0.02) {
        const body = bodyPool[bIdx++];
        body.texture = ctx.textures.lnBodies[lane];
        body.width = Math.round(laneW * 0.62);
        body.height = bodyLen;
        body.position.set(cx, (clampedHeadY + clampedTailY) / 2);
        body.alpha = hiddenAlpha * tailFade * 0.94;
        body.visible = true;
      }
      if (tailY >= clipMinY - noteH && tailY <= clipMaxY + noteH && tailFade > 0.02) {
        const cap = capPool[cIdx++];
        cap.texture = ctx.textures.lnCaps[lane];
        cap.width = Math.round(laneW * 0.78);
        cap.height = Math.max(10, Math.round(noteH * 0.68));
        cap.position.set(cx, tailY);
        cap.alpha = hiddenAlpha * tailFade;
        cap.visible = true;
      }
      if (isHeld && !ctx.reduceMotion && Math.random() < 0.35) {
        ctx.particles.spawnHoldFlame(cx, receptorY, hexToNumber(skin.colors.lanes[lane]));
      }
    }

    const headFade = headDelta < 0 ? clamp(1 + headDelta / pastLimitPx, 0, 1) : 1;
    if (nIdx < notesPool.length && !(isHeld && isLn) && headFade > 0.02) {
      const sp = notesPool[nIdx++];
      const isCustom = Boolean(skin.assets.noteSprites?.[lane]);
      sp.texture = ctx.textures.notes[lane];
      sp.tint = isCustom ? hexToNumber(skin.colors.lanes[lane]) : 0xffffff;
      if (isCustom) {
        const fit = Math.min(maxNoteW / Math.max(1, sp.texture.width), noteH / Math.max(1, sp.texture.height));
        sp.width = Math.round(sp.texture.width * fit);
        sp.height = Math.round(sp.texture.height * fit);
      } else {
        sp.width = maxNoteW;
        sp.height = noteH;
      }
      sp.position.set(cx, headY);
      sp.alpha = hiddenAlpha * headFade;
      sp.visible = true;
    }
  }
}
