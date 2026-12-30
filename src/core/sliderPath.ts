import type { CurveType, Vec2 } from '../types/beatmap';

export interface SampledPath {
  points: Vec2[];
  lengths: number[];
  totalLength: number;
}

const EPS = 1e-6;

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function evaluateBezier(control: Vec2[], t: number): Vec2 {
  const n = control.length;
  if (n === 0) return { x: 0, y: 0 };
  if (n === 1) return { ...control[0] };
  const work = control.map((p) => ({ x: p.x, y: p.y }));
  for (let r = 1; r < n; r++) {
    for (let i = 0; i < n - r; i++) {
      work[i].x = work[i].x + (work[i + 1].x - work[i].x) * t;
      work[i].y = work[i].y + (work[i + 1].y - work[i].y) * t;
    }
  }
  return work[0];
}

function sampleLinear(control: Vec2[]): Vec2[] {
  return control.map((p) => ({ x: p.x, y: p.y }));
}

function sampleBezierSegment(control: Vec2[]): Vec2[] {
  if (control.length <= 2) return sampleLinear(control);
  let approxLen = 0;
  for (let i = 1; i < control.length; i++) {
    approxLen += dist(control[i - 1], control[i]);
  }
  const steps = Math.max(8, Math.min(256, Math.ceil(approxLen / 4)));
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    out.push(evaluateBezier(control, i / steps));
  }
  return out;
}

function sampleBezier(control: Vec2[]): Vec2[] {
  const segments: Vec2[][] = [];
  let start = 0;
  for (let i = 1; i < control.length; i++) {
    const prev = control[i - 1];
    const curr = control[i];
    if (Math.abs(prev.x - curr.x) < EPS && Math.abs(prev.y - curr.y) < EPS) {
      segments.push(control.slice(start, i));
      start = i;
    }
  }
  segments.push(control.slice(start));

  const out: Vec2[] = [];
  for (const seg of segments) {
    if (seg.length === 0) continue;
    const pts = sampleBezierSegment(seg);
    for (const p of pts) {
      if (out.length === 0 || dist(out[out.length - 1], p) > EPS) {
        out.push(p);
      }
    }
  }
  return out;
}

function samplePerfectArc(control: Vec2[]): Vec2[] {
  if (control.length !== 3) return sampleBezier(control);
  const [a, b, c] = control;
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-4) return sampleLinear([a, c]);

  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const radius = Math.hypot(a.x - cx, a.y - cy);
  if (!Number.isFinite(radius) || radius < EPS || radius > 10000) {
    return sampleLinear([a, c]);
  }

  let startAngle = Math.atan2(a.y - cy, a.x - cx);
  let midAngle = Math.atan2(b.y - cy, b.x - cx);
  let endAngle = Math.atan2(c.y - cy, c.x - cx);

  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const ccw = cross < 0;

  const normSpan = (from: number, to: number, dirCcw: boolean): number => {
    let diff = to - from;
    if (dirCcw) {
      while (diff > 0) diff -= Math.PI * 2;
      while (diff <= -Math.PI * 2) diff += Math.PI * 2;
    } else {
      while (diff < 0) diff += Math.PI * 2;
      while (diff >= Math.PI * 2) diff -= Math.PI * 2;
    }
    return diff;
  };

  let span = normSpan(startAngle, endAngle, ccw);
  const midSpan = normSpan(startAngle, midAngle, ccw);
  if (Math.abs(midSpan) > Math.abs(span)) {
    span = ccw ? span + Math.PI * 2 : span - Math.PI * 2;
  }

  const arcLen = Math.abs(span) * radius;
  const steps = Math.max(12, Math.min(256, Math.ceil(arcLen / 4)));
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const ang = startAngle + (span * i) / steps;
    out.push({ x: cx + Math.cos(ang) * radius, y: cy + Math.sin(ang) * radius });
  }
  return out;
}

function catmullRomPoint(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function sampleCatmull(control: Vec2[]): Vec2[] {
  if (control.length < 3) return sampleLinear(control);
  const out: Vec2[] = [];
  const n = control.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = i === 0 ? control[0] : control[i - 1];
    const p1 = control[i];
    const p2 = control[i + 1];
    const p3 = i + 2 < n ? control[i + 2] : control[n - 1];
    const segSteps = Math.max(8, Math.ceil(dist(p1, p2) / 4));
    for (let s = 0; s < segSteps; s++) {
      out.push(catmullRomPoint(p0, p1, p2, p3, s / segSteps));
    }
  }
  out.push({ ...control[n - 1] });
  return out;
}

export function buildSliderPath(
  curveType: CurveType,
  controlPoints: Vec2[],
  pixelLength: number
): SampledPath {
  let raw: Vec2[];
  if (curveType === 'L') raw = sampleLinear(controlPoints);
  else if (curveType === 'P') raw = samplePerfectArc(controlPoints);
  else if (curveType === 'C') raw = sampleCatmull(controlPoints);
  else raw = sampleBezier(controlPoints);

  if (raw.length === 0) return { points: [], lengths: [], totalLength: 0 };

  const targetLen = Math.max(0, pixelLength);
  const points: Vec2[] = [{ ...raw[0] }];
  const lengths: number[] = [0];
  let accum = 0;

  for (let i = 1; i < raw.length; i++) {
    const prev = raw[i - 1];
    const curr = raw[i];
    const seg = dist(prev, curr);
    if (seg < EPS) continue;

    if (targetLen > 0 && accum + seg >= targetLen) {
      const rem = targetLen - accum;
      const clamped = lerp(prev, curr, rem / seg);
      points.push(clamped);
      lengths.push(targetLen);
      accum = targetLen;
      break;
    }

    accum += seg;
    points.push({ ...curr });
    lengths.push(accum);
  }

  return { points, lengths, totalLength: accum };
}

export function pointAtProgress(path: SampledPath, progress: number): Vec2 {
  const { points, lengths, totalLength } = path;
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || totalLength <= EPS) return { ...points[0] };

  const p = Math.max(0, Math.min(1, progress));
  const target = p * totalLength;
  let lo = 0;
  let hi = lengths.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid] <= target) lo = mid;
    else hi = mid;
  }
  const segLen = lengths[hi] - lengths[lo];
  if (segLen <= EPS) return { ...points[lo] };
  return lerp(points[lo], points[hi], (target - lengths[lo]) / segLen);
}

export function sliderProgressAtTime(
  startMs: number,
  durationMs: number,
  slides: number,
  nowMs: number
): { progress: number; slideIndex: number; reversed: boolean } {
  const totalDur = Math.max(1, durationMs);
  const spanDur = totalDur / Math.max(1, slides);
  const elapsed = Math.max(0, Math.min(totalDur, nowMs - startMs));
  const rawSlide = Math.min(slides - 1, Math.floor(elapsed / spanDur));
  const local = Math.min(1, Math.max(0, (elapsed - rawSlide * spanDur) / spanDur));
  const reversed = rawSlide % 2 === 1;
  return {
    progress: reversed ? 1 - local : local,
    slideIndex: rawSlide,
    reversed,
  };
}
