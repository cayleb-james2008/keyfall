import type { SceneCallout, SceneFrameState, SceneRenderer, SceneSongData } from './sceneTypes';
import {
  type BeatState,
  clamp,
  createSeededRng,
  fbm2,
  fillDensityProfile,
  formatClockMs,
  lerp,
  smoothstep,
  songSeed,
  writeBeatPulse,
} from './sceneMath';
import { createGlowSprite, stampGlow } from './sceneSprites';
import {
  createTopoTextCache,
  drawAltitudeRuleLabels,
  drawAltitudeRuleLines,
  drawBaseRuler,
  drawBeatCadenceCluster,
  drawSummitDropHairlines,
  sculptCompanionRidges,
  seedTopoStipple,
  updateTopoTextCache,
} from './topographyOverlay';

// 6 staggered depth ridges back-to-front: rear alpine peaks rise cleanly above foreground ridges!
// r=5 (K rear peaks), r=4 (J rear-mid), r=3 (Total Density Hero Massif), r=2 (F mid), r=1 (D front-mid), r=0 (Bass Foothills)
const RIDGES = 6;
const HERO_RIDGE = 3;
const COLS = 180;
const PTS_PER_RIDGE = 3800;
const BUCKETS = 7;

const BUCKET_FILLS = [
  'rgba(142,158,176,0.28)',
  'rgba(182,196,212,0.46)',
  'rgba(214,224,235,0.68)',
  'rgba(238,242,247,0.86)',
  'rgba(248,248,246,0.97)',
  '#ffffff',
  'rgba(255,106,43,0.95)',
] as const;
const BUCKET_SIZES = [1.0, 1.15, 1.32, 1.5, 1.75, 2.05, 2.0] as const;
// Progressively taller & deeper from front (r=0) to back (r=5) so ALL 6 overlapping ranges show clearly
const RIDGE_SCALES = [0.34, 0.56, 0.72, 1.0, 0.90, 0.94] as const;
const RIDGE_HORIZON = [0.0, 0.14, 0.30, 0.48, 0.72, 0.96] as const;
const RIDGE_SHIFTS = [0, -14, 15, 0, -20, 22] as const;

