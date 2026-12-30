import { Container, type Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { StdObject, StdSlider, TimingPoint, Vec2 } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import { clamp, FONT_DISPLAY, KF_CYAN, KF_HIGHWAY, KF_INK, KF_VERMILION } from './colorUtils';
import type { SkinTexturePack } from './skinTextures';

export interface StdRenderOptions {
  skin: SkinConfig;
  stdKeyLabels?: [string, string];
  bgDim?: number;
  reduceMotion?: boolean;
  ar?: number;
  cs?: number;
  coverUrl?: string;
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
}

export interface StdRenderFrame {
  objects: readonly StdObject[];
  completedIds?: ReadonlySet<number>;
  snapshot: GameSnapshot;
  cursor: Vec2;
  spinnerRpm?: number;
  spinnerProgress?: number;
  activeSliderTracking?: boolean;
  cursorPressed?: boolean;
  dtSeconds: number;
  hidden?: boolean;
  bassEnergy?: number;
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
}

export interface StdCircleSlot {
  root: Container; core: Sprite; fill: Sprite; overlay: Sprite; approach: Sprite; num: Text;
}

export function createStdCircleSlot(textures: SkinTexturePack, parent: Container): StdCircleSlot {
  const root = new Container();
  const core = new Sprite(textures.hitCircleCore);
  const fill = new Sprite(textures.hitCircle);
  const overlay = new Sprite(textures.hitCircleOverlay);
  const approach = new Sprite(textures.approachRing);
  const num = new Text({
    text: '1',
    style: new TextStyle({
      fontFamily: FONT_DISPLAY, fontSize: 30, fontWeight: '700', fill: '#F4F2ED',
      stroke: { color: '#050507', width: 4.5, join: 'round' },
    }),
  });
  core.anchor.set(0.5); fill.anchor.set(0.5); overlay.anchor.set(0.5); approach.anchor.set(0.5); num.anchor.set(0.5);
  root.addChild(core, fill, overlay, num, approach);
  root.visible = false;
  parent.addChild(root);
  return { root, core, fill, overlay, approach, num };
}

export function applyStdCircleVisual(
  c: StdCircleSlot, obj: StdObject, tex: SkinTexturePack, radius: number,
  col: number, approachCol: number, alpha: number, tLeft: number, hidden: boolean, now: number,
): void {
  c.root.visible = true;
  c.root.position.set(obj.x, obj.y);
  c.root.alpha = hidden ? alpha * clamp((obj.timeMs - now) / 260, 0, 1) : alpha;
  c.core.texture = tex.hitCircleCore; c.core.width = c.core.height = radius * 2;
  c.fill.texture = tex.hitCircle; c.fill.tint = col; c.fill.width = c.fill.height = radius * 2;
  c.overlay.texture = tex.customHitCircle ?? tex.hitCircleOverlay; c.overlay.width = c.overlay.height = radius * 2;
  c.num.text = String(obj.comboNumber); c.num.style.fontSize = Math.round(radius * 0.98);
  c.approach.texture = tex.approachRing; c.approach.visible = now <= obj.timeMs;
  c.approach.tint = approachCol; c.approach.alpha = alpha * 0.92;
  c.approach.width = c.approach.height = radius * (2 + tLeft * 2.4);
}

export function arToPreempt(ar: number): number {
  return ar < 5 ? 1200 + (600 * (5 - ar)) / 5 : ar === 5 ? 1200 : 1200 - (750 * (ar - 5)) / 5;
}

export function csToRadius(cs: number): number { return 54.4 - 4.48 * cs; }

export function sampleSliderAt(slider: StdSlider, progress01: number, out: Vec2): Vec2 {
  const path = slider.sampledPath;
  if (path.length === 0) { out.x = slider.x; out.y = slider.y; return out; }
  if (path.length === 1) { out.x = path[0].x; out.y = path[0].y; return out; }
  const target = clamp(progress01, 0, 1) * slider.totalLength;
  const lens = slider.pathLengths;
  for (let i = 1; i < path.length; i++) {
    const l0 = lens[i - 1] ?? 0;
    const l1 = lens[i] ?? slider.totalLength;
    if (l1 >= target) {
      const t = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
      out.x = path[i - 1].x + (path[i].x - path[i - 1].x) * t;
      out.y = path[i - 1].y + (path[i].y - path[i - 1].y) * t;
      return out;
    }
  }
  const last = path[path.length - 1];
  out.x = last.x; out.y = last.y;
  return out;
}

export function drawStdPlayfieldFrame(g: Graphics): void {
  g.clear();
  g.roundRect(-12, -12, 536, 408, 4).fill({ color: KF_HIGHWAY, alpha: 0.56 });
  g.roundRect(-12, -12, 536, 408, 4).stroke({ width: 1, color: KF_INK, alpha: 0.14 });
}

export function drawStdFollowPoints(
  g: Graphics, visible: readonly StdObject[], now: number, preempt: number, radius: number,
): void {
  g.clear();
  for (let i = 0; i < visible.length - 1; i++) {
    const a = visible[i];
    const b = visible[i + 1];
    if (b.newCombo || a.kind === 'spinner' || b.kind === 'spinner') continue;
    const dx = b.x - a.x; const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < radius * 2.2) continue;
    const alpha = clamp((now - (a.timeMs - preempt * 0.8)) / 240, 0, 0.34);
    for (let step = 34; step < dist - 30; step += 26) {
      const t = step / dist;
      g.circle(a.x + dx * t, a.y + dy * t, 1.8).fill({ color: KF_INK, alpha });
    }
  }
}

