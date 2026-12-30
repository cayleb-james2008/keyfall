import type { SceneCallout } from './sceneTypes';

/**
 * Creates a pre-rendered offscreen radial glow sprite once at scene init.
 * Drawing with `ctx.drawImage` avoids per-frame CanvasGradient allocations.
 */
export function createGlowSprite(
  coreColor: string,
  midColor: string,
  outerColor: string,
  size = 64,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const half = size * 0.5;
  const grad = gCtx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, coreColor);
  grad.addColorStop(0.26, midColor);
  grad.addColorStop(0.58, outerColor);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, size, size);
  return c;
}

/** Stamps a pre-rendered glow sprite centered at (x, y) with zero GC allocation. */
export function stampGlow(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement | null,
  fallbackColor: string,
  x: number,
  y: number,
  radius: number,
): void {
  if (sprite) {
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    return;
  }
  ctx.fillStyle = fallbackColor;
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.35, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Imperatively synchronizes a pre-mounted HTML callout slot to viewport coordinates.
 * Dirty-checks text and style keys to avoid unnecessary DOM mutations or React re-renders.
 */
export function applyCalloutStyle(
  box: HTMLDivElement,
  titleEl: HTMLDivElement,
  subEl: HTMLDivElement,
  c: SceneCallout,
): void {
  const tx = Math.round(c.x);
  const ty = Math.round(c.y);
  const shiftX = c.align === 'left' ? '0%' : c.align === 'right' ? '-100%' : '-50%';
  const nextTransform = `translate3d(${tx}px, ${ty}px, 0) translate(${shiftX}, -50%)`;
  if (box.style.transform !== nextTransform) box.style.transform = nextTransform;
  if (box.style.opacity !== '1') box.style.opacity = '1';

  if (titleEl.textContent !== c.label) titleEl.textContent = c.label;
  const sub = c.sublabel ?? '';
  if (subEl.textContent !== sub) subEl.textContent = sub;
  const nextSubDisplay = sub ? 'block' : 'none';
  if (subEl.style.display !== nextSubDisplay) subEl.style.display = nextSubDisplay;

  const styleKey = `${c.variant}:${c.accent ?? 'bone'}`;
  if (box.dataset.styleKey === styleKey) return;
  box.dataset.styleKey = styleKey;

  if (c.variant === 'inverted') {
    box.style.background = '#f4f4f2';
    box.style.color = '#000000';
    box.style.border = c.accent === 'ember' ? '1px solid #ff6a2b' : '1px solid #f4f4f2';
    box.style.padding = '2px 6px';
    box.style.fontWeight = '700';
    titleEl.style.fontSize = '10px';
    titleEl.style.letterSpacing = '0.08em';
    subEl.style.color = '#1a1c20';
  } else if (c.variant === 'subtle') {
    box.style.background = 'rgba(0,0,0,0.84)';
    box.style.color = '#f4f4f2';
    box.style.border = '1px solid rgba(255,255,255,0.24)';
    box.style.padding = '2px 6px';
    box.style.fontWeight = '400';
    titleEl.style.fontSize = '10px';
    titleEl.style.letterSpacing = '0.08em';
    subEl.style.color = '#b4bbc1';
  } else if (c.variant === 'node') {
    box.style.background = 'rgba(1,2,4,0.72)';
    box.style.color = '#f4f4f2';
    box.style.border = 'none';
    box.style.padding = '1px 4px';
    box.style.fontWeight = '400';
    titleEl.style.fontSize = '10px';
    titleEl.style.letterSpacing = '0.1em';
    subEl.style.color =
      c.accent === 'ember'
        ? '#ff6a2b'
        : c.accent === 'emerald'
          ? '#37b87c'
          : c.accent === 'cyan'
            ? '#38bdf8'
            : '#b4bbc1';
  } else {
    box.style.background = 'rgba(0,0,0,0.74)';
    box.style.color = c.accent === 'ember' ? '#f4f4f2' : '#d8dee4';
    box.style.border = 'none';
    box.style.padding = '1px 4px';
    box.style.fontWeight = '400';
    titleEl.style.fontSize = '11px';
    titleEl.style.letterSpacing = '0.06em';
    subEl.style.color = c.accent === 'ember' ? '#ff6a2b' : '#9ca5ae';
  }
}