export function createTopographyScene(): SceneRenderer {
  const targetProfiles = Array.from({ length: RIDGES }, () => new Float32Array(COLS));
  const curProfiles = Array.from({ length: RIDGES }, () => new Float32Array(COLS));
  const crestX = new Float32Array(COLS);
  const crestY = new Float32Array(COLS);
  const crestSlope = new Float32Array(COLS);

  const ptU = new Float32Array(RIDGES * PTS_PER_RIDGE);
  const ptDepth = new Float32Array(RIDGES * PTS_PER_RIDGE);
  const ptCrag = new Float32Array(RIDGES * PTS_PER_RIDGE);
  const ptThresh = new Float32Array(RIDGES * PTS_PER_RIDGE);
  const ptTwinkle = new Float32Array(RIDGES * PTS_PER_RIDGE);
  seedTopoStipple(RIDGES, PTS_PER_RIDGE, createSeededRng(40917), fbm2, ptU, ptDepth, ptCrag, ptThresh, ptTwinkle);

  const bx = Array.from({ length: BUCKETS }, () => new Float32Array(PTS_PER_RIDGE + COLS * 3));
  const by = Array.from({ length: BUCKETS }, () => new Float32Array(PTS_PER_RIDGE + COLS * 3));
  const bCount = new Int32Array(BUCKETS);
  const beat: BeatState = { phase: 0, pulse: 0, beatNum: 0 };
  const textCache = createTopoTextCache();
  const emberSprite = createGlowSprite(
    'rgba(255,236,216,0.98)',
    'rgba(255,106,43,0.88)',
    'rgba(255,106,43,0.22)',
  );

  let song: SceneSongData | null = null;
  let peakU = 0.54;
  let secondU = 0.3;
  let peakNps = 10.0;
  let hasInit = false;
  let gradW = -1;
  let leftFadeGrad: CanvasGradient | null = null;
  let rightFadeGrad: CanvasGradient | null = null;
  let heroPeakX = 0;
  let heroPeakY = 0;
  let secPeakX = 0;
  let secPeakY = 0;

  const callouts: SceneCallout[] = [
    { id: 'topo-peak-1', x: 0, y: 0, label: '', sublabel: '', variant: 'summit', align: 'center', accent: 'ember', visible: false },
    { id: 'topo-peak-2', x: 0, y: 0, label: '', sublabel: '', variant: 'summit', align: 'center', accent: 'bone', visible: false },
  ];

  function rebuildProfiles(next: SceneSongData | null): void {
    song = next;
    const info = fillDensityProfile(next, targetProfiles[HERO_RIDGE], 0);
    peakU = info.peakU;
    secondU = info.secondU;
    peakNps = info.peakNps;
    const weights = next?.laneWeights ?? [0.95, 1.05, 1.02, 0.92];
    const seed = songSeed(next) % 1000;
    const durMs = next?.durationMs || 150000;

    sculptCompanionRidges(targetProfiles, HERO_RIDGE, RIDGE_SHIFTS, weights, seed);

    if (!hasInit) {
      for (let r = 0; r < RIDGES; r++) curProfiles[r].set(targetProfiles[r]);
      hasInit = true;
    }

    updateTopoTextCache(textCache, durMs, next?.bpm ?? 128, peakNps);
    callouts[0].label = `PEAK ${formatClockMs(peakU * durMs)}`;
    callouts[0].sublabel = `${peakNps.toFixed(1)} NPS · ${next?.mode === 'std' ? 'STD' : '4K'}`;
    const secCol = clamp(Math.round(secondU * (COLS - 1)), 1, COLS - 2);
    callouts[1].label = `SURGE ${formatClockMs(secondU * durMs)}`;
    callouts[1].sublabel = `${(peakNps * clamp(targetProfiles[HERO_RIDGE][secCol], 0.35, 0.96)).toFixed(1)} NPS`;
  }

  rebuildProfiles(null);

  return {
    id: 'topography',
    setSong: rebuildProfiles,
    resize() { gradW = -1; },
    render(ctx, frame: SceneFrameState) {
      const { width, height, bounds, timeSec, dt, reduceMotion, audio } = frame;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      if (gradW !== width) {
        gradW = width;
        leftFadeGrad = ctx.createLinearGradient(bounds.left - 44, 0, bounds.left + 44, 0);
        leftFadeGrad.addColorStop(0, '#000000');
        leftFadeGrad.addColorStop(1, 'rgba(0,0,0,0)');
        rightFadeGrad = ctx.createLinearGradient(bounds.right - 36, 0, bounds.right + 44, 0);
        rightFadeGrad.addColorStop(0, 'rgba(0,0,0,0)');
        rightFadeGrad.addColorStop(1, '#000000');
      }

      const t = reduceMotion ? 0 : timeSec;
      writeBeatPulse(t, song?.bpm ?? 128, audio.bass, beat);

      const morph = reduceMotion ? 1 : clamp(dt * 7.5, 0.05, 0.35);
      for (let r = 0; r < RIDGES; r++) {
        const cur = curProfiles[r];
        const tgt = targetProfiles[r];
        for (let c = 0; c < COLS; c++) cur[c] += (tgt[c] - cur[c]) * morph;
      }

      const frontBaseY = bounds.bottom - 52;
      const horizonSpan = Math.min(126, bounds.height * 0.165);
      const maxLift = clamp(bounds.height * 0.49, 165, 420);
      const durSec = Math.max(10, (song?.durationMs ?? 150000) / 1000);
      const playU = audio.playing ? clamp((audio.timeSec % durSec) / durSec, 0.02, 0.98) : reduceMotion ? peakU : (t * 0.055) % 1;
      const rangeLeft = bounds.left - Math.min(80, width * 0.048);
      const rangeRight = bounds.right + Math.min(64, width * 0.038);
      const rangeW = rangeRight - rangeLeft;

      // Sky-level NPS dotted altitude lines behind peaks
      const ruleBaseY = frontBaseY - horizonSpan * RIDGE_HORIZON[HERO_RIDGE];
      drawAltitudeRuleLines(ctx, textCache, bounds, ruleBaseY, maxLift * 0.96);

      let playBeadX = bounds.cx;
      let playBeadY = frontBaseY;
      const peakCol = clamp(Math.round(peakU * (COLS - 1)), 1, COLS - 2);
      const secCol = clamp(Math.round(secondU * (COLS - 1)), 1, COLS - 2);

      for (let r = RIDGES - 1; r >= 0; r--) {
        const depthNorm = r / (RIDGES - 1);
        const persp = 1 / (1 + depthNorm * 0.22);
        const ridgeBaseY = frontBaseY - RIDGE_HORIZON[r] * horizonSpan;
        const ridgeLift = maxLift * RIDGE_SCALES[r] * persp;
        const leftInset = (1 - persp) * rangeW * 0.36;
        const rLeft = rangeLeft + leftInset;
        const rW = rangeW - leftInset * 2;
        const cur = curProfiles[r];
        const bassLift = r === 0 ? 1 + beat.pulse * 0.26 + audio.bass * 0.28 : r === HERO_RIDGE ? 1 + beat.pulse * 0.06 : 1 + beat.pulse * 0.03;

        for (let c = 0; c < COLS; c++) {
          const u = c / (COLS - 1);
          const breath = reduceMotion ? 0 : Math.sin(u * 13 - t * (1.1 + r * 0.16) + r * 1.9) * (r === 0 ? 0.025 : 0.01);
          crestX[c] = rLeft + u * rW;
          crestY[c] = ridgeBaseY - Math.max(0.01, (cur[c] + breath) * bassLift) * ridgeLift;
        }
        for (let c = 0; c < COLS; c++) {
          crestSlope[c] = (crestY[c > 0 ? c - 1 : 0] - crestY[c < COLS - 1 ? c + 1 : COLS - 1]) / ((rW / COLS) * 2);
        }

        if (r === HERO_RIDGE) {
          heroPeakX = crestX[peakCol];
          heroPeakY = crestY[peakCol];
          secPeakX = crestX[secCol];
          secPeakY = crestY[secCol];
        } else if (r === 0) {
          const pCol = clamp(Math.round(playU * (COLS - 1)), 0, COLS - 1);
          playBeadX = crestX[pCol];
          playBeadY = crestY[pCol];
        }

        // Solid black mountain silhouette cleanly occludes distant ridges
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.moveTo(crestX[0], height);
        for (let c = 0; c < COLS; c++) ctx.lineTo(crestX[c], crestY[c]);
        ctx.lineTo(crestX[COLS - 1], height);
        ctx.closePath();
        ctx.fill();

        bCount.fill(0);
        const ridgeAlpha = r === 0 ? 1.0 : r === HERO_RIDGE ? 0.96 : lerp(0.90, 0.62, depthNorm);

        // Dense 3x sub-sampled crest contour dots
        for (let c = 0; c < COLS - 1; c++) {
          for (let sub = 0; sub < 3; sub++) {
            const frac = sub / 3;
            const x = crestX[c] + (crestX[c + 1] - crestX[c]) * frac;
            const edgeFade = smoothstep(bounds.left - 34, bounds.left + 44, x) * smoothstep(bounds.right + 34, bounds.right - 36, x);
            if (edgeFade <= 0.05) continue;
            const scanDist = (c + frac) / (COLS - 1) - playU;
            const onScan = Math.exp(-(scanDist * scanDist) / 0.0007);
            const bucket = onScan > 0.45 && r <= 1 ? 6 : r <= 1 || r === HERO_RIDGE ? (edgeFade > 0.65 ? 5 : 4) : clamp(Math.floor((ridgeAlpha * edgeFade + onScan * 0.35) * 5.2), 2, 4);
            const idx = bCount[bucket]++;
            bx[bucket][idx] = x;
            by[bucket][idx] = crestY[c] + (crestY[c + 1] - crestY[c]) * frac;
          }
        }

        // Full sculptural stippled mountain face shading (chiaroscuro alpine snow & crags)
        const base = r * PTS_PER_RIDGE;
        for (let i = 0; i < PTS_PER_RIDGE; i++) {
          const u = ptU[base + i];
          const colF = u * (COLS - 1);
          const c0 = colF | 0;
          const cf = colF - c0;
          const c1 = c0 < COLS - 1 ? c0 + 1 : c0;
          const x = crestX[c0] + (crestX[c1] - crestX[c0]) * cf;
          const edgeFade = smoothstep(bounds.left - 30, bounds.left + 52, x) * smoothstep(bounds.right + 30, bounds.right - 40, x);
          if (edgeFade <= 0.04) continue;
          const topY = crestY[c0] + (crestY[c1] - crestY[c0]) * cf;
          const tall = ridgeBaseY - topY;
          if (tall < 4) continue;

          const depth = ptDepth[base + i];
          const sunLit = clamp(0.62 + crestSlope[c0] * 0.62, 0.22, 1.35);
          const crag = ptCrag[base + i];
          const scanDist = u - playU;
          const scanGlow = Math.exp(-(scanDist * scanDist) / 0.0014) * (0.55 + beat.pulse * 0.7);
          const crestTerm = Math.exp(-depth * 3.9) * 0.92;
          const flankTerm = Math.exp(-depth * 1.42) * sunLit * (0.36 + 0.88 * crag) * 0.88;
          const lum = (crestTerm + flankTerm + scanGlow * 0.5) * ridgeAlpha * edgeFade;
          if (lum <= ptThresh[base + i] * 0.50) continue;

          const shimmer = reduceMotion ? 1 : 0.9 + 0.1 * Math.sin(t * 2.2 + ptTwinkle[base + i]);
          const bucket = scanGlow > 0.65 && depth < 0.25 && r <= 1 ? 6 : clamp(Math.floor(lum * shimmer * 4.8), 0, 5);
          const idx = bCount[bucket]++;
          bx[bucket][idx] = x;
          by[bucket][idx] = topY + depth * (tall + 34);
        }

        for (let b = 0; b < BUCKETS; b++) {
          const count = bCount[b];
          if (count === 0) continue;
          const sz = BUCKET_SIZES[b];
          const pxArr = bx[b];
          const pyArr = by[b];
          ctx.fillStyle = BUCKET_FILLS[b];
          ctx.beginPath();
          for (let k = 0; k < count; k++) ctx.rect(pxArr[k], pyArr[k], sz, sz);
          ctx.fill();
        }
      }

      if (leftFadeGrad) { ctx.fillStyle = leftFadeGrad; ctx.fillRect(0, 0, bounds.left + 44, height); }
      if (rightFadeGrad) { ctx.fillStyle = rightFadeGrad; ctx.fillRect(bounds.right - 36, 0, width - (bounds.right - 36), height); }

      drawAltitudeRuleLabels(ctx, textCache, bounds, ruleBaseY, maxLift * 0.96);
      stampGlow(ctx, emberSprite, '#ff6a2b', playBeadX, playBeadY, 10 + beat.pulse * 6);
      stampGlow(ctx, emberSprite, '#ff6a2b', heroPeakX, heroPeakY, 11 + beat.pulse * 6);
      drawBeatCadenceCluster(ctx, emberSprite, bounds, beat.beatNum, beat.pulse);
      drawBaseRuler(ctx, textCache, bounds.left + 12, bounds.right - 12, frontBaseY, playU);
      drawSummitDropHairlines(ctx, bounds, heroPeakX, heroPeakY, secPeakX, secPeakY, callouts);
    },
    getCallouts() { return callouts; },
    dispose() { leftFadeGrad = null; rightFadeGrad = null; },
  };
}
