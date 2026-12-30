import type { RefObject } from 'react';
import type { ManiaNote, ParsedBeatmap, StdObject, Vec2 } from '../types/beatmap';
import type { HitEvent, JudgmentType } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import type { ManiaEngine } from '../core/maniaEngine';
import type { StdEngine } from '../core/stdEngine';
import { DuelEngine } from '../core/duelEngine';
import type { TimingClock } from '../core/timingClock';
import type { ManiaRenderer } from '../render/maniaRenderer';
import type { StdRenderer } from '../render/stdRenderer';
import type { EraNumber } from '../incremental/types';
import { formatPulse, isGoldSurgeNote } from '../incremental/economyMath';
import { DEFAULT_LIVE_MODIFIERS, type ExtManiaRenderer, type ExtStdRenderer, type HitsoundExt, type LiveGameplayModifiers, type LiveIncrementalHudState, type RivalBossConfig } from './gameplayTypes';

const MILESTONE_COMBOS = new Set([50, 100, 200, 300, 500, 1000]);
const FEVER_DURATION_SEC = 8;

export interface GameplayInputBindings {
  host: HTMLDivElement; clockRef: RefObject<TimingClock | null>;
  maniaRef: RefObject<ManiaEngine | null>; stdRef: RefObject<StdEngine | null>;
  stdRendererRef: RefObject<StdRenderer | null>;
  getKeybinds: () => [string, string, string, string]; getStdKeybinds: () => [string, string];
  isBlocked: () => boolean; onEscape: () => void; onRetry: () => void;
  onAdjustOffset: (deltaMs: number) => void; onAdjustScrollSpeed: (delta: number) => void;
}

function resolveStdPos(ev: HitEvent, obj: StdObject | undefined, fallback: Vec2): Vec2 {
  if (ev.x !== undefined && ev.y !== undefined) return { x: ev.x, y: ev.y };
  if (obj?.kind === 'slider' && obj.sampledPath.length > 0) { const t = obj.slides % 2 === 1 ? obj.sampledPath[obj.sampledPath.length - 1] : obj.sampledPath[0]; return { x: t.x, y: t.y }; }
  return obj ? { x: obj.x, y: obj.y } : fallback;
}

export function buildGoldNoteIds(beatmap: ParsedBeatmap, goldNoteChance: number): Set<number> {
  const set = new Set<number>();
  if (goldNoteChance <= 0) return set;
  if (beatmap.mode === 'mania') { for (const n of beatmap.maniaNotes) if (isGoldSurgeNote(n.id, goldNoteChance)) set.add(n.id); }
  else { for (const o of beatmap.stdObjects) if (o.kind !== 'spinner' && isGoldSurgeNote(o.id, goldNoteChance)) set.add(o.id); }
  return set;
}

