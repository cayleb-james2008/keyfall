import type { SceneCallout, SceneFrameState, SceneRenderer, SceneSongData } from './sceneTypes';
import {
  type BeatState,
  TAU,
  clamp,
  createSeededRng,
  fillDensityProfile,
  writeBeatPulse,
} from './sceneMath';
import { createGlowSprite, stampGlow } from './sceneSprites';
import {
  type CoilDrawParams,
  createCoreOrbSprite,
  drawSynapseCoreAndCoil,
  drawSynapseFilaments,
} from './synapseCoil';

const WAVE_SAMPLES = 44;
const COIL_FIBERS = 18;
const CORONA_HAIRS = 76;
const DUST_COUNT = 44;

const LANE_KEYS = ['D', 'F', 'J', 'K'] as const;
const LANE_STROKES = ['#38bdf8', '#dce8f5', '#37b87c', '#f0505b'] as const;
const LANE_AURORA = [
  'rgba(56,189,248,0.16)',
  'rgba(220,232,245,0.12)',
  'rgba(55,184,124,0.16)',
  'rgba(240,80,91,0.16)',
] as const;
const NODE_NAMES = ['TIMING', 'STREAMS', 'HOLDS', 'FLOW'] as const;
const MONO_FONT = '10px "Share Tech Mono", ui-monospace, monospace';

