import type { StageBounds } from './sceneTypes';
import { clamp, fbm2, formatClockMs, smoothstep } from './sceneMath';
import { stampGlow } from './sceneSprites';

const MONO_FONT = '10px "Share Tech Mono", ui-monospace, monospace';

export interface TopoTextCache {
  tickLabels: string[];
  altLabels: string[];
  altRatios: number[];
  altCount: number;
  spanLabel: string;
}

export function createTopoTextCache(): TopoTextCache {
  return {
    tickLabels: ['0:00', '0:37', '1:15', '1:52', '2:30'],
    altLabels: ['', '', '', '', ''],
    altRatios: [0, 0, 0, 0, 0],
    altCount: 0,
    spanLabel: '2:30  ·  128 BPM',
  };
}

export function updateTopoTextCache(
  cache: TopoTextCache,
  durationMs: number,
  bpm: number,
  peakNps: number,
): void {
  const dur = Math.max(10000, durationMs || 150000);
  for (let i = 0; i <= 4; i++) {
    cache.tickLabels[i] = formatClockMs((dur * i) / 4);
  }
  cache.spanLabel = `${formatClockMs(dur)}  ·  ${Math.round(bpm || 128)} BPM`;

  const stepVal = peakNps > 16 ? 6 : peakNps > 10 ? 4 : 2;
  let count = 0;
  for (let level = stepVal; level <= Math.ceil(peakNps * 1.05) && count < 5; level += stepVal) {
    const ratio = level / Math.max(peakNps, 1);
    if (ratio < 0.16 || ratio > 0.98) continue;
    cache.altLabels[count] = `${level} NPS`;
    cache.altRatios[count] = ratio;
    count++;
  }
  cache.altCount = count;
}

/** Draws dotted horizontal NPS altitude hairlines across the sky behind peaks. */
export function drawAltitudeRuleLines(
  ctx: CanvasRenderingContext2D,
  cache: TopoTextCache,
  bounds: StageBounds,
  baseY: number,
  maxLift: number,
): void {
  ctx.fillStyle = 'rgba(255,255,255,0.30)';
  ctx.beginPath();
  for (let i = 0; i < cache.altCount; i++) {
    const y = Math.round(baseY - cache.altRatios[i] * maxLift) + 0.5;
    if (y < bounds.top + 18) continue;
    for (let x = bounds.left + 12; x < bounds.right - 56; x += 6) {
      ctx.rect(x, y, 1.5, 1.5);
    }
  }
  ctx.fill();
}

/** Draws crisp right-edge NPS altitude labels AFTER ridges so they never get erased. */
export function drawAltitudeRuleLabels(
  ctx: CanvasRenderingContext2D,
  cache: TopoTextCache,
  bounds: StageBounds,
  baseY: number,
  maxLift: number,
): void {
  ctx.font = MONO_FONT;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < cache.altCount; i++) {
    const y = Math.round(baseY - cache.altRatios[i] * maxLift) + 0.5;
    if (y < bounds.top + 18) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(bounds.right - 54, y - 7, 52, 14);
    ctx.fillStyle = 'rgba(212,220,228,0.84)';
    ctx.fillText(cache.altLabels[i], bounds.right - 6, y);
  }
}

export function drawBaseRuler(
  ctx: CanvasRenderingContext2D,
  cache: TopoTextCache,
  left: number,
  right: number,
  baseY: number,
  playU: number,
): void {
  const y = Math.round(baseY + 12) + 0.5;
  const spanW = right - left;
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  for (let x = left; x <= right; x += 5) ctx.rect(x, y, 1, 1);
  ctx.fill();

  ctx.font = MONO_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= 4; i++) {
    const tx = Math.round(left + (i / 4) * spanW) + 0.5;
    ctx.fillStyle = i === 4 ? 'rgba(244,244,242,0.90)' : 'rgba(255,255,255,0.38)';
    ctx.fillRect(tx, y - 3, 1, 7);
    ctx.fillStyle = i === 4 ? 'rgba(244,244,242,0.90)' : 'rgba(196,204,212,0.72)';
    ctx.fillText(cache.tickLabels[i], tx, y + 6);
  }

  const px = left + playU * spanW;
  ctx.fillStyle = '#ff6a2b';
  ctx.fillRect(px - 0.5, y - 5, 1.5, 10);

  const cy = y + 25;
  const capL = left + spanW * 0.26;
  const capR = left + spanW * 0.74;
  const mid = (capL + capR) * 0.5;
  const halfGap = 64;
  ctx.strokeStyle = 'rgba(255,255,255,0.26)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(capL, cy - 3);
  ctx.lineTo(capL, cy + 3);
  ctx.moveTo(capL, cy);
  ctx.lineTo(mid - halfGap, cy);
  ctx.moveTo(mid + halfGap, cy);
  ctx.lineTo(capR, cy);
  ctx.moveTo(capR, cy - 3);
  ctx.lineTo(capR, cy + 3);
  ctx.stroke();
  ctx.fillStyle = 'rgba(196,204,212,0.74)';
  ctx.textBaseline = 'middle';
  ctx.fillText(cache.spanLabel, mid, cy);
}