export function drawStdSliderBody(
  g: Graphics, slider: StdSlider, radius: number, borderColor: number, trackColor: number,
  comboColor: number, alpha: number, nowMs: number, scratch: Vec2, followScale = 1.54, isTracking = false,
): void {
  const path = slider.sampledPath;
  if (path.length < 2) return;

  const strokePath = (w: number, color: number, a: number) => {
    g.moveTo(path[0].x, path[0].y);
    for (let p = 1; p < path.length; p++) g.lineTo(path[p].x, path[p].y);
    g.stroke({ width: w, color, alpha: a, cap: 'round', join: 'round' });
  };

  strokePath(radius * 2.08, 0x050507, alpha * 0.72);
  strokePath(radius * 1.94, borderColor, alpha * 0.92);
  strokePath(radius * 1.7, trackColor, alpha * 0.92);
  strokePath(radius * 1.54, comboColor, alpha * 0.28);
  strokePath(2, KF_INK, alpha * 0.14);

  if (slider.tickTimesMs.length > 0 && slider.durationMs > 1) {
    const singleSpan = slider.durationMs / Math.max(1, slider.slides);
    for (let i = 0; i < slider.tickTimesMs.length; i++) {
      const tMs = slider.tickTimesMs[i];
      if (tMs <= nowMs) continue;
      const frac = clamp((tMs - slider.timeMs) / Math.max(1, singleSpan), 0.05, 0.95);
      sampleSliderAt(slider, frac, scratch);
      g.circle(scratch.x, scratch.y, 2.8).fill({ color: KF_INK, alpha: alpha * 0.85 });
    }
  }

  if (nowMs >= slider.timeMs && nowMs <= slider.endTimeMs) {
    const span = Math.max(1, slider.endTimeMs - slider.timeMs);
    const raw = ((nowMs - slider.timeMs) / span) * slider.slides;
    const slideIdx = Math.floor(raw);
    const frac = slideIdx % 2 === 0 ? raw - slideIdx : 1 - (raw - slideIdx);
    const ball = sampleSliderAt(slider, frac, scratch);

    const followR = radius * followScale;
    g.circle(ball.x, ball.y, followR).stroke({ width: isTracking ? 5.2 : 4.2, color: comboColor, alpha: isTracking ? 0.38 : 0.22 });
    g.circle(ball.x, ball.y, followR).stroke({ width: isTracking ? 2.2 : 1.7, color: KF_INK, alpha: isTracking ? 0.94 : 0.72 });

    g.circle(ball.x, ball.y, radius * 0.82).fill({ color: comboColor, alpha: 0.92 }).stroke({ width: 2.8, color: KF_INK, alpha: 0.96 });
    g.circle(ball.x, ball.y, radius * 0.44).fill({ color: KF_HIGHWAY, alpha: 0.42 });
    g.circle(ball.x - radius * 0.22, ball.y - radius * 0.22, radius * 0.2).fill({ color: 0xffffff, alpha: 0.82 });
  }
}

export function drawStdSpinnerDisc(
  g: Graphics, progress: number, rpm: number, comboColor: number, angleRad: number,
): void {
  const cx = 256; const cy = 192; const outerR = 148;
  const prog = clamp(progress, 0, 1);
  const speedGlow = clamp(rpm / 320, 0.22, 0.85);

  g.circle(cx, cy, outerR).fill({ color: KF_HIGHWAY, alpha: 0.72 });
  g.circle(cx, cy, outerR).stroke({ width: 1.2, color: KF_INK, alpha: 0.2 });
  g.circle(cx, cy, outerR * 0.78).stroke({ width: 1, color: KF_INK, alpha: 0.08 });
  g.circle(cx, cy, outerR * 0.56).stroke({ width: 1, color: KF_INK, alpha: 0.08 });
  g.circle(cx, cy, 42).stroke({ width: 1.2, color: KF_INK, alpha: 0.34 });

  for (let k = 0; k < 2; k++) {
    const start = angleRad + k * Math.PI;
    g.arc(cx, cy, outerR - 14, start, start + Math.PI * 0.55).stroke({ width: 2.5, color: KF_INK, alpha: speedGlow * 0.58, cap: 'round' });
    g.arc(cx, cy, outerR - 34, start + 0.25, start + Math.PI * 0.48).stroke({ width: 1.8, color: comboColor, alpha: speedGlow * 0.65, cap: 'round' });
  }

  const shrinkR = Math.max(42, 134 * (1 - prog * 0.54));
  g.circle(cx, cy, shrinkR).stroke({ width: 2.4, color: comboColor, alpha: 0.88 });
  if (prog > 0.005) {
    const arcCol = prog > 0.85 ? KF_VERMILION : KF_CYAN;
    g.arc(cx, cy, outerR + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog).stroke({ width: 4, color: arcCol, alpha: 0.96, cap: 'round' });
  }
}

export function drawStdCursorTrail(
  g: Graphics, trailX: Float32Array, trailY: Float32Array,
  head: number, count: number, cap: number, trailCol: number,
): void {
  g.clear();
  if (count <= 1) return;
  for (let i = 1; i < count; i++) {
    const i0 = (head - (count - 1) + i - 1 + cap * 2) % cap;
    const i1 = (head - (count - 1) + i + cap * 2) % cap;
    const f = i / (count - 1);
    g.moveTo(trailX[i0], trailY[i0]).lineTo(trailX[i1], trailY[i1]).stroke({ width: 14 * f, color: trailCol, alpha: f * 0.24, cap: 'round' });
    g.moveTo(trailX[i0], trailY[i0]).lineTo(trailX[i1], trailY[i1]).stroke({ width: 6.5 * f, color: trailCol, alpha: f * 0.42, cap: 'round' });
    g.moveTo(trailX[i0], trailY[i0]).lineTo(trailX[i1], trailY[i1]).stroke({ width: 2.6 * f, color: KF_INK, alpha: f * 0.78, cap: 'round' });
  }
}
