import type { SceneCallout, SceneFrameState, SceneRenderer, SceneSongData } from './sceneTypes';
import {
  type BeatState,
  TAU,
  clamp,
  createSeededRng,
  fbm2,
  fillDensityProfile,
  formatClockMs,
  songSeed,
  writeBeatPulse,
} from './sceneMath';
import { drawEquatorialSpikesAndDial, drawOrbitDraftingGrid, drawOrbitGraticule } from './orbitDial';

const SPHERE_PTS = 5200;
const EQ_SPIKES = 120;
const PT_BUCKETS = 4;
const PT_FILLS = [
  'rgba(170,188,208,0.14)',
  'rgba(202,214,228,0.50)',
  'rgba(234,240,246,0.84)',
  '#ffffff',
] as const;
const PT_SIZES = [1.0, 1.25, 1.55, 1.9] as const;

export function createOrbitScene(): SceneRenderer {
  const sx = new Float32Array(SPHERE_PTS);
  const sy = new Float32Array(SPHERE_PTS);
  const sz = new Float32Array(SPHERE_PTS);
  const sLat = new Float32Array(SPHERE_PTS);
  const sLon = new Float32Array(SPHERE_PTS);
  const sDensity = new Float32Array(SPHERE_PTS);

  const bx = Array.from({ length: PT_BUCKETS }, () => new Float32Array(SPHERE_PTS));
  const by = Array.from({ length: PT_BUCKETS }, () => new Float32Array(SPHERE_PTS));
  const bCount = new Int32Array(PT_BUCKETS);

  const eqTarget = new Float32Array(EQ_SPIKES);
  const eqCur = new Float32Array(EQ_SPIKES);
  const eqRel = new Float32Array(EQ_SPIKES); // normalized 0..1 per-track dynamic range
  const beat: BeatState = { phase: 0, pulse: 0, beatNum: 0 };

  const rng = createSeededRng(81023);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < SPHERE_PTS; i++) {
    const y = 1 - (i / (SPHERE_PTS - 1)) * 2;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i + (rng() - 0.5) * 0.03;
    sx[i] = Math.cos(theta) * rad;
    sy[i] = y;
    sz[i] = Math.sin(theta) * rad;
    sLat[i] = Math.asin(clamp(y, -1, 1));
    sLon[i] = ((theta % TAU) + TAU) % TAU;
  }

  let song: SceneSongData | null = null;
  let peakU = 0.52;
  let peakNps = 10.0;
  let hasInit = false;
  let haloGrad: CanvasGradient | null = null;
  let haloKey = '';
  let lastNowSec = -1;
  let nowLabel = 'NOW 0:00';

  const callouts: SceneCallout[] = [
    { id: 'orbit-now', x: 0, y: 0, label: 'NOW 0:00', variant: 'inverted', align: 'center', accent: 'bone', visible: false },
    { id: 'orbit-peak', x: 0, y: 0, label: 'PEAK 10.0 NPS', variant: 'inverted', align: 'center', accent: 'ember', visible: false },
    { id: 'orbit-bpm', x: 0, y: 0, label: '128 BPM · 4K', variant: 'subtle', align: 'center', accent: 'cyan', visible: false },
  ];

  function rebuildSong(next: SceneSongData | null): void {
    song = next;
    const info = fillDensityProfile(next, eqTarget, 3);
    peakU = info.peakU;
    peakNps = info.peakNps;
    if (!hasInit) {
      eqCur.set(eqTarget);
      hasInit = true;
    }

    // Sculpt bold high-contrast rhythmic harmonic continents + crisp shoreline edges
    const seed = (songSeed(next) % 4096) * 0.013;
    for (let i = 0; i < SPHERE_PTS; i++) {
      const lonNorm = sLon[i] / TAU;
      const latNorm = (sLat[i] + Math.PI * 0.5) / Math.PI;
      const eqIdx = clamp(Math.floor(lonNorm * (EQ_SPIKES - 1)), 0, EQ_SPIKES - 1);
      const macro = fbm2(lonNorm * 4.2 + seed, latNorm * 3.4 + seed * 0.7);
      const micro = fbm2(lonNorm * 11.5 - seed * 0.4, latNorm * 9.0 + seed);
      const bandBoost = Math.exp(-Math.pow((Math.abs(sLat[i]) - 0.34) / 0.38, 2)) * 0.22;
      const ridge = macro * 0.72 + micro * 0.20 + eqTarget[eqIdx] * 0.24 + bandBoost;
      if (ridge > 0.56) {
        // Bright shoreline rim right at continent edge (0.56..0.63) + dense interior stipple
        const coast = ridge < 0.63 ? 1.0 : clamp(0.45 + (ridge - 0.63) * 1.9, 0.45, 0.96);
        sDensity[i] = coast;
      } else {
        sDensity[i] = 0;
      }
    }

    const bpm = Math.round(next?.bpm ?? 128);
    callouts[1].label = `PEAK ${peakNps.toFixed(1)} NPS`;
    callouts[2].label = `${bpm} BPM · ${next?.mode === 'std' ? 'STD' : '4K'}`;
    lastNowSec = -1;
  }

  rebuildSong(null);

  return {
    id: 'orbit',
    setSong: rebuildSong,
    resize() { haloKey = ''; },
    render(ctx, frame: SceneFrameState) {
      const { width, height, bounds, timeSec, dt, reduceMotion, audio } = frame;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      const t = reduceMotion ? 0 : timeSec;
      const bpm = song?.bpm ?? 128;
      writeBeatPulse(t, bpm, audio.bass, beat);

      const morph = reduceMotion ? 1 : clamp(dt * 7.5, 0.05, 0.35);
      let minD = 1;
      let maxD = 0;
      for (let i = 0; i < EQ_SPIKES; i++) {
        const v = eqCur[i] + (eqTarget[i] - eqCur[i]) * morph;
        eqCur[i] = v;
        if (v < minD) minD = v;
        if (v > maxD) maxD = v;
      }
      const spanD = Math.max(0.08, maxD - minD);
      for (let i = 0; i < EQ_SPIKES; i++) {
        eqRel[i] = clamp((eqCur[i] - minD) / spanD, 0, 1);
      }

      const cx = bounds.cx;
      const cy = bounds.cy;
      const R = clamp(Math.min(bounds.width * 0.305, bounds.height * 0.34), 108, 300);

      drawOrbitDraftingGrid(ctx, width, height, cx, cy, R);

      const nextHaloKey = `${Math.round(cx)}:${Math.round(cy)}:${Math.round(R)}`;
      if (haloKey !== nextHaloKey) {
        haloKey = nextHaloKey;
        haloGrad = ctx.createRadialGradient(cx, cy, R * 0.58, cx, cy, R * 1.12);
        haloGrad.addColorStop(0, 'rgba(12,18,24,0.34)');
        haloGrad.addColorStop(0.76, 'rgba(244,244,242,0.13)');
        haloGrad.addColorStop(0.90, 'rgba(244,244,242,0.06)');
        haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
      }
      if (haloGrad) {
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.12, 0, TAU);
        ctx.fill();
      }

      // Crisp luminous Fresnel limb rim
      ctx.strokeStyle = 'rgba(244,244,242,0.36)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.stroke();

      const yaw = reduceMotion ? 0.45 : 0.45 + t * (0.14 + (bpm - 100) * 0.0005);
      const tilt = 0.35 + (reduceMotion ? 0 : beat.pulse * 0.018);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      drawOrbitGraticule(ctx, cx, cy, R, cosY, sinY, cosT, sinT);

      bCount.fill(0);
      for (let i = 0; i < SPHERE_PTS; i++) {
        const dens = sDensity[i];
        if (dens <= 0 && (i & 7) !== 0) continue;
        const xr = sx[i] * cosY + sz[i] * sinY;
        const zr = -sx[i] * sinY + sz[i] * cosY;
        const yt = sy[i] * cosT - zr * sinT;
        const zt = sy[i] * sinT + zr * cosT;
        let bucket: number;
        if (zt <= 0) {
          if (dens <= 0.4) continue;
          bucket = 0;
        } else {
          // Bright crisp front hemisphere with limb boost
          const limb = 1 - Math.sqrt(Math.max(0, 1 - zt * zt)) * 0.15;
          const lit = (dens > 0 ? 0.56 + dens * 0.52 : 0.28) * (0.38 + 0.62 * zt) * limb;
          bucket = clamp(Math.floor(lit * 3.85), 1, 3);
        }
        const idx = bCount[bucket]++;
        bx[bucket][idx] = cx + xr * R;
        by[bucket][idx] = cy - yt * R;
      }

      for (let b = 0; b < PT_BUCKETS; b++) {
        const count = bCount[b];
        if (count === 0) continue;
        const szPt = PT_SIZES[b];
        const pxArr = bx[b];
        const pyArr = by[b];
        ctx.fillStyle = PT_FILLS[b];
        ctx.beginPath();
        for (let k = 0; k < count; k++) ctx.rect(pxArr[k], pyArr[k], szPt, szPt);
        ctx.fill();
      }

      // Luminous 3D equatorial density belt (normalized emerald -> cyan -> ember -> coral)
      for (let i = 0; i < EQ_SPIKES; i++) {
        const a = (i / EQ_SPIKES) * TAU;
        const rel = eqRel[i];
        const xr = Math.cos(a) * cosY + Math.sin(a) * sinY;
        const zr = -Math.cos(a) * sinY + Math.sin(a) * cosY;
        const yt = -zr * sinT;
        const zt = zr * cosT;
        const px = cx + xr * R;
        const py = cy - yt * R;
        const col = rel > 0.84 ? '#f0505b' : rel > 0.62 ? '#ff6a2b' : rel > 0.34 ? '#38bdf8' : '#37b87c';
        ctx.globalAlpha = zt >= 0 ? 0.62 + 0.38 * zt : 0.16;
        ctx.fillStyle = col;
        const dotR = zt >= 0 ? 1.8 + rel * 1.9 : 1.0;
        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, TAU);
        ctx.fill();
        if (zt > 0.1 && rel > 0.55) {
          ctx.globalAlpha = 0.24 * zt;
          ctx.beginPath();
          ctx.arc(px, py, dotR * 2.4, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      const durMs = song?.durationMs || 150000;
      const durSec = Math.max(10, durMs / 1000);
      const playU = audio.playing ? clamp((audio.timeSec % durSec) / durSec, 0, 1) : reduceMotion ? 0.14 : (t * 0.042) % 1;
      const wholeSec = Math.floor(playU * durSec);
      if (wholeSec !== lastNowSec) {
        lastNowSec = wholeSec;
        nowLabel = `NOW ${formatClockMs(wholeSec * 1000)}`;
      }

      drawEquatorialSpikesAndDial(ctx, eqRel, cx, cy, R, playU, peakU, beat.pulse, audio.bass, bounds, callouts, nowLabel);
    },
    getCallouts() { return callouts; },
    dispose() { haloGrad = null; },
  };
}