export function drawBeatCadenceCluster(
  ctx: CanvasRenderingContext2D,
  emberSprite: HTMLCanvasElement | null,
  bounds: StageBounds,
  beatNum: number,
  pulse: number,
): void {
  const cadX = bounds.right - 74;
  const cadY = bounds.top + 30;
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  for (let dx = 0; dx <= 54; dx += 4) ctx.rect(cadX + dx, cadY, 1, 1);
  ctx.fill();

  const active = ((beatNum % 4) + 4) % 4;
  for (let i = 0; i < 4; i++) {
    const x = cadX + i * 18;
    if (i === active) {
      stampGlow(ctx, emberSprite, '#ff6a2b', x, cadY + 0.5, 9 + pulse * 5);
    } else {
      ctx.fillStyle = 'rgba(255,106,43,0.38)';
      ctx.beginPath();
      ctx.arc(x, cadY + 0.5, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawSummitDropHairlines(
  ctx: CanvasRenderingContext2D,
  bounds: StageBounds,
  heroPeakX: number,
  heroPeakY: number,
  secPeakX: number,
  secPeakY: number,
  callouts: { x: number; y: number; visible: boolean }[],
): void {
  const p1Y = Math.max(bounds.top + 28, heroPeakY - 56);
  ctx.strokeStyle = 'rgba(255,106,43,0.52)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Math.round(heroPeakX) + 0.5, p1Y + 22);
  ctx.lineTo(Math.round(heroPeakX) + 0.5, heroPeakY - 5);
  ctx.stroke();
  callouts[0].x = Math.max(bounds.left + 84, Math.min(bounds.right - 84, heroPeakX));
  callouts[0].y = p1Y;
  callouts[0].visible = true;

  const showSecond = bounds.width >= 540 && Math.abs(secPeakX - heroPeakX) >= 156;
  callouts[1].visible = showSecond;
  if (showSecond) {
    const p2Y = Math.max(bounds.top + 32, secPeakY - 50);
    ctx.strokeStyle = 'rgba(244,244,242,0.34)';
    ctx.beginPath();
    ctx.moveTo(Math.round(secPeakX) + 0.5, p2Y + 22);
    ctx.lineTo(Math.round(secPeakX) + 0.5, secPeakY - 4);
    ctx.stroke();
    callouts[1].x = Math.max(bounds.left + 84, Math.min(bounds.right - 84, secPeakX));
    callouts[1].y = p2Y;
  }
}

export function seedTopoStipple(
  ridges: number,
  ptsPerRidge: number,
  rng: () => number,
  fbm: (x: number, y: number) => number,
  ptU: Float32Array,
  ptDepth: Float32Array,
  ptCrag: Float32Array,
  ptThresh: Float32Array,
  ptTwinkle: Float32Array,
): void {
  for (let r = 0; r < ridges; r++) {
    const base = r * ptsPerRidge;
    for (let i = 0; i < ptsPerRidge; i++) {
      const u = ((i * 0.61803398875 + r * 0.173) % 1 + (rng() - 0.5) * 0.006 + 1) % 1;
      const t = rng();
      // Full alpine slope coverage: dense near summit ridges, cascading cleanly down full triangular flanks
      const depth = t * (0.14 + 0.86 * t);
      ptU[base + i] = u;
      ptDepth[base + i] = depth;
      // Directional rocky crag ribs running slightly outward from peaks
      const rib = fbm(u * 24 + r * 5.3 + depth * 1.4, depth * 7.2 + r * 3.1);
      ptCrag[base + i] = rib;
      ptThresh[base + i] = rng();
      ptTwinkle[base + i] = rng() * Math.PI * 2;
    }
  }
}

export function sculptCompanionRidges(
  targetProfiles: Float32Array[],
  heroRidge: number,
  ridgeShifts: readonly number[],
  weights: readonly [number, number, number, number],
  seed: number,
): void {
  const cols = targetProfiles[heroRidge].length;
  for (let c = 0; c < cols; c++) {
    const u = c / (cols - 1);
    const raw = targetProfiles[heroRidge][c];
    const cragSpire = 0.84 + 0.34 * fbm2(u * 18 + seed * 0.02, 2.7);
    targetProfiles[heroRidge][c] = clamp(Math.pow(raw, 1.22) * cragSpire, 0.02, 1.0);
  }
  const laneMap = [1, 2, 4, 5];
  for (let c = 0; c < cols; c++) {
    const u = c / (cols - 1);
    const edge = smoothstep(0, 0.05, u) * smoothstep(1, 0.95, u);
    const hero = targetProfiles[heroRidge][c];
    const foot = hero * 0.55 + fbm2(u * 13 + seed * 0.03, 1.2) * 0.42;
    targetProfiles[0][c] = clamp(Math.pow(foot, 1.15) * edge, 0.03, 0.92);
    for (let li = 0; li < 4; li++) {
      const r = laneMap[li];
      const shifted = clamp(c + ridgeShifts[r], 0, cols - 1);
      const spireMod = Math.pow(0.45 + 0.72 * fbm2(u * 14 + li * 4.9 + seed * 0.019, li * 2.7), 1.25);
      const localPeak = targetProfiles[heroRidge][shifted] * weights[li] * spireMod;
      const rearNeedle = r >= 4 ? Math.exp(-Math.pow((u - (0.36 + li * 0.14)) / 0.09, 2)) * 0.48 : 0;
      targetProfiles[r][c] = clamp((localPeak * 0.92 + rearNeedle) * edge, 0.02, 0.98);
    }
  }
}
