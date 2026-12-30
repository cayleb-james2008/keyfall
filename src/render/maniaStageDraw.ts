import type { Graphics, Sprite } from 'pixi.js';
import type { ManiaNote, SongVisualSpec, TimingPoint } from '../types/beatmap';
import type { GameSnapshot, JudgmentType } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import { clamp, hexToNumber, JUDGMENT_COLORS, KF_CYAN, KF_HIGHWAY, KF_INK, KF_VERMILION } from './colorUtils';
import { KF_GOLD } from './liveIncrementalFx';
import type { ParticleSystem } from './particleSystem';
import type { SkinTexturePack } from './skinTextures';

import type { DuelRenderState } from './rivalHighway';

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
  duelMode?: boolean;
  rivalName?: string;
  visuals?: SongVisualSpec;
}

export interface ManiaRenderFrame {
  notes: readonly ManiaNote[];
  activeNoteIds?: ReadonlySet<number>;
  heldNoteIds?: ReadonlySet<number>;
  goldNoteIds?: ReadonlySet<number>;
  feverIntensity?: number;
  duelState?: DuelRenderState | null;
  snapshot: GameSnapshot;
  scrollPosFn: (timeMs: number) => number;
  dtSeconds: number;
  bassEnergy?: number;
  midEnergy?: number;
  hidden?: boolean;
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
}

export interface ManiaNoteDrawCtx {
  notes: readonly ManiaNote[];
  activeNoteIds?: ReadonlySet<number>;
  heldNoteIds?: ReadonlySet<number>;
  goldNoteIds?: ReadonlySet<number>;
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
  heldLanesOut?: [boolean, boolean, boolean, boolean];
}

export function drawManiaHighwayFrame(
  g: Graphics, stageX: number, stageW: number, laneW: number,
  height: number, receptorY: number, pulse: number, feverIntensity = 0,
): void {
  g.clear();
  const x0 = stageX, x1 = x0 + stageW, fever = clamp(feverIntensity, 0, 1);

  g.rect(x0, 0, stageW, height).fill({ color: KF_HIGHWAY, alpha: 0.94 });
  for (let i = 1; i < 4; i++) {
    const lx = x0 + i * laneW + 0.5;
    g.moveTo(lx, 0).lineTo(lx, height).stroke({ width: 1, color: KF_INK, alpha: 0.06 });
  }

  const ry = Math.round(receptorY) + 0.5;
  g.moveTo(x0 + 1, ry).lineTo(x1 - 1, ry).stroke({
    width: 1, color: fever > 0.05 ? KF_GOLD : KF_INK, alpha: fever > 0.05 ? 0.34 + fever * 0.3 : 0.24,
  });

  if (fever > 0.05) {
    const glowCol = fever > 0.65 ? KF_GOLD : KF_VERMILION;
    const glowA = clamp(0.18 + fever * 0.28 + pulse * 0.1, 0.18, 0.56);
    g.moveTo(x0 - 1, 0).lineTo(x0 - 1, height).stroke({ width: 4, color: KF_VERMILION, alpha: glowA * 0.55 });
    g.moveTo(x1 + 1, 0).lineTo(x1 + 1, height).stroke({ width: 4, color: KF_VERMILION, alpha: glowA * 0.55 });
    const railA = clamp(0.38 + fever * 0.5, 0.38, 0.9);
    g.moveTo(x0 - 0.5, 0).lineTo(x0 - 0.5, height).stroke({ width: 1.5, color: glowCol, alpha: railA });
    g.moveTo(x1 + 0.5, 0).lineTo(x1 + 0.5, height).stroke({ width: 1.5, color: glowCol, alpha: railA });
  } else {
    const railAlpha = clamp(0.16 + pulse * 0.14, 0.16, 0.32);
    g.moveTo(x0 - 0.5, 0).lineTo(x0 - 0.5, height).stroke({ width: 1, color: KF_INK, alpha: railAlpha });
    g.moveTo(x1 + 0.5, 0).lineTo(x1 + 0.5, height).stroke({ width: 1, color: KF_INK, alpha: railAlpha });
  }
}

export function drawManiaLaneCover(
  g: Graphics, stageX: number, stageW: number, height: number, laneCoverPct: number, upscroll: boolean,
): void {
  g.clear();
  if (laneCoverPct <= 0) return;
  const ch = Math.round(height * clamp(laneCoverPct / 100, 0, 0.65));
  const cy = upscroll ? height - ch : 0;
  g.rect(stageX, cy, stageW, ch).fill({ color: KF_HIGHWAY, alpha: 0.97 });
  const edgeY = upscroll ? cy : ch;
  g.moveTo(stageX, edgeY).lineTo(stageX + stageW, edgeY).stroke({ width: 1.5, color: KF_INK, alpha: 0.36 });
}

