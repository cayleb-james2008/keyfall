import { Assets, Texture } from 'pixi.js';
import type { SkinConfig } from '../types/skin';
import { makeCanvas, paintNoteShape, roundRectPath } from './proceduralPainters';

export interface SkinTexturePack {
  skinId: string;
  notes: [Texture, Texture, Texture, Texture];
  lnBodies: [Texture, Texture, Texture, Texture];
  lnCaps: [Texture, Texture, Texture, Texture];
  receptor: Texture;
  receptorActive: Texture;
  hitCircle: Texture;
  hitCircleOverlay: Texture;
  approachRing: Texture;
  cursor: Texture;
  cursorTrail: Texture;
  reverseArrow: Texture;
  stageBackdrop: Texture | null;
  customReceptor: Texture | null;
  customHitCircle: Texture | null;
  customCursor: Texture | null;
  destroy(): void;
}

function buildLnBodyTexture(main: string, accent: string): Texture {
  const [c, ctx] = makeCanvas(96, 64);
  const g = ctx.createLinearGradient(0, 0, 96, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.14, accent);
  g.addColorStop(0.32, main);
  g.addColorStop(0.5, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.68, main);
  g.addColorStop(0.86, accent);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 64);
  return Texture.from(c);
}

function buildLnCapTexture(main: string, accent: string): Texture {
  const [c, ctx] = makeCanvas(128, 36);
  const g = ctx.createLinearGradient(0, 0, 0, 36);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.55, main);
  g.addColorStop(1, accent);
  roundRectPath(ctx, 12, 4, 104, 28, 12);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  return Texture.from(c);
}

function buildReceptorTexture(isBar: boolean, stroke: string, active: boolean): Texture {
  const [c, ctx] = makeCanvas(isBar ? 160 : 128, isBar ? 52 : 128);
  if (isBar) {
    roundRectPath(ctx, 6, 8, 148, 36, 10);
    ctx.fillStyle = active ? `${stroke}55` : 'rgba(9,12,18,0.58)';
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = active ? 4.5 : 3;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(64, 64, 50, 0, Math.PI * 2);
    ctx.fillStyle = active ? `${stroke}44` : 'rgba(9,12,18,0.45)';
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = active ? 6 : 4;
    ctx.stroke();
  }
  return Texture.from(c);
}

function buildCircleTexture(kind: 'fill' | 'overlay' | 'approach'): Texture {
  const [c, ctx] = makeCanvas(160, 160);
  if (kind === 'fill') {
    const g = ctx.createRadialGradient(80, 62, 10, 80, 80, 74);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.7, '#D8E2EC');
    g.addColorStop(1, '#94A3B8');
    ctx.beginPath();
    ctx.arc(80, 80, 72, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  } else if (kind === 'overlay') {
    ctx.beginPath();
    ctx.arc(80, 80, 70, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 8;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(80, 80, 74, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  return Texture.from(c);
}

function buildCursorTexture(color: string, glow: string): Texture {
  const [c, ctx] = makeCanvas(96, 96);
  const g = ctx.createRadialGradient(48, 48, 4, 48, 48, 42);
  g.addColorStop(0, color);
  g.addColorStop(0.32, `${glow}CC`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.arc(48, 48, 42, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(48, 48, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(48, 48, 19, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  return Texture.from(c);
}

function buildReverseArrowTexture(): Texture {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(22, 16);
  ctx.lineTo(44, 32);
  ctx.lineTo(22, 48);
  ctx.stroke();
  return Texture.from(c);
}

export function createSkinTexturePack(skin: SkinConfig, dpr = window.devicePixelRatio || 1): SkinTexturePack {
  const owned: Texture[] = [];
  const track = (t: Texture) => { owned.push(t); return t; };

  const notes = [0, 1, 2, 3].map((i) =>
    track(Texture.from(paintNoteShape(skin.shape, skin.colors.lanes[i], skin.colors.laneAccents[i], i, dpr))),
  ) as [Texture, Texture, Texture, Texture];
  const lnBodies = [0, 1, 2, 3].map((i) =>
    track(buildLnBodyTexture(skin.colors.lanes[i], skin.colors.laneAccents[i])),
  ) as [Texture, Texture, Texture, Texture];
  const lnCaps = [0, 1, 2, 3].map((i) =>
    track(buildLnCapTexture(skin.colors.lanes[i], skin.colors.laneAccents[i])),
  ) as [Texture, Texture, Texture, Texture];

  let disposed = false;
  const pack: SkinTexturePack = {
    skinId: skin.id,
    notes,
    lnBodies,
    lnCaps,
    receptor: track(buildReceptorTexture(skin.shape === 'bar', skin.colors.receptorRim, false)),
    receptorActive: track(buildReceptorTexture(skin.shape === 'bar', skin.colors.receptorActive, true)),
    hitCircle: track(buildCircleTexture('fill')),
    hitCircleOverlay: track(buildCircleTexture('overlay')),
    approachRing: track(buildCircleTexture('approach')),
    cursor: track(buildCursorTexture(skin.colors.cursor, skin.colors.cursorTrail)),
    cursorTrail: track(buildCursorTexture(skin.colors.cursorTrail, skin.colors.cursorTrail)),
    reverseArrow: track(buildReverseArrowTexture()),
    stageBackdrop: null,
    customReceptor: null,
    customHitCircle: null,
    customCursor: null,
    destroy() {
      disposed = true;
      for (const t of owned) t.destroy(true);
      owned.length = 0;
    },
  };

  const tryLoad = async (url: string | undefined, assign: (t: Texture) => void) => {
    if (!url) return;
    try {
      const tex = await Assets.load<Texture>(url);
      if (!disposed && tex) assign(tex);
    } catch {
      // Procedural fallback remains active if custom asset fails to load.
    }
  };

  void tryLoad(skin.assets.stageBackdrop, (t) => { pack.stageBackdrop = t; });
  void tryLoad(skin.assets.receptorSprite, (t) => { pack.customReceptor = t; });
  void tryLoad(skin.assets.hitCircleSprite, (t) => { pack.customHitCircle = t; });
  void tryLoad(skin.assets.cursorSprite, (t) => { pack.customCursor = t; });
  for (const lane of [0, 1, 2, 3] as const) {
    void tryLoad(skin.assets.noteSprites?.[lane], (t) => { pack.notes[lane] = t; });
  }
  return pack;
}
