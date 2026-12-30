import type { SceneSongData, StageBounds } from './sceneTypes';

export const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Fast deterministic 2D hash returning [0, 1). Zero allocation. */
export function hash2(x: number, y: number): number {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Deterministic PRNG factory (Mulberry32) used during setup/init only. */
export function createSeededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 2D value noise in [0, 1] for alpine rock folds & surface detail. */
export function valueNoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm2(x: number, y: number): number {
  return (
    valueNoise2(x, y) * 0.58 +
    valueNoise2(x * 2.13 + 11.7, y * 2.13 - 7.3) * 0.28 +
    valueNoise2(x * 4.41 - 5.1, y * 4.41 + 19.4) * 0.14
  );
}

/** Deterministic string hash for per-song visual signature seeding. */
export function songSeed(song: SceneSongData | null): number {
  if (!song) return 1337;
  const str = `${song.title}|${song.artist}|${song.difficultyName}|${Math.round(song.bpm)}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Computes unobstructed center stage bounds between Top Instrument Strip (58px),
 * Left Telemetry Rail (~336px), and Right Track Ledger (~368px).
 */
export function computeStageBounds(width: number, height: number, out: StageBounds): StageBounds {
  const narrow = width < 960;
  const left = narrow ? 24 : Math.min(width * 0.268, 352);
  const right = width - (narrow ? 24 : Math.min(width * 0.292, 384));
  const top = Math.min(78, Math.max(62, height * 0.072));
  const bottom = height - Math.min(54, Math.max(36, height * 0.05));
  out.left = left;
  out.right = Math.max(left + 180, right);
  out.top = top;
  out.bottom = Math.max(top + 180, bottom);
  out.width = out.right - out.left;
  out.height = out.bottom - out.top;
  out.cx = (out.left + out.right) * 0.5;
  out.cy = (out.top + out.bottom) * 0.5;
  return out;
}

export function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Resamples beatmap NPS bins into a smooth normalized [0..1] profile with
 * crisp alpine peaks. Generates a musical fallback curve when bins are empty.
 */
export function fillDensityProfile(
  song: SceneSongData | null,
  out: Float32Array,
  seedOffset = 0,
): { peakU: number; secondU: number; peakNps: number } {
  const n = out.length;
  const seed = songSeed(song) + seedOffset * 97;
  const raw = song?.npsBins;
  const hasBins = Boolean(raw && raw.length >= 4);

  let maxRaw = 0;
  if (hasBins && raw) {
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] > maxRaw) maxRaw = raw[i];
    }
  }
  const peakNps = Math.max(song?.peakNps ?? 0, maxRaw, 4.5);

  if (hasBins && raw && maxRaw > 0.05) {
    const m = raw.length;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const pos = u * (m - 1);
      const idx = Math.floor(pos);
      const f = pos - idx;
      const p0 = raw[Math.max(0, idx - 1)];
      const p1 = raw[idx];
      const p2 = raw[Math.min(m - 1, idx + 1)];
      const p3 = raw[Math.min(m - 1, idx + 2)];
      // Catmull-Rom spline interpolation clamped to non-negative
      const t2 = f * f;
      const t3 = t2 * f;
      const interp =
        0.5 *
        (2 * p1 +
          (-p0 + p2) * f +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
          (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      const norm = clamp(interp / maxRaw, 0, 1.05);
      // Taper gently at very outer edges so range rises organically out of darkness
      const edge = smoothstep(0, 0.04, u) * smoothstep(1, 0.96, u);
      const crag = (fbm2(u * 14 + (seed % 97), seedOffset * 3.1) - 0.48) * 0.14;
      out[i] = clamp(Math.pow(norm, 0.92) * edge + crag * norm * edge, 0.01, 1);
    }
  } else {
    // Rich deterministic alpine fallback from song metadata when bins unavailable
    const p1 = 0.34 + ((seed % 19) / 100);
    const p2 = 0.62 + (((seed >> 4) % 16) / 100);
    const p3 = 0.49 + (((seed >> 8) % 12) / 100);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const g1 = Math.exp(-Math.pow((u - p1) / 0.11, 2)) * 0.78;
      const g2 = Math.exp(-Math.pow((u - p2) / 0.13, 2)) * 0.98;
      const g3 = Math.exp(-Math.pow((u - p3) / 0.08, 2)) * 0.85;
      const base = 0.14 + 0.12 * Math.sin(u * Math.PI);
      const crag = fbm2(u * 12 + (seed % 53), 1.7 + seedOffset) * 0.22;
      const edge = smoothstep(0, 0.06, u) * smoothstep(1, 0.94, u);
      out[i] = clamp((base + g1 + g2 + g3 + crag) * edge, 0.01, 1);
    }
  }

  // Locate primary summit & a well-separated secondary summit inside safe central span
  const loIdx = Math.floor(n * 0.16);
  const hiIdx = Math.floor(n * 0.84);
  let bestI = Math.floor(n * 0.5);
  let bestV = -1;
  for (let i = loIdx; i <= hiIdx; i++) {
    if (out[i] > bestV) {
      bestV = out[i];
      bestI = i;
    }
  }
  const peakU =
    song && song.durationMs > 0 && song.peakTimeMs > 0
      ? clamp(song.peakTimeMs / song.durationMs, 0.16, 0.84)
      : bestI / (n - 1);

  let secI = bestI;
  let secV = -1;
  const minSep = Math.floor(n * 0.22);
  for (let i = loIdx; i <= hiIdx; i++) {
    if (Math.abs(i - bestI) < minSep) continue;
    if (out[i] > secV) {
      secV = out[i];
      secI = i;
    }
  }
  return { peakU, secondU: secI / (n - 1), peakNps };
}

export interface BeatState {
  phase: number;
  pulse: number;
  beatNum: number;
}

/** Computes crisp BPM-locked beat pulse (0..1) + phase (0..1) into `out` (zero GC). */
export function writeBeatPulse(
  timeSec: number,
  bpm: number,
  bass: number,
  out: BeatState,
): BeatState {
  const safeBpm = clamp(bpm || 128, 60, 260);
  const beatPos = timeSec * (safeBpm / 60);
  const beatNum = Math.floor(beatPos);
  const phase = beatPos - beatNum;
  const synthetic = Math.exp(-phase * 5.2);
  out.phase = phase;
  out.beatNum = beatNum;
  out.pulse = clamp(Math.max(synthetic * 0.65, bass * 1.15), 0, 1);
  return out;
}