export function layoutManiaNotes(ctx: ManiaNoteDrawCtx): void {
  const { notesPool, bodyPool, capPool, skin, laneW, stageX, receptorY, recH, clipMinY, clipMaxY, height, dir, pxPerMs, nowPos, scrollPosFn } = ctx;
  for (let i = 0; i < notesPool.length; i++) notesPool[i].visible = false;
  for (let i = 0; i < bodyPool.length; i++) bodyPool[i].visible = false;
  for (let i = 0; i < capPool.length; i++) capPool[i].visible = false;
  if (ctx.heldLanesOut) { ctx.heldLanesOut[0] = ctx.heldLanesOut[1] = ctx.heldLanesOut[2] = ctx.heldLanesOut[3] = false; }

  const maxAllowedW = Math.round(laneW * 0.86);
  const maxNoteW = Math.min(maxAllowedW, Math.round(laneW * (skin.shape === 'bar' ? 0.86 : 0.78)));
  const noteH = skin.shape === 'bar' ? Math.max(16, Math.round(laneW * 0.3 * skin.noteHeightRatio)) : maxNoteW;
  const pastLimitPx = recH * 0.55;

  let nIdx = 0, bIdx = 0, cIdx = 0;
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
    const isGold = ctx.goldNoteIds?.has(note.id) ?? false;
    const isLn = note.endTimeMs !== null && note.endTimeMs > note.timeMs;

    if (isLn && bIdx < bodyPool.length && cIdx < capPool.length) {
      if (isHeld && ctx.heldLanesOut) ctx.heldLanesOut[lane] = true;
      const clampedHeadY = isHeld ? receptorY : clamp(headY, clipMinY, clipMaxY);
      const clampedTailY = clamp(tailY, clipMinY, clipMaxY);
      const bodyLen = Math.abs(clampedTailY - clampedHeadY);
      const tailFade = tailDelta < 0 ? clamp(1 + tailDelta / pastLimitPx, 0, 1) : 1;
      if (bodyLen > 1 && tailFade > 0.02) {
        const body = bodyPool[bIdx++];
        body.texture = ctx.textures.lnBodies[lane];
        body.width = Math.round(laneW * (isHeld ? 0.68 : 0.62));
        body.height = bodyLen;
        body.position.set(cx, (clampedHeadY + clampedTailY) / 2);
        body.tint = isGold ? KF_GOLD : isHeld ? 0xffffff : 0xdce2ec;
        body.alpha = hiddenAlpha * tailFade * (isHeld || isGold ? 1.0 : 0.88);
        body.visible = true;
      }
      if (tailY >= clipMinY - noteH && tailY <= clipMaxY + noteH && tailFade > 0.02) {
        const cap = capPool[cIdx++];
        cap.texture = ctx.textures.lnCaps[lane];
        cap.width = Math.round(laneW * (isHeld ? 0.82 : 0.78));
        cap.height = Math.max(10, Math.round(noteH * 0.68));
        cap.position.set(cx, tailY);
        cap.tint = isGold ? KF_GOLD : 0xffffff;
        cap.alpha = hiddenAlpha * tailFade;
        cap.visible = true;
      }
      if (isHeld && !ctx.reduceMotion && Math.random() < 0.48) {
        ctx.particles.spawnHoldFlame(cx, receptorY, isGold ? KF_GOLD : hexToNumber(skin.colors.lanes[lane]));
      }
    }

    const headFade = headDelta < 0 ? clamp(1 + headDelta / pastLimitPx, 0, 1) : 1;
    if (nIdx < notesPool.length && !(isHeld && isLn) && headFade > 0.02) {
      const sp = notesPool[nIdx++];
      const isCustom = Boolean(skin.assets.noteSprites?.[lane]);
      sp.texture = ctx.textures.notes[lane];
      sp.tint = isGold ? KF_GOLD : isCustom ? hexToNumber(skin.colors.lanes[lane]) : 0xffffff;
      if (isCustom) {
        const fit = Math.min(maxNoteW / Math.max(1, sp.texture.width), noteH / Math.max(1, sp.texture.height));
        sp.width = Math.min(maxAllowedW, Math.round(sp.texture.width * fit));
        sp.height = Math.min(maxAllowedW, Math.round(sp.texture.height * fit));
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

export function emitManiaHitParticles(
  particles: ParticleSystem, cx: number, receptorY: number, laneW: number,
  laneCol: number, judgment: JudgmentType, isHoldTail: boolean, isGold = false,
): void {
  if (judgment === 'MISS') return;
  if (isGold) {
    particles.spawnDualRing(cx, receptorY, KF_GOLD, laneW * 0.36);
    particles.spawnBurst(cx, receptorY, KF_GOLD, 16, 1.24, true);
    return;
  }
  if (judgment === 'MAX') {
    particles.spawnDualRing(cx, receptorY, KF_CYAN, laneW * (isHoldTail ? 0.27 : 0.31));
    particles.spawnBurst(cx, receptorY, laneCol, isHoldTail ? 11 : 14, isHoldTail ? 0.96 : 1.12, true);
  } else if (judgment === '300') {
    particles.spawnRing(cx, receptorY, laneCol, laneW * 0.27);
    particles.spawnBurst(cx, receptorY, laneCol, isHoldTail ? 8 : 10, 0.9, false);
  } else if (judgment === '200') {
    particles.spawnBurst(cx, receptorY, JUDGMENT_COLORS['200'], 6, 0.72, false);
  } else if (judgment === '100') {
    particles.spawnBurst(cx, receptorY, JUDGMENT_COLORS['100'], 4, 0.56, false);
  } else {
    particles.spawnBurst(cx, receptorY, JUDGMENT_COLORS['50'], 3, 0.44, false);
  }
}
