import { BitmapFont } from 'pixi.js';

export const KF_FONT_COMBO = 'kf-combo';
export const KF_FONT_HUD_MONO = 'kf-hud-mono';
export const KF_FONT_POP = 'kf-pop';

const FONT_SANS_STACK = '"Space Grotesk Variable", "Space Grotesk", system-ui, sans-serif';
const FONT_MONO_STACK = '"JetBrains Mono Variable", "JetBrains Mono", monospace';

let installed = false;

/**
 * Idempotently installs Keyfall's crisp white-fill PixiJS 8 BitmapFonts
 * so runtime HUD counters, timing chips, and floating pops color via GPU `.tint`
 * with zero per-frame Canvas2D Text rasterization spikes.
 */
export function ensureKeyfallBitmapFonts(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  BitmapFont.install({
    name: KF_FONT_COMBO,
    chars: '0123456789 ',
    resolution: 2,
    padding: 6,
    style: {
      fontFamily: FONT_SANS_STACK,
      fontSize: 64,
      fontWeight: '700',
      fill: '#FFFFFF',
      stroke: { color: '#050507', width: 4, join: 'round' },
    },
  });

  BitmapFont.install({
    name: KF_FONT_HUD_MONO,
    chars: '0123456789.+-ms%:/x()· ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    resolution: 2,
    padding: 4,
    skipKerning: true,
    style: {
      fontFamily: FONT_MONO_STACK,
      fontSize: 16,
      fontWeight: '600',
      fill: '#FFFFFF',
      stroke: { color: '#050507', width: 2, join: 'round' },
    },
  });

  BitmapFont.install({
    name: KF_FONT_POP,
    chars: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+-!%.,x/· ',
    resolution: 2,
    padding: 5,
    style: {
      fontFamily: FONT_SANS_STACK,
      fontSize: 20,
      fontWeight: '700',
      fill: '#FFFFFF',
      stroke: { color: '#050507', width: 4, join: 'round' },
      letterSpacing: 0.4,
    },
  });
}
