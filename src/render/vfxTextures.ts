import { Texture } from 'pixi.js';
import { makeCanvas } from './proceduralPainters';

/** Velocity-aligned tapered light-shard (replaces flat solid circles). */
export function bakeStreakSparkTex(): Texture {
  const [c, ctx] = makeCanvas(72, 22);
  const g = ctx.createLinearGradient(2, 11, 70, 11);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.86, 'rgba(255,255,255,0.95)');
  g.addColorStop(1, 'rgba(255,255,255,0.2)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(2, 11);
  ctx.quadraticCurveTo(44, 6.5, 68, 11);
  ctx.quadraticCurveTo(44, 15.5, 2, 11);
  ctx.closePath();
  ctx.fill();

  const core = ctx.createRadialGradient(56, 11, 0, 56, 11, 10);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(42, 0, 28, 22);
  return Texture.from(c);
}

/** Crisp 4-point optical anamorphic star glint for MAX / GOLD hits. */
export function bakeStarFlareTex(): Texture {
  const s = 96;
  const h = s / 2;
  const [c, ctx] = makeCanvas(s, s);
  const glow = ctx.createRadialGradient(h, h, 0, h, h, 28);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  glow.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, s, s);

  const hg = ctx.createLinearGradient(0, h, s, h);
  hg.addColorStop(0, 'rgba(255,255,255,0)');
  hg.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  hg.addColorStop(0.5, 'rgba(255,255,255,1)');
  hg.addColorStop(0.65, 'rgba(255,255,255,0.65)');
  hg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.moveTo(2, h); ctx.quadraticCurveTo(h, h - 4.2, s - 2, h);
  ctx.quadraticCurveTo(h, h + 4.2, 2, h); ctx.closePath(); ctx.fill();

  const vg = ctx.createLinearGradient(h, 8, h, s - 8);
  vg.addColorStop(0, 'rgba(255,255,255,0)');
  vg.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  vg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vg;
  ctx.beginPath();
  ctx.moveTo(h, 10); ctx.quadraticCurveTo(h + 3, h, h, s - 10);
  ctx.quadraticCurveTo(h - 3, h, h, 10); ctx.closePath(); ctx.fill();
  return Texture.from(c);
}

/** Double-layered engraved shockwave ring with bloom halo & filigree ticks. */
export function bakeShockRingTex(shape: 'diamond' | 'orb'): Texture {
  const s = 128;
  const h = s / 2;
  const r = h - 10;
  const [c, ctx] = makeCanvas(s, s);
  const path = (rad: number) => {
    ctx.beginPath();
    if (shape === 'diamond') {
      ctx.moveTo(h, h - rad); ctx.lineTo(h + rad, h);
      ctx.lineTo(h, h + rad); ctx.lineTo(h - rad, h); ctx.closePath();
    } else {
      ctx.arc(h, h, rad, 0, Math.PI * 2);
    }
  };
  ctx.lineJoin = 'round';
  path(r); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 10; ctx.stroke();
  path(r); ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 2.6; ctx.stroke();
  path(r - 7); ctx.strokeStyle = 'rgba(255,255,255,0.48)'; ctx.lineWidth = 1.1; ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(h + Math.cos(a) * (r - 12), h + Math.sin(a) * (r - 12));
    ctx.lineTo(h + Math.cos(a) * (r + 7), h + Math.sin(a) * (r + 7));
    ctx.stroke();
  }
  return Texture.from(c);
}

/** Soft feathered teardrop wisp ember for active LN holds. */
export function bakeHoldEmberTex(): Texture {
  const [c, ctx] = makeCanvas(28, 52);
  const g = ctx.createRadialGradient(14, 24, 0, 14, 26, 22);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.62)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(14, 2);
  ctx.quadraticCurveTo(25, 22, 14, 48);
  ctx.quadraticCurveTo(3, 22, 14, 2);
  ctx.closePath();
  ctx.fill();
  return Texture.from(c);
}

