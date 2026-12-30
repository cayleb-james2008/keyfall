import type { SceneCallout, StageBounds } from './sceneTypes';
import { TAU, clamp, smoothstep } from './sceneMath';

const DIAL_TICKS = 96;
const SWEEP_STEPS = 14;
const LANE_LATS = [-0.62, -0.22, 0.22, 0.62] as const;
const MONO_FONT = '10px "Share Tech Mono", ui-monospace, monospace';
const SWEEP_STYLES = Array.from(
  { length: SWEEP_STEPS },
  (_, s) => `rgba(244,244,242,${((1 - s / SWEEP_STEPS) * 0.36).toFixed(3)})`,
);

export function drawOrbitGraticule(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  cosY: number,
  sinY: number,
  cosT: number,
  sinT: number,
): void {
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(244,244,242,0.24)';
  for (let l = 0; l < LANE_LATS.length; l++) {
    const lat = LANE_LATS[l];
    const cyLat = Math.sin(lat);
    const crLat = Math.cos(lat);
    ctx.beginPath();
    let down = false;
    for (let s = 0; s <= 72; s++) {
      const a = (s / 72) * TAU;
      const x0 = Math.cos(a) * crLat;
      const z0 = Math.sin(a) * crLat;
      const xr = x0 * cosY + z0 * sinY;
      const zr = -x0 * sinY + z0 * cosY;
      const yt = cyLat * cosT - zr * sinT;
      const zt = cyLat * sinT + zr * cosT;
      if (zt >= -0.04) {
        if (!down) { ctx.moveTo(cx + xr * R, cy - yt * R); down = true; }
        else ctx.lineTo(cx + xr * R, cy - yt * R);
      } else {
        down = false;
      }
    }
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  for (let m = 0; m < 8; m++) {
    const lon = (m / 8) * TAU;
    const cl = Math.cos(lon);
    const sl = Math.sin(lon);
    ctx.beginPath();
    let down = false;
    for (let s = -16; s <= 16; s++) {
      const lat = (s / 16) * (Math.PI * 0.48);
      const cr = Math.cos(lat);
      const x0 = cl * cr;
      const y0 = Math.sin(lat);
      const z0 = sl * cr;
      const xr = x0 * cosY + z0 * sinY;
      const zr = -x0 * sinY + z0 * cosY;
      const yt = y0 * cosT - zr * sinT;
      const zt = y0 * sinT + zr * cosT;
      if (zt >= 0) {
        if (!down) { ctx.moveTo(cx + xr * R, cy - yt * R); down = true; }
        else ctx.lineTo(cx + xr * R, cy - yt * R);
      } else {
        down = false;
      }
    }
    ctx.stroke();
  }
}

export function drawOrbitDraftingGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
): void {
  const step = 48;
  const offX = ((cx % step) + step) % step;
  const offY = ((cy % step) + step) % step;
  const maxDist = Math.hypot(width * 0.52, height * 0.52);

  ctx.fillStyle = 'rgba(255,255,255,0.085)';
  ctx.beginPath();
  for (let y = offY; y < height; y += step) {
    for (let x = offX; x < width; x += step) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < radius * 0.96 || d > maxDist) continue;
      ctx.rect(x - 2.5, y - 0.5, 5, 1);
      ctx.rect(x - 0.5, y - 2.5, 1, 5);
    }
  }
  ctx.fill();
}

