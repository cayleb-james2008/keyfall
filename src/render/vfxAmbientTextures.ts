import { Texture } from 'pixi.js';
import { makeCanvas } from './proceduralPainters';

/** Tapered luminous filament for radial FFT visualizer & side curtains. */
export function bakeVisualizerFilamentTex(): Texture {
  const [c, ctx] = makeCanvas(16, 128);
  const v = ctx.createLinearGradient(0, 128, 0, 0);
  v.addColorStop(0, 'rgba(255,255,255,0.08)');
  v.addColorStop(0.35, 'rgba(255,255,255,0.52)');
  v.addColorStop(0.88, 'rgba(255,255,255,0.95)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = v;
  ctx.beginPath();
  ctx.moveTo(5, 128); ctx.quadraticCurveTo(6, 22, 8, 2);
  ctx.quadraticCurveTo(10, 22, 11, 128); ctx.closePath(); ctx.fill();
  return Texture.from(c);
}

/** Horizontal feathered optical EQ filament for StageBackdrop flanks. */
export function bakeEqBarTex(): Texture {
  const [c, ctx] = makeCanvas(64, 10);
  const g = ctx.createLinearGradient(0, 5, 64, 5);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.92, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0.2)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 3, 64, 4);
  return Texture.from(c);
}

/** Soft atmospheric bokeh mote for calm backdrop depth. */
export function bakeBokehMoteTex(): Texture {
  const [c, ctx] = makeCanvas(32, 32);
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 15);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.38)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return Texture.from(c);
}

/** Horizontal optical light slash behind judgment typography. */
export function bakeJudgeSlashTex(): Texture {
  const [c, ctx] = makeCanvas(280, 24);
  const g = ctx.createLinearGradient(0, 12, 280, 12);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(4, 12); ctx.quadraticCurveTo(140, 4, 276, 12);
  ctx.quadraticCurveTo(140, 20, 4, 12); ctx.closePath(); ctx.fill();
  return Texture.from(c);
}