export function createSynapseScene(): SceneRenderer {
  const densityTarget = new Float32Array(WAVE_SAMPLES);
  const densityCur = new Float32Array(WAVE_SAMPLES);
  const dustX = new Float32Array(DUST_COUNT);
  const dustY = new Float32Array(DUST_COUNT);
  const dustV = new Float32Array(DUST_COUNT);
  const hairSeed = new Float32Array(CORONA_HAIRS);
  const fiberAngle = new Float32Array(COIL_FIBERS);
  const fiberTwist = new Float32Array(COIL_FIBERS);
  const fiberSeed = new Float32Array(COIL_FIBERS);

  const laneY = new Float32Array(4);
  const nodeX = new Float32Array(4);
  const nodeY = new Float32Array(4);
  const waveX = new Float32Array(WAVE_SAMPLES);
  const waveY = new Float32Array(WAVE_SAMPLES);
  const beat: BeatState = { phase: 0, pulse: 0, beatNum: 0 };

  const rng = createSeededRng(99371);
  for (let i = 0; i < DUST_COUNT; i++) {
    dustX[i] = rng();
    dustY[i] = rng();
    dustV[i] = 0.004 + rng() * 0.01;
  }
  for (let i = 0; i < CORONA_HAIRS; i++) hairSeed[i] = rng();
  for (let i = 0; i < COIL_FIBERS; i++) {
    fiberAngle[i] = (i / COIL_FIBERS) * TAU + (rng() - 0.5) * 0.08;
    fiberTwist[i] = i % 3 === 0 ? -0.95 : 0.72;
    fiberSeed[i] = rng();
  }

  // Pre-rendered radial glow sprites (zero CanvasGradient allocation in render loop)
  const laneSprites = [
    createGlowSprite('#ffffff', 'rgba(56,189,248,0.68)', 'rgba(56,189,248,0.16)'),
    createGlowSprite('#ffffff', 'rgba(220,232,245,0.62)', 'rgba(220,232,245,0.14)'),
    createGlowSprite('#ffffff', 'rgba(55,184,124,0.68)', 'rgba(55,184,124,0.16)'),
    createGlowSprite('#ffffff', 'rgba(240,80,91,0.68)', 'rgba(240,80,91,0.16)'),
  ];
  const nodeSprite = createGlowSprite('#ffffff', 'rgba(130,238,232,0.70)', 'rgba(56,189,248,0.16)');
  const sparkSprite = createGlowSprite('#ffffff', 'rgba(160,235,255,0.72)', 'rgba(84,200,238,0.14)');
  const warmSparkSprite = createGlowSprite('#ffffff', 'rgba(255,196,138,0.76)', 'rgba(255,106,43,0.16)');
  const coreHaloSprite = createGlowSprite('rgba(166,184,255,0.44)', 'rgba(92,126,255,0.22)', 'rgba(56,189,248,0.08)', 128);
  const orbSprite = createCoreOrbSprite(96);

  const coilParams: CoilDrawParams = {
    coreX: 0,
    cy: 0,
    coreR: 28,
    coilX0: 0,
    coilX1: 0,
    t: 0,
    bpm: 128,
    pulse: 0,
    bass: 0,
    mid: 0,
    reduceMotion: false,
    bounds: { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, cx: 0, cy: 0 },
    hairSeed,
    fiberAngle,
    fiberTwist,
    fiberSeed,
    sparkSprite,
    orbSprite,
    coreHaloSprite,
  };

  let song: SceneSongData | null = null;
  let hasInit = false;
  let mistGrad: CanvasGradient | null = null;
  let mistKey = '';

  const callouts: SceneCallout[] = [
    { id: 'syn-n0', x: 0, y: 0, label: NODE_NAMES[0], sublabel: '128 BPM', variant: 'node', align: 'center', accent: 'cyan', visible: false },
    { id: 'syn-n1', x: 0, y: 0, label: NODE_NAMES[1], sublabel: '10.0 NPS', variant: 'node', align: 'center', accent: 'ember', visible: false },
    { id: 'syn-n2', x: 0, y: 0, label: NODE_NAMES[2], sublabel: '0% LN', variant: 'node', align: 'center', accent: 'emerald', visible: false },
    { id: 'syn-n3', x: 0, y: 0, label: NODE_NAMES[3], sublabel: 'SYNC', variant: 'node', align: 'center', accent: 'bone', visible: false },
  ];

  function rebuildSong(next: SceneSongData | null): void {
    song = next;
    const info = fillDensityProfile(next, densityTarget, 7);
    if (!hasInit) {
      densityCur.set(densityTarget);
      hasInit = true;
    }
    const bpm = Math.round(next?.bpm ?? 128);
    const lnPct = Math.round(next?.lnPercent ?? 0);
    const star = next?.starRating ?? 0;
    callouts[0].sublabel = `${bpm} BPM`;
    callouts[1].sublabel = `${info.peakNps.toFixed(1)} NPS`;
    callouts[2].sublabel = `${lnPct}% LN`;
    callouts[3].sublabel = star > 0 ? `${star.toFixed(2)}★` : 'SYNC';
  }

  rebuildSong(null);

  return {
    id: 'synapse',
    setSong: rebuildSong,
    resize() {
      mistKey = '';
    },
    render(ctx, frame: SceneFrameState) {
      const { width, height, bounds, timeSec, dt, reduceMotion, audio } = frame;
      ctx.fillStyle = '#010204';
      ctx.fillRect(0, 0, width, height);

      const t = reduceMotion ? 0 : timeSec;
      const bpm = song?.bpm ?? 128;
      writeBeatPulse(t, bpm, audio.bass, beat);

      const morph = reduceMotion ? 1 : clamp(dt * 7.5, 0.05, 0.35);
      for (let i = 0; i < WAVE_SAMPLES; i++) {
        densityCur[i] += (densityTarget[i] - densityCur[i]) * morph;
      }

      const stageL = bounds.left;
      const stageW = bounds.width;
      const stageH = bounds.height;
      const cy = bounds.cy;

      const waveLeft = stageL + stageW * 0.045;
      const waveRight = stageL + stageW * 0.255;
      const nodeBaseX = stageL + stageW * 0.43;
      const coreX = stageL + stageW * 0.59;
      const coreR = clamp(Math.min(stageW * 0.042, stageH * 0.064), 19, 36);
      const coilX0 = coreX + coreR * 2.05;
      const coilX1 = bounds.right - stageW * 0.045;

      const nextMistKey = `${Math.round(coreX)}:${Math.round(cy)}:${Math.round(stageW)}`;
      if (mistKey !== nextMistKey) {
        mistKey = nextMistKey;
        mistGrad = ctx.createRadialGradient(coreX, cy, coreR * 0.4, coreX, cy, stageW * 0.42);
        mistGrad.addColorStop(0, 'rgba(56,120,165,0.12)');
        mistGrad.addColorStop(0.45, 'rgba(26,56,78,0.06)');
        mistGrad.addColorStop(1, 'rgba(0,0,0,0)');
      }
      if (mistGrad) {
        ctx.fillStyle = mistGrad;
        ctx.fillRect(bounds.left, bounds.top, stageW, stageH);
      }

      ctx.fillStyle = 'rgba(180,210,230,0.18)';
      ctx.beginPath();
      for (let i = 0; i < DUST_COUNT; i++) {
        const mx = stageL + ((dustX[i] + t * dustV[i]) % 1) * stageW;
        const my = bounds.top + dustY[i] * stageH;
        ctx.rect(mx, my, 1.2, 1.2);
      }
      ctx.fill();

      const spanY = Math.min(stageH * 0.62, 460);
      for (let i = 0; i < 4; i++) {
        const f = i / 3 - 0.5;
        laneY[i] = cy + f * spanY;
        nodeY[i] = cy + f * spanY * 0.84;
        nodeX[i] = nodeBaseX + Math.cos(f * Math.PI) * (stageW * 0.032);
      }

      const weights = song?.laneWeights ?? [0.95, 1.04, 1.0, 0.96];
      const waveAmp = clamp(stageH * 0.032, 10, 24);
      const waveSpanX = Math.max(40, waveRight - waveLeft);

      // 1. Left-center: 4 live glowing lane waveform traces (D, F, J, K)
      ctx.font = MONO_FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let l = 0; l < 4; l++) {
        const yBase = laneY[l];
        const fftBand = l === 0 ? audio.bass : l === 1 ? audio.mid : l === 2 ? (audio.mid + audio.high) * 0.5 : audio.high;
        const energy = 0.55 + fftBand * 0.95 + beat.pulse * 0.35;

        for (let s = 0; s < WAVE_SAMPLES; s++) {
          const u = s / (WAVE_SAMPLES - 1);
          const binVal = audio.playing ? audio.bins[clamp(l * 10 + (s >> 1), 0, 127)] / 255 : 0;
          const d = densityCur[s] * weights[l];
          const ripple =
            Math.sin(u * 15 - t * (3.2 + l * 0.45) + l * 1.7) * 0.45 +
            Math.cos(u * 29 + t * 2.1 - l * 2.3) * 0.25;
          const amp = (d * 0.72 + binVal * 0.6 + 0.16) * energy * waveAmp * (0.25 + 0.75 * Math.sin(u * Math.PI));
          waveX[s] = waveLeft + u * waveSpanX;
          waveY[s] = yBase - ripple * amp;
        }

        ctx.fillStyle = LANE_AURORA[l];
        ctx.beginPath();
        ctx.moveTo(waveX[0], yBase + waveAmp * 0.85);
        for (let s = 0; s < WAVE_SAMPLES; s++) ctx.lineTo(waveX[s], waveY[s]);
        ctx.lineTo(waveX[WAVE_SAMPLES - 1], yBase + waveAmp * 0.85);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = LANE_STROKES[l];
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let s = 0; s < WAVE_SAMPLES; s++) {
          if (s === 0) ctx.moveTo(waveX[s], waveY[s]);
          else ctx.lineTo(waveX[s], waveY[s]);
        }
        ctx.stroke();

        ctx.fillStyle = 'rgba(244,244,242,0.78)';
        ctx.fillText(LANE_KEYS[l], waveLeft - 8, yBase);
        stampGlow(ctx, laneSprites[l], LANE_STROKES[l], waveX[WAVE_SAMPLES - 1], waveY[WAVE_SAMPLES - 1], 13);
      }

      // 2. Center: Luminous Bezier filament splines + 4 semantic nodes + Core & Coil
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const flowSpeed = clamp(bpm / 145, 0.55, 1.65) * 0.34;
      drawSynapseFilaments(
        ctx,
        waveRight,
        laneY,
        nodeX,
        nodeY,
        coreX,
        cy,
        t,
        flowSpeed,
        beat.pulse,
        reduceMotion,
        sparkSprite,
        warmSparkSprite,
        nodeSprite,
        callouts,
      );

      coilParams.coreX = coreX;
      coilParams.cy = cy;
      coilParams.coreR = coreR;
      coilParams.coilX0 = coilX0;
      coilParams.coilX1 = coilX1;
      coilParams.t = t;
      coilParams.bpm = bpm;
      coilParams.pulse = beat.pulse;
      coilParams.bass = audio.bass;
      coilParams.mid = audio.mid;
      coilParams.reduceMotion = reduceMotion;
      coilParams.bounds = bounds;
      drawSynapseCoreAndCoil(ctx, coilParams);
      ctx.restore();
    },
    getCallouts() {
      return callouts;
    },
    dispose() {
      mistGrad = null;
    },
  };
}