export function drawEquatorialSpikesAndDial(
  ctx: CanvasRenderingContext2D,
  eqCur: Float32Array,
  cx: number,
  cy: number,
  R: number,
  playU: number,
  peakU: number,
  pulse: number,
  bass: number,
  bounds: StageBounds,
  callouts: SceneCallout[],
  nowLabel: string,
): void {
  const playAngle = playU * TAU - Math.PI * 0.5;
  const peakAngle = peakU * TAU - Math.PI * 0.5;
  const spikeCount = eqCur.length;

  // 360-degree normalized beatmap hit-density radial spike ring (emerald -> cyan -> ember -> coral)
  const innerSpikeR = R * 1.02;
  const maxSpikeLen = R * (0.165 + pulse * 0.05 + bass * 0.055);
  for (let i = 0; i < spikeCount; i++) {
    const a = (i / spikeCount) * TAU - Math.PI * 0.5;
    const rel = eqCur[i]; // pre-normalized 0..1 dynamic range
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    // Dramatic radial length contrast from tight emerald base ticks to soaring coral peak tufts
    const len = 4 + Math.pow(rel, 1.38) * maxSpikeLen;
    let dAng = a - playAngle;
    while (dAng < -Math.PI) dAng += TAU;
    while (dAng > Math.PI) dAng -= TAU;
    const underSweep = dAng <= 0 && dAng > -0.42 ? smoothstep(-0.42, 0, dAng) : 0;

    ctx.strokeStyle =
      underSweep > 0.45
        ? '#ffffff'
        : rel > 0.84
          ? '#f0505b'
          : rel > 0.62
            ? '#ff6a2b'
            : rel > 0.34
              ? '#38bdf8'
              : '#37b87c';
    ctx.lineWidth = rel > 0.72 || underSweep > 0.4 ? 1.7 : 1.25;
    ctx.globalAlpha = clamp(0.42 + rel * 0.56 + underSweep * 0.35, 0, 1);
    ctx.beginPath();
    ctx.moveTo(cx + cosA * innerSpikeR, cy + sinA * innerSpikeR);
    ctx.lineTo(cx + cosA * (innerSpikeR + len), cy + sinA * (innerSpikeR + len));
    ctx.stroke();

    // Subtle secondary companion hair on intense bursts (Kairos tuft echo)
    if (rel > 0.68) {
      const a2 = a + 0.015;
      ctx.lineWidth = 0.85;
      ctx.globalAlpha = 0.48;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a2) * innerSpikeR, cy + Math.sin(a2) * innerSpikeR);
      ctx.lineTo(cx + Math.cos(a2) * (innerSpikeR + len * 0.72), cy + Math.sin(a2) * (innerSpikeR + len * 0.72));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // Outer concentric ticked bezel dial
  const dialInner = R * 1.135;
  const dialMinor = R * 1.16;
  const dialMajor = R * 1.185;
  const dialOuter = R * 1.215;

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, dialInner, 0, TAU);
  ctx.stroke();

  // Peak-density sector accent band on outer bezel
  ctx.strokeStyle = 'rgba(255,106,43,0.36)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, dialOuter, peakAngle - 0.24, peakAngle + 0.24);
  ctx.stroke();

  for (let i = 0; i < DIAL_TICKS; i++) {
    const u = i / DIAL_TICKS;
    const a = u * TAU - Math.PI * 0.5;
    const major = i % 4 === 0;
    const elapsed = u <= playU;
    ctx.strokeStyle = elapsed
      ? major
        ? 'rgba(244,244,242,0.92)'
        : 'rgba(244,244,242,0.48)'
      : major
        ? 'rgba(255,255,255,0.28)'
        : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = major ? 1.3 : 0.9;
    const r1 = major ? dialMajor : dialMinor;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * dialInner, cy + Math.sin(a) * dialInner);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Cardinal bezel timestamps (0:00, 25%, 50%, 75%)
  ctx.font = MONO_FONT;
  ctx.fillStyle = 'rgba(180,187,193,0.74)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labelR = dialOuter + 12;
  ctx.fillText('0:00', cx, cy - labelR);
  ctx.fillText('25%', cx + labelR + 4, cy);
  ctx.fillText('50%', cx, cy + labelR);
  ctx.fillText('75%', cx - labelR - 4, cy);

  // Live rotating playhead sweep arc + luminous needle
  ctx.lineWidth = 2.5;
  for (let s = 0; s < SWEEP_STEPS; s++) {
    const a0 = playAngle - (s / SWEEP_STEPS) * 0.42;
    const a1 = playAngle - ((s + 1) / SWEEP_STEPS) * 0.42;
    ctx.strokeStyle = SWEEP_STYLES[s];
    ctx.beginPath();
    ctx.arc(cx, cy, dialInner, a1, a0);
    ctx.stroke();
  }
  const pCos = Math.cos(playAngle);
  const pSin = Math.sin(playAngle);
  ctx.strokeStyle = '#f4f4f2';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx + pCos * (R * 1.01), cy + pSin * (R * 1.01));
  ctx.lineTo(cx + pCos * (dialOuter + 8), cy + pSin * (dialOuter + 8));
  ctx.stroke();

  // Sharp inverted-white callout pins (NOW, PEAK, BPM) placed clear of bezel numerals
  const pinR = dialOuter + 34;
  callouts[0].x = clamp(cx + pCos * pinR, bounds.left + 64, bounds.right - 64);
  callouts[0].y = clamp(cy + pSin * pinR, bounds.top + 20, bounds.bottom - 20);
  callouts[0].label = nowLabel;
  callouts[0].visible = true;

  let pkAng = peakAngle;
  let diffPk = pkAng - playAngle;
  while (diffPk < -Math.PI) diffPk += TAU;
  while (diffPk > Math.PI) diffPk -= TAU;
  if (Math.abs(diffPk) < 0.68) pkAng += diffPk >= 0 ? 0.68 : -0.68;
  const pkCos = Math.cos(pkAng);
  const pkSin = Math.sin(pkAng);
  const pkX = clamp(cx + pkCos * pinR, bounds.left + 72, bounds.right - 72);
  const pkY = clamp(cy + pkSin * pinR, bounds.top + 20, bounds.bottom - 20);
  ctx.strokeStyle = 'rgba(255,106,43,0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx + pkCos * dialInner, cy + pkSin * dialInner);
  ctx.lineTo(pkX, pkY);
  ctx.stroke();
  callouts[1].x = pkX;
  callouts[1].y = pkY;
  callouts[1].visible = true;

  const bpmAng = playAngle + Math.PI;
  let diffBpm = bpmAng - pkAng;
  while (diffBpm < -Math.PI) diffBpm += TAU;
  while (diffBpm > Math.PI) diffBpm -= TAU;
  const safeBpmAng = Math.abs(diffBpm) < 0.68 ? bpmAng + 0.74 : bpmAng;
  callouts[2].x = clamp(cx + Math.cos(safeBpmAng) * (dialOuter + 24), bounds.left + 64, bounds.right - 64);
  callouts[2].y = clamp(cy + Math.sin(safeBpmAng) * (dialOuter + 24), bounds.top + 20, bounds.bottom - 20);
  callouts[2].visible = true;
}
