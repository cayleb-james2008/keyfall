import type { Graphics, Sprite } from 'pixi.js';
import type { ManiaNoteState } from '../core/maniaWindows';
import type { ManiaNote, SongVisualSpec, TimingPoint } from '../types/beatmap';
import type { GameSnapshot, JudgmentType } from '../types/replay';
import type { SkinConfig, StageLayoutStyle } from '../types/skin';
import { clamp, hexToNumber, JUDGMENT_COLORS, KF_CYAN, KF_HIGHWAY, KF_INK } from './colorUtils';
import { KF_GOLD } from './liveIncrementalFx';
import type { ParticleSystem } from './particleSystem';
import type { DuelRenderState } from './rivalHighway';
import type { SkinTexturePack } from './skinTextures';
import { computeLaneCenterX } from './stageLayouts';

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
  noteStates?: readonly ManiaNoteState[];
  startIdx?: number;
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
  highEnergy?: number;
  fftBins?: Uint8Array;
  hidden?: boolean;
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
}

export interface ManiaNoteDrawCtx {
  notes: readonly ManiaNote[];
  noteStates?: readonly ManiaNoteState[];
  startIdx?: number;
  activeNoteIds?: ReadonlySet<number>;
  heldNoteIds?: ReadonlySet<number>;
  goldNoteIds?: ReadonlySet<number>;
  notesPool: Sprite[];
  bodyPool: Sprite[];
  capPool: Sprite[];
  textures: SkinTexturePack;
  skin: SkinConfig;
  layoutStyle?: StageLayoutStyle;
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
  const {
    notes, notesPool, bodyPool, capPool, skin, laneW, stageX, receptorY, recH,
    clipMinY, clipMaxY, height, dir, pxPerMs, nowPos, scrollPosFn, layoutStyle,
  } = ctx;
  for (let i = 0; i < notesPool.length; i++) notesPool[i].visible = false;
  for (let i = 0; i < bodyPool.length; i++) bodyPool[i].visible = false;
  for (let i = 0; i < capPool.length; i++) capPool[i].visible = false;
  if (ctx.heldLanesOut) {
    ctx.heldLanesOut[0] = ctx.heldLanesOut[1] = ctx.heldLanesOut[2] = ctx.heldLanesOut[3] = false;
  }

  const maxAllowedW = Math.round(laneW * 0.86);
  const maxNoteW = Math.min(maxAllowedW, Math.round(laneW * 0.82));
  const noteH = maxNoteW;
  const pastLimitPx = recH * 0.55;
  const farLimitPx = height + 140;
  const start = ctx.startIdx !== undefined ? Math.max(0, ctx.startIdx) : 0;

  let nIdx = 0, bIdx = 0, cIdx = 0;
  let consecutiveBeyond = 0;

  for (let i = start; i < notes.length; i++) {
    const ns = ctx.noteStates?.[i];
    if (ns && ns.state !== 'pending' && ns.state !== 'holding') continue;
    const note = ns ? ns.note : notes[i];
    if (!ns && ctx.activeNoteIds && !ctx.activeNoteIds.has(note.id)) continue;
    const headDelta = (scrollPosFn(note.timeMs) - nowPos) * pxPerMs;
    if (headDelta > farLimitPx) {
      // Notes are sorted by timeMs; tolerate brief SV slowdowns then break O(visible).
      if (++consecutiveBeyond > 24) break;
      continue;
    }
    consecutiveBeyond = 0;
    const tailDelta = (scrollPosFn(note.endTimeMs ?? note.timeMs) - nowPos) * pxPerMs;
    if (tailDelta < -pastLimitPx) continue;

    const lane = clamp(note.lane, 0, 3) as 0 | 1 | 2 | 3;
    const cx = computeLaneCenterX(lane, stageX, laneW, layoutStyle);
    const headY = receptorY + dir * headDelta;
    const tailY = receptorY + dir * tailDelta;
    const hiddenAlpha = ctx.hidden ? clamp(1 - Math.max(0, 120 - headDelta) / 90, 0, 1) : 1;
    const isHeld = ns ? ns.state === 'holding' : (ctx.heldNoteIds?.has(note.id) ?? false);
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
        body.width = Math.round(laneW * (isHeld ? 0.56 : 0.52));
        body.height = bodyLen;
        body.position.set(cx, (clampedHeadY + clampedTailY) / 2);
        body.tint = isGold ? KF_GOLD : isHeld ? 0xffffff : 0xdce2ec;
        body.alpha = hiddenAlpha * tailFade * (isHeld || isGold ? 0.96 : 0.84);
        body.visible = true;
      }
      if (tailY >= clipMinY - noteH && tailY <= clipMaxY + noteH && tailFade > 0.02) {
        const cap = capPool[cIdx++];
        cap.texture = ctx.textures.lnCaps[lane];
        cap.width = Math.round(laneW * (isHeld ? 0.82 : 0.78));
        cap.height = Math.max(10, Math.round(noteH * 0.28));
        cap.position.set(cx, tailY);
        cap.tint = isGold ? KF_GOLD : 0xffffff;
        cap.alpha = hiddenAlpha * tailFade;
        cap.visible = true;
      }
      if (isHeld && !ctx.reduceMotion && Math.random() < 0.44) {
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
  shape: 'diamond' | 'orb' | 'bar' = 'orb',
): void {
  if (judgment === 'MISS') return;
  if (isGold) {
    particles.spawnDualRing(cx, receptorY, KF_GOLD, laneW * 0.31, shape);
    particles.spawnStarFlare(cx, receptorY, KF_GOLD, laneW * 1.35);
    particles.spawnBurst(cx, receptorY, KF_GOLD, 14, 1.15, true);
    return;
  }
  if (judgment === 'MAX') {
    particles.spawnDualRing(cx, receptorY, KF_CYAN, laneW * (isHoldTail ? 0.25 : 0.29), shape);
    particles.spawnStarFlare(cx, receptorY, KF_CYAN, laneW * (isHoldTail ? 0.95 : 1.18));
    particles.spawnBurst(cx, receptorY, laneCol, isHoldTail ? 8 : 11, isHoldTail ? 0.9 : 1.02, true);
  } else if (judgment === '300') {
    particles.spawnRing(cx, receptorY, laneCol, laneW * 0.25, 0.2, shape);
    particles.spawnBurst(cx, receptorY, laneCol, isHoldTail ? 7 : 9, 0.88, false);
  } else if (judgment === '200') {
    particles.spawnBurst(cx, receptorY, JUDGMENT_COLORS['200'], 5, 0.72, false);
  } else if (judgment === '100') {
    particles.spawnBurst(cx, receptorY, JUDGMENT_COLORS['100'], 4, 0.56, false);
  } else {
    particles.spawnBurst(cx, receptorY, JUDGMENT_COLORS['50'], 3, 0.44, false);
  }
}