export function createGameplayCallbacks(args: {
  beatmap: ParsedBeatmap; skin: SkinConfig; getHs: () => HitsoundExt;
  getManiaEngine: () => ManiaEngine | null; getStdEngine: () => StdEngine | null;
  getManiaRenderer: () => ManiaRenderer | null; getStdRenderer: () => StdRenderer | null;
  goldNoteIds: ReadonlySet<number>; getModifiers: () => LiveGameplayModifiers;
  rivalBoss: RivalBossConfig | null; onLivePulse?: (amount: number) => void;
  onRivalDamage?: (damage: number, remainingHp: number) => void; onRivalBroken?: (era: EraNumber) => void;
}) {
  const duelOut: NonNullable<LiveIncrementalHudState['duel']> = { dominance: 50, rivalCombo: 0, rivalAccuracy: 100, rivalLaneFlash: [0, 0, 0, 0], clashActive: false, clashRemainingSec: 0, rivalBroken: false, playerBroken: false, won: false };
  const liveHudOut: LiveIncrementalHudState = { liveRunPulse: 0, feverPct: 0, feverActive: false, feverMult: 1, feverUnlocked: false, shieldLeft: 0, shieldMax: 0, rivalHp: 0, rivalMaxHp: 0, rivalBroken: false, duel: null };
  const modsOut: LiveGameplayModifiers = { ...DEFAULT_LIVE_MODIFIERS };
  const curMods = (): LiveGameplayModifiers => Object.assign(modsOut, DEFAULT_LIVE_MODIFIERS, args.getModifiers());
  const initMods = curMods();
  const duelEngine = args.rivalBoss ? new DuelEngine(args.rivalBoss.era, args.beatmap) : null;
  let liveCombo = 0, brokenCombo = 0, liveRunPulse = 0, feverPct = 0, feverRemSec = 0;
  let shieldLeft = Math.max(0, Math.floor(initMods.comboShieldCharges));
  const shieldMax = shieldLeft, rivalMaxHp = args.rivalBoss ? Math.max(1, Math.round(args.rivalBoss.maxHp)) : 0;
  let rivalHp = rivalMaxHp, rivalBroken = false, siphonAcc = 0, siphonPopCd = 0;
  const sliderHeadHitIds = new Set<number>();
  const maniaNoteById = new Map<number, ManiaNote>(args.beatmap.maniaNotes.map((n) => [n.id, n]));
  const stdObjById = new Map<number, StdObject>(args.beatmap.stdObjects.map((o) => [o.id, o]));
  const palette = args.skin.colors.comboPalette;
  const colorFor = (idx: number) => palette[idx % palette.length] ?? args.skin.colors.accent;
  const mr = () => args.getManiaRenderer() as ExtManiaRenderer | null, sr = () => args.getStdRenderer() as unknown as ExtStdRenderer | null;
  const syncRivalKo = () => {
    if (!duelEngine || !args.rivalBoss || rivalBroken) return;
    const ds = duelEngine.getDuelState();
    rivalHp = Math.max(0, Math.round(((100 - ds.dominance) / 100) * rivalMaxHp));
    if (ds.rivalBroken) { rivalBroken = true; args.getHs().playRivalBreak?.(); args.onRivalBroken?.(args.rivalBoss.era); }
  };

  return {
    onComboBreak: () => { brokenCombo = liveCombo; liveCombo = 0; },
    onJudgment: (ev: HitEvent) => {
      const hs = args.getHs(), mania = mr(), stdR = sr(), std = args.getStdEngine(), mods = curMods();
      const obj = std ? stdObjById.get(ev.noteId) : undefined;
      const pos = std ? resolveStdPos(ev, obj, std.cursor) : null;
      let hitIsGold = false;
      if (ev.judgment === 'MISS') {
        const lost = Math.max(liveCombo, brokenCombo); liveCombo = 0; brokenCombo = 0;
        if (shieldLeft > 0) {
          shieldLeft -= 1; hs.playShieldBreak?.();
          if (mania) mania.triggerShieldBreak?.(ev.lane); else if (stdR && pos) stdR.triggerShieldBreak?.(pos.x, pos.y);
        } else {
          hs.playComboBreak(lost);
          if (feverRemSec > 0) feverRemSec = Math.max(0, feverRemSec - 1.2); else feverPct = Math.max(0, feverPct - 18);
          if (duelEngine) { duelEngine.applyPlayerHit({ judgment: 'MISS' }); mania?.fireDuelBolt?.(false, false); syncRivalKo(); }
        }
      } else {
        brokenCombo = 0;
        liveCombo = args.getManiaEngine()?.getFastSnapshot().combo ?? std?.getSnapshot().combo ?? (liveCombo + 1);
        const isGold = !ev.isHoldTail && args.goldNoteIds.has(ev.noteId);
        hitIsGold = isGold;
        const fMult = feverRemSec > 0 ? Math.max(1, mods.feverMultCap) : 1;
        const gained = Math.max(1, Math.round(Math.max(1, mods.pulsePerHit) * (isGold ? 5 : 1) * fMult));
        liveRunPulse += gained; args.onLivePulse?.(gained);
        if (isGold) hs.playGoldNote?.();
        else if (ev.isHoldTail && hs.playLnRelease) hs.playLnRelease();
        else hs.playHit(mania ? maniaNoteById.get(ev.noteId)?.hitSound : obj?.hitSound, undefined, mania ? ev.lane : undefined, ev.judgment);
        if (MILESTONE_COMBOS.has(liveCombo)) hs.playMilestone?.();
        const pop = isGold ? `GOLD +${formatPulse(gained)}` : `+${formatPulse(gained)}`;
        if (mania) mania.triggerPulsePop?.(ev.lane, pop, isGold); else if (stdR && pos) stdR.triggerPulsePop?.(pos.x, pos.y, pop, isGold);
        if (mods.feverMultCap > 1.01 && feverRemSec <= 0) {
          feverPct = Math.min(100, feverPct + (isGold ? 11 : 4.5));
          if (feverPct >= 100) feverRemSec = FEVER_DURATION_SEC;
        }
        let chainBonusPush = 0;
        if (mods.chainInterval > 0 && liveCombo > 0 && liveCombo % mods.chainInterval === 0) {
          mania?.triggerChainArc?.();
          const bonus = Math.max(2, Math.round(Math.max(1, mods.pulsePerHit) * 3 * fMult));
          liveRunPulse += bonus; args.onLivePulse?.(bonus); chainBonusPush = 3.2;
          if (mania) mania.triggerPulsePop?.((ev.lane + 2) % 4, `CHAIN +${formatPulse(bonus)}`, true);
          else if (stdR && pos) stdR.triggerPulsePop?.(pos.x, Math.max(24, pos.y - 24), `CHAIN +${formatPulse(bonus)}`, true);
        }
        if (duelEngine) {
          const delta = duelEngine.applyPlayerHit({ judgment: ev.judgment, isGold, chainBonus: chainBonusPush, rivalDmgMult: mods.rivalDmgMult, feverMult: fMult });
          if (isGold || chainBonusPush > 0 || duelEngine.getDuelState().clashActive) mania?.fireDuelBolt?.(true, isGold);
          if (delta > 0) args.onRivalDamage?.(delta, rivalHp);
          syncRivalKo();
        }
      }
      if (mania) mania.triggerHit?.(ev.lane, ev.judgment, ev.isHoldTail, hitIsGold);
      else if (stdR && std && pos) {
        stdR.triggerHit?.(pos.x, pos.y, ev.judgment, ev.isSliderTick);
        if (ev.judgment !== 'MISS' && obj && obj.kind !== 'spinner') stdR.triggerCircleExpand?.(pos.x, pos.y, colorFor(obj.comboIndex), std.radiusPx);
      }
    },
    onObjectHit: (obj: StdObject, judgment: JudgmentType) => {
      if (obj.kind !== 'slider' || judgment === 'MISS' || sliderHeadHitIds.has(obj.id)) return;
      sliderHeadHitIds.add(obj.id); args.getHs().playHit(obj.hitSound, undefined, undefined, judgment);
      const std = args.getStdEngine(); if (std) sr()?.triggerCircleExpand?.(obj.x, obj.y, colorFor(obj.comboIndex), std.radiusPx);
    },
    onSliderTick: (pos: Vec2) => {
      brokenCombo = 0; liveCombo = args.getStdEngine()?.getSnapshot().combo ?? (liveCombo + 1);
      args.getHs().playSliderTick?.(); if (MILESTONE_COMBOS.has(liveCombo)) args.getHs().playMilestone?.();
      sr()?.triggerHit?.(pos.x, pos.y, '300', true);
    },
    onSpinnerComplete: () => { args.getHs().playSpinnerBonus?.(); },
    stepFrame: (dt: number, heldLanes: readonly number[], stdCursor: Vec2 | null, trackingSlider: boolean, songTimeMs = 0) => {
      if (feverRemSec > 0) { feverRemSec = Math.max(0, feverRemSec - dt); feverPct = (feverRemSec / FEVER_DURATION_SEC) * 100; }
      if (duelEngine) {
        const ev = duelEngine.update(songTimeMs, dt);
        if (ev.clashStarted) args.getHs().playDuelClash?.();
        if (ev.rivalSurged) { args.getHs().playRivalPush?.(); mr()?.fireDuelBolt?.(false, false); }
        const ds = duelEngine.getDuelState();
        rivalHp = Math.max(0, Math.round(((100 - ds.dominance) / 100) * rivalMaxHp));
      }
      const mods = curMods(), holds = heldLanes.length + (trackingSlider ? 1 : 0);
      if (mods.holdSiphonRate <= 0 || holds <= 0) return;
      siphonAcc += dt * holds * mods.holdSiphonRate * (feverRemSec > 0 ? Math.max(1, mods.feverMultCap) : 1);
      siphonPopCd = Math.max(0, siphonPopCd - dt);
      if (siphonAcc < 1) return;
      const amt = Math.floor(siphonAcc); siphonAcc -= amt; liveRunPulse += amt; args.onLivePulse?.(amt);
      if (siphonPopCd > 0) return;
      siphonPopCd = 0.28;
      if (heldLanes.length > 0) mr()?.triggerPulsePop?.(heldLanes[0], `+${formatPulse(amt)}`, false);
      else if (stdCursor) sr()?.triggerPulsePop?.(stdCursor.x, Math.max(20, stdCursor.y - 16), `+${formatPulse(amt)}`, false);
    },
    getFeverIntensity: () => (feverRemSec > 0 ? Math.max(0.35, feverRemSec / FEVER_DURATION_SEC) : 0),
    getLiveHud: (): LiveIncrementalHudState => {
      const m = curMods(), active = feverRemSec > 0, ds = duelEngine?.getDuelState() ?? null;
      Object.assign(liveHudOut, { liveRunPulse, feverPct, feverActive: active, feverMult: active ? Math.max(1, m.feverMultCap) : 1, feverUnlocked: m.feverMultCap > 1.01, shieldLeft, shieldMax, rivalHp, rivalMaxHp, rivalBroken });
      if (ds) { Object.assign(duelOut, ds); liveHudOut.duel = duelOut; } else liveHudOut.duel = null;
      return liveHudOut;
    },
  };
}

