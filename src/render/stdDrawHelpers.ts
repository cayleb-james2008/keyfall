import { Container, type Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { StdObject, StdSlider, TimingPoint, Vec2 } from '../types/beatmap';
import type { GameSnapshot } from '../types/replay';
import type { SkinConfig } from '../types/skin';
import { clamp, FONT_DISPLAY, KAIROS_CYAN, KAIROS_EMBER, KAIROS_INK } from './colorUtils';
import type { SkinTexturePack } from './skinTextures';

export interface StdRenderOptions {
  skin: SkinConfig;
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
  dtSeconds: number;
  hidden?: boolean;
  bassEnergy?: number;
  timingPoints?: readonly TimingPoint[];
  bpm?: number;
}

export interface StdCircleSlot {
  root: Container;
  fill: Sprite;
  overlay: Sprite;
  approach: Sprite;
  num: Text;
}

export function createStdCircleSlot(textures: SkinTexturePack, parent: Container): StdCircleSlot {
  const root = new Container();
  const fill = new Sprite(textures.hitCircle);
  const overlay = new Sprite(textures.hitCircleOverlay);
  const approach = new Sprite(textures.approachRing);
  const num = new Text({
    text: '1',
    style: new TextStyle({
      fontFamily: FONT_DISPLAY,
      fontSize: 30,
      fontWeight: '800',
      fill: '#F4F4F2',
      stroke: { color: '#040507', width: 4.5, join: 'round' },
    }),
  });
  fill.anchor.set(0.5);
  overlay.anchor.set(0.5);
  approach.anchor.set(0.5);
  num.anchor.set(0.5);
  root.addChild(fill, overlay, num, approach);
  root.visible = false;
  parent.addChild(root);
  return { root, fill, overlay, approach, num };
}

export function arToPreempt(ar: number): number {
  return ar < 5 ? 1200 + (600 * (5 - ar)) / 5 : ar === 5 ? 1200 : 1200 - (750 * (ar - 5)) / 5;
}

export function csToRadius(cs: number): number {
  return 54.4 - 4.48 * cs;
}

export function sampleSliderAt(slider: StdSlider, progress01: number, out: Vec2): Vec2 {
  const path = slider.sampledPath;
  if (path.length === 0) {
    out.x = slider.x;
    out.y = slider.y;
    return out;
  }
  if (path.length === 1) {
    out.x = path[0].x;
    out.y = path[0].y;
    return out;
  }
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
  out.x = last.x;
  out.y = last.y;
  return out;
}

export function drawStdPlayfieldFrame(g: Graphics): void {
  g.clear();
  const x = -12;
  const y = -12;
  const w = 536;
  const h = 408;

  // Pitch-black #040507 drafting ground inside the 512x384 coordinate space.
  g.rect(x, y, w, h).fill({ color: 0x040507, alpha: 0.92 });
  g.rect(x, y, w, h).stroke({ width: 1, color: KAIROS_INK, alpha: 0.22 });

  // Faint internal architectural quadrant drafting hairlines & '+' sighting ticks.
  g.moveTo(256, 0).lineTo(256, 384).stroke({ width: 0.8, color: KAIROS_INK, alpha: 0.05 });
  g.moveTo(0, 192).lineTo(512, 192).stroke({ width: 0.8, color: KAIROS_INK, alpha: 0.05 });
  for (const gx of [128, 256, 384]) {
    for (const gy of [96, 192, 288]) {
      g.moveTo(gx - 4, gy).lineTo(gx + 4, gy).stroke({ width: 0.9, color: KAIROS_INK, alpha: 0.14 });
      g.moveTo(gx, gy - 4).lineTo(gx, gy + 4).stroke({ width: 0.9, color: KAIROS_INK, alpha: 0.14 });
    }
  }

  // Bright pure-white L-shaped corner brackets.
  const bLen = 20;
  const t = 2;
  g.rect(x, y, bLen, t).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x, y, t, bLen).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x + w - bLen, y, bLen, t).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x + w - t, y, t, bLen).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x, y + h - t, bLen, t).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x, y + h - bLen, t, bLen).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x + w - bLen, y + h - t, bLen, t).fill({ color: KAIROS_INK, alpha: 0.95 });
  g.rect(x + w - t, y + h - bLen, t, bLen).fill({ color: KAIROS_INK, alpha: 0.95 });
}

export function drawStdFollowPoints(
  g: Graphics,
  visible: readonly StdObject[],
  now: number,
  preempt: number,
  radius: number,
): void {
  g.clear();
  for (let i = 0; i < visible.length - 1; i++) {
    const a = visible[i];
    const b = visible[i + 1];
    if (b.newCombo || a.kind === 'spinner' || b.kind === 'spinner') continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < radius * 2.2) continue;
    const alpha = clamp((now - (a.timeMs - preempt * 0.8)) / 240, 0, 0.36);
    for (let step = 34; step < dist - 30; step += 26) {
      const t = step / dist;
      g.rect(a.x + dx * t - 1.5, a.y + dy * t - 1.5, 3, 3).fill({ color: KAIROS_INK, alpha });
    }
  }
}