/** Soft feathered optical bloom + beveled rim glow for receptor hit flash. */
export function bakeReceptorBloomTex(shape: 'diamond' | 'orb'): Texture {
  const s = 128;
  const h = s / 2;
  const r = h - 12;
  const [c, ctx] = makeCanvas(s, s);
  const rad = ctx.createRadialGradient(h, h, 4, h, h, h - 4);
  rad.addColorStop(0, 'rgba(255,255,255,0.52)');
  rad.addColorStop(0.55, 'rgba(255,255,255,0.2)');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, s, s);

  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(h, h - r); ctx.lineTo(h + r, h);
    ctx.lineTo(h, h + r); ctx.lineTo(h - r, h); ctx.closePath();
  } else {
    ctx.arc(h, h, r, 0, Math.PI * 2);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  return Texture.from(c);
}

/** Engraved harmonic hold lock sigil (outer feathered ring + dashed ticks). */
export function bakeHoldSigilTex(shape: 'diamond' | 'orb'): Texture {
  const s = 128;
  const h = s / 2;
  const r = h - 10;
  const [c, ctx] = makeCanvas(s, s);
  const g = ctx.createRadialGradient(h, h, r * 0.4, h, h, h - 2);
  g.addColorStop(0, 'rgba(255,255,255,0.24)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([10, 7]);
  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(h, h - r); ctx.lineTo(h + r, h);
    ctx.lineTo(h, h + r); ctx.lineTo(h - r, h); ctx.closePath();
  } else {
    ctx.arc(h, h, r, 0, Math.PI * 2);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(h, h, r * 0.72, 0, Math.PI * 2); ctx.stroke();
  return Texture.from(c);
}

/** Soft edge-feathered crimson vignette lane wash for MISS feedback. */
export function bakeMissVignetteTex(): Texture {
  const [c, ctx] = makeCanvas(64, 256);
  const v = ctx.createLinearGradient(0, 256, 0, 0);
  v.addColorStop(0, 'rgba(255,61,46,0.58)');
  v.addColorStop(0.28, 'rgba(255,61,46,0.22)');
  v.addColorStop(1, 'rgba(255,61,46,0)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const h = ctx.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(255,255,255,0)');
  h.addColorStop(0.22, 'rgba(255,255,255,1)');
  h.addColorStop(0.78, 'rgba(255,255,255,1)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, 64, 256);
  return Texture.from(c);
}

/** Precision Sanctum astrolabe crest for combo milestones. */
export function bakeMilestoneAstrolabeTex(): Texture {
  const s = 256;
  const h = s / 2;
  const [c, ctx] = makeCanvas(s, s);
  const glow = ctx.createRadialGradient(h, h, 36, h, h, 122);
  glow.addColorStop(0, 'rgba(255,255,255,0)');
  glow.addColorStop(0.74, 'rgba(255,255,255,0.16)');
  glow.addColorStop(0.84, 'rgba(255,255,255,0.06)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(h, h, 102, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.arc(h, h, 88, 0, Math.PI * 2); ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const major = i % 3 === 0;
    ctx.strokeStyle = major ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.48)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(h + Math.cos(a) * (major ? 78 : 88), h + Math.sin(a) * (major ? 78 : 88));
    ctx.lineTo(h + Math.cos(a) * (major ? 114 : 106), h + Math.sin(a) * (major ? 114 : 106));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.save(); ctx.translate(h + Math.cos(a) * 102, h + Math.sin(a) * 102); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(0, 3.5); ctx.lineTo(-6, 0); ctx.lineTo(0, -3.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  return Texture.from(c);
}

/** Dual-filament harmonic energy ribbon for Chain Arc FX. */
export function bakeChainWaveTex(): Texture {
  const [c, ctx] = makeCanvas(256, 36);
  const g = ctx.createLinearGradient(0, 18, 256, 18);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.14, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(0.86, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = g;
  for (const [amp, lw, al] of [[7, 4.5, 0.28], [6, 1.8, 0.92], [-5, 1.2, 0.65]] as const) {
    ctx.globalAlpha = al; ctx.lineWidth = lw; ctx.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const env = Math.sin((x / 256) * Math.PI);
      const y = 18 + Math.sin((x / 256) * Math.PI * 4) * amp * env;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return Texture.from(c);
}

/** Faceted optical shard for Shield Break dispersion. */
export function bakeAegisShardTex(): Texture {
  const [c, ctx] = makeCanvas(48, 24);
  const g = ctx.createLinearGradient(4, 12, 44, 12);
  g.addColorStop(0, 'rgba(255,255,255,0.2)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0.2)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(2, 12); ctx.lineTo(24, 3); ctx.lineTo(46, 12); ctx.lineTo(24, 21); ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  return Texture.from(c);
}