export function attachGameplayInput(b: GameplayInputBindings): () => void {
  const otherDialog = () => document.querySelector('dialog[open]:not(.kf-pause-dialog)') !== null;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || otherDialog()) return;
    if (e.code === 'Escape') { e.preventDefault(); b.onEscape(); return; }
    if (e.code === 'Backquote') { e.preventDefault(); b.onRetry(); return; }
    if (e.code === 'Minus' || e.code === 'Equal') { e.preventDefault(); b.onAdjustOffset(e.code === 'Minus' ? -5 : 5); return; }
    if ((e.code === 'F3' || e.code === 'F4') && b.maniaRef.current) { e.preventDefault(); b.onAdjustScrollSpeed(e.code === 'F3' ? -1 : 1); return; }
    if (b.isBlocked() || !b.clockRef.current) return;
    const t = b.clockRef.current.nowMs();
    if (b.maniaRef.current) { const lane = b.getKeybinds().indexOf(e.code); if (lane !== -1) b.maniaRef.current.handleLaneDown(lane, t); }
    else if (b.stdRef.current && b.getStdKeybinds().includes(e.code)) { e.preventDefault(); b.stdRef.current.handleClickDown(e.code, t); }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (!b.clockRef.current) return;
    const t = b.clockRef.current.nowMs();
    if (b.maniaRef.current) { const lane = b.getKeybinds().indexOf(e.code); if (lane !== -1) b.maniaRef.current.handleLaneUp(lane, t); }
    else if (b.stdRef.current && b.getStdKeybinds().includes(e.code)) b.stdRef.current.handleClickUp(e.code, t);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!b.stdRef.current || !b.stdRendererRef.current || !b.clockRef.current) return;
    const r = b.host.getBoundingClientRect(), pt = b.stdRendererRef.current.screenToPlayfield(e.clientX - r.left, e.clientY - r.top);
    b.stdRef.current.handlePointerMove(pt.x, pt.y, b.clockRef.current.nowMs());
  };
  const onPointerDown = (e: PointerEvent) => { if (!b.isBlocked() && b.stdRef.current && b.clockRef.current) b.stdRef.current.handleClickDown(`mouse-${e.button}`, b.clockRef.current.nowMs()); };
  const onPointerUp = (e: PointerEvent) => { if (b.stdRef.current && b.clockRef.current) b.stdRef.current.handleClickUp(`mouse-${e.button}`, b.clockRef.current.nowMs()); };
  window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); b.host.addEventListener('pointermove', onPointerMove); b.host.addEventListener('pointerdown', onPointerDown); window.addEventListener('pointerup', onPointerUp);
  return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); b.host.removeEventListener('pointermove', onPointerMove); b.host.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('pointerup', onPointerUp); };
}