export function drawStdSliderBody(
  g: Graphics,
  slider: StdSlider,
  radius: number,
  borderColor: number,
  trackColor: number,
  comboColor: number,
  alpha: number,
  nowMs: number,
  scratch: Vec2,
): void {
  const path = slider.sampledPath;
  if (path.length < 2) return;

  const strokePath = (w: number, color: number, a: number) => {
    g.moveTo(path[0].x, path[0].y);
    for (let p = 1; p < path.length; p++) g.lineTo(path[p].x, path[p].y);
    g.stroke({ width: w, color, alpha: a, cap: 'round', join: 'round' });
  };

  strokePath(radius * 2.06, 0x000000, alpha * 0.72);
  strokePath(radius * 1.94, borderColor, alpha * 0.94);
  strokePath(radius * 1.7, trackColor, alpha * 0.94);
  strokePath(radius * 1.54, comboColor, alpha * 0.24);
  strokePath(1.5, KAIROS_INK, alpha * 0.16);

  if (slider.tickTimesMs.length > 0 && slider.durationMs > 1) {
    const singleSpan = slider.durationMs / Math.max(1, slider.slides);
    for (let i = 0; i < slider.tickTimesMs.length; i++) {
      const tMs = slider.tickTimesMs[i];
      if (tMs <= nowMs) continue;
      const frac = clamp((tMs - slider.timeMs) / Math.max(1, singleSpan), 0.05, 0.95);
      sampleSliderAt(slider, frac, scratch);
      g.circle(scratch.x, scratch.y, 2.8).fill({ color: KAIROS_INK, alpha: alpha * 0.85 });
    }
  }

  if (nowMs >= slider.timeMs && nowMs <= slider.endTimeMs) {
    const span = Math.max(1, slider.endTimeMs - slider.timeMs);
    const raw = ((nowMs - slider.timeMs) / span) * slider.slides;
    const slideIdx = Math.floor(raw);
    const frac = slideIdx % 2 === 0 ? raw - slideIdx : 1 - (raw - slideIdx);
    const ball = sampleSliderAt(slider, frac, scratch);

    const followR = radius * 1.54;
    g.circle(ball.x, ball.y, followR).stroke({ width: 1.6, color: KAIROS_INK, alpha: 0.78 });
    g.circle(ball.x, ball.y, followR + 4).stroke({ width: 1, color: comboColor, alpha: 0.35 });
    for (let k = 0; k < 4; k++) {
      const ang = (k * Math.PI) / 2;
      g.moveTo(ball.x + Math.cos(ang) * (followR - 5), ball.y + Math.sin(ang) * (followR - 5))
        .lineTo(ball.x + Math.cos(ang) * (followR + 4), ball.y + Math.sin(ang) * (followR + 4))
        .stroke({ width: 1.5, color: KAIROS_INK, alpha: 0.85 });
    }

    g.circle(ball.x, ball.y, radius * 0.82)
      .fill({ color: comboColor, alpha: 0.92 })
      .stroke({ width: 2.8, color: KAIROS_INK, alpha: 0.98 });
    g.circle(ball.x, ball.y, radius * 0.44).fill({ color: 0x040507, alpha: 0.45 });
    g.circle(ball.x - radius * 0.22, ball.y - radius * 0.22, radius * 0.2).fill({ color: 0xffffff, alpha: 0.8 });
  }
}

export function drawStdSpinnerDisc(
  g: Graphics,
  progress: number,
  rpm: number,
  comboColor: number,
  angleRad: number,
): void {
  const cx = 256;
  const cy = 192;
  const outerR = 148;
  const prog = clamp(progress, 0, 1);

  g.circle(cx, cy, outerR).fill({ color: 0x040507, alpha: 0.76 });
  g.circle(cx, cy, outerR).stroke({ width: 1.2, color: KAIROS_INK, alpha: 0.24 });

  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI * 2) / 72;
    const major = i % 6 === 0;
    const inner = outerR - (major ? 10 : 5);
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
      .lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR)
      .stroke({ width: major ? 1.5 : 1, color: KAIROS_INK, alpha: major ? 0.65 : 0.22 });
  }

  const shrinkR = Math.max(38, 134 * (1 - prog * 0.52));
  g.circle(cx, cy, shrinkR).stroke({ width: 2.4, color: comboColor, alpha: 0.88 });
  g.circle(cx, cy, 40).stroke({ width: 1.2, color: KAIROS_INK, alpha: 0.4 });

  for (let k = 0; k < 4; k++) {
    const a = angleRad + (k * Math.PI) / 2;
    g.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44)
      .lineTo(cx + Math.cos(a) * (outerR - 14), cy + Math.sin(a) * (outerR - 14))
      .stroke({ width: 1.2, color: KAIROS_INK, alpha: rpm > 120 ? 0.52 : 0.26 });
  }

  if (prog > 0.005) {
    const arcCol = prog > 0.85 ? KAIROS_EMBER : KAIROS_CYAN;
    g.arc(cx, cy, outerR + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog)
      .stroke({ width: 4, color: arcCol, alpha: 0.96 });
  }
}

export function drawStdCursorTrail(
  g: Graphics,
  trailX: Float32Array,
  trailY: Float32Array,
  head: number,
  count: number,
  cap: number,
  trailCol: number,
): void {
  g.clear();
  if (count <= 1) return;
  for (let i = 1; i < count; i++) {
    const i0 = (head - (count - 1) + i - 1 + cap * 2) % cap;
    const i1 = (head - (count - 1) + i + cap * 2) % cap;
    const f = i / (count - 1);
    g.moveTo(trailX[i0], trailY[i0]).lineTo(trailX[i1], trailY[i1]).stroke({ width: 12 * f, color: trailCol, alpha: f * 0.28, cap: 'round' });
    g.moveTo(trailX[i0], trailY[i0]).lineTo(trailX[i1], trailY[i1]).stroke({ width: 3.4 * f, color: KAIROS_INK, alpha: f * 0.72, cap: 'round' });
  }
}
