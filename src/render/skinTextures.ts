import { Assets, Texture } from 'pixi.js';
import type { SkinConfig } from '../types/skin';
import { defaultKeyStyleForShape } from './keyStylePainters';
import { paintNoteShape } from './proceduralPainters';
import {
  buildCircleTexture,
  buildCursorTexture,
  buildKeyBeamTexture,
  buildLnBodyTexture,
  buildLnCapTexture,
  buildReceptorTexture,
  buildReverseArrowTexture,
} from './skinAssetPainters';

export interface SkinTexturePack {
  skinId: string;
  notes: [Texture, Texture, Texture, Texture];
  lnBodies: [Texture, Texture, Texture, Texture];
  lnCaps: [Texture, Texture, Texture, Texture];
  receptor: Texture;
  receptorActive: Texture;
  keyBeam: Texture;
  hitCircleCore: Texture;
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

export function createSkinTexturePack(skin: SkinConfig, dpr = window.devicePixelRatio || 1): SkinTexturePack {
  const scale = Math.min(2, Math.max(1, dpr));
  const owned: Texture[] = [];
  const track = (t: Texture) => {
    owned.push(t);
    return t;
  };
  const keyStyle = skin.keyStyle ?? defaultKeyStyleForShape(skin.shape);
  const lnStyle = skin.lnStyle ?? 'beam';

  const notes = [0, 1, 2, 3].map((i) =>
    track(Texture.from(paintNoteShape(skin.shape, skin.colors.lanes[i], skin.colors.laneAccents[i], i, scale, keyStyle))),
  ) as [Texture, Texture, Texture, Texture];
  const lnBodies = [0, 1, 2, 3].map((i) =>
    track(buildLnBodyTexture(skin.colors.lanes[i], skin.colors.laneAccents[i], scale, lnStyle)),
  ) as [Texture, Texture, Texture, Texture];
  const lnCaps = [0, 1, 2, 3].map((i) =>
    track(buildLnCapTexture(skin.colors.lanes[i], skin.colors.laneAccents[i], scale)),
  ) as [Texture, Texture, Texture, Texture];

  let disposed = false;
  const pack: SkinTexturePack = {
    skinId: skin.id,
    notes,
    lnBodies,
    lnCaps,
    receptor: track(buildReceptorTexture(keyStyle, skin.colors.receptorRim, false, scale)),
    receptorActive: track(buildReceptorTexture(keyStyle, skin.colors.receptorActive, true, scale)),
    keyBeam: track(buildKeyBeamTexture(scale)),
    hitCircleCore: track(buildCircleTexture('core', scale)),
    hitCircle: track(buildCircleTexture('fill', scale)),
    hitCircleOverlay: track(buildCircleTexture('overlay', scale)),
    approachRing: track(buildCircleTexture('approach', scale)),
    cursor: track(buildCursorTexture(skin.colors.cursor, skin.colors.cursorTrail, scale)),
    cursorTrail: track(buildCursorTexture(skin.colors.cursorTrail, skin.colors.cursorTrail, scale)),
    reverseArrow: track(buildReverseArrowTexture(scale)),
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
