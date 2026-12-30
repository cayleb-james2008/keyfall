import type { Graphics } from 'pixi.js';
import type { StageLayoutStyle } from '../types/skin';
import { clamp, KF_HIGHWAY, KF_INK, KF_VERMILION } from './colorUtils';
import { KF_GOLD } from './liveIncrementalFx';

export const SPLIT_DECK_GAP_PX = 10;

export function getStageSplitGap(layoutStyle?: StageLayoutStyle): number {
  return layoutStyle === 'split-deck' ? SPLIT_DECK_GAP_PX : 0;
}

export function computeStageWidth(laneW: number, layoutStyle?: StageLayoutStyle): number {
  return laneW * 4 + getStageSplitGap(layoutStyle);
}

export function computeLaneCenterX(
  lane: number,
  stageX: number,
  laneW: number,
  layoutStyle?: StageLayoutStyle,
): number {
  const split = lane >= 2 ? getStageSplitGap(layoutStyle) : 0;
  return stageX + lane * laneW + split + laneW * 0.5;
}

export function computeLaneLeftX(
  lane: number,
  stageX: number,
  laneW: number,
  layoutStyle?: StageLayoutStyle,
): number {
  const split = lane >= 2 ? getStageSplitGap(layoutStyle) : 0;
  return stageX + lane * laneW + split;
}

export function getReceptorYRatio(
  upscroll: boolean,
  layoutStyle?: StageLayoutStyle,
  overrideRatio?: number,
): number {
  if (upscroll) return 0.16;
  if (typeof overrideRatio === 'number' && Number.isFinite(overrideRatio)) {
    return clamp(overrideRatio, 0.72, 0.84);
  }
  switch (layoutStyle) {
    case 'arcade-cab':
      return 0.76;
    case 'cinema-widescreen':
      return 0.8;
    case 'minimal-glass':
      return 0.79;
    default:
      return 0.78;
  }
}

export interface StaticHighwayParams {
  stageX: number;
  stageW: number;
  laneW: number;
  height: number;
  receptorY: number;
  recH: number;
  upscroll: boolean;
  layoutStyle: StageLayoutStyle;
  stageAlpha: number;
  borderColor: number;
  accentColor: number;
  feverBucket: number; // quantized 0..10 to prevent per-frame redraws
}

/** Redrawn ONLY when dirty (resize / skin / layout / fever-bucket change) — zero per-frame Graphics.clear(). */
export function drawStaticHighwayLayout(g: Graphics, p: StaticHighwayParams): void {
  g.clear();
  const { stageX: x0, stageW, laneW, height, receptorY, recH, layoutStyle, borderColor, accentColor } = p;
  const x1 = x0 + stageW;
  const fever = p.feverBucket / 10;
  const splitGap = getStageSplitGap(layoutStyle);
  const ry = Math.round(receptorY) + 0.5;

  const baseAlpha =
    layoutStyle === 'minimal-glass'
      ? clamp(p.stageAlpha, 0.42, 0.72)
      : layoutStyle === 'cinema-widescreen'
        ? clamp(p.stageAlpha, 0.36, 0.68)
        : clamp(p.stageAlpha, 0.74, 0.96);

  if (layoutStyle === 'split-deck') {
    const deckW = laneW * 2;
    g.rect(x0, 0, deckW, height).fill({ color: KF_HIGHWAY, alpha: baseAlpha });
    g.rect(x0 + deckW + splitGap, 0, deckW, height).fill({ color: KF_HIGHWAY, alpha: baseAlpha });
    // Center hand-split seam.
    g.rect(x0 + deckW, 0, splitGap, height).fill({ color: 0x030305, alpha: 0.78 });
    g.moveTo(x0 + laneW + 0.5, 0).lineTo(x0 + laneW + 0.5, height).stroke({ width: 1, color: KF_INK, alpha: 0.08 });
    g.moveTo(x0 + deckW + splitGap + laneW + 0.5, 0).lineTo(x0 + deckW + splitGap + laneW + 0.5, height).stroke({ width: 1, color: KF_INK, alpha: 0.08 });
    // Inner split borders.
    g.moveTo(x0 + deckW + 0.5, 0).lineTo(x0 + deckW + 0.5, height).stroke({ width: 1.5, color: accentColor, alpha: 0.28 });
    g.moveTo(x0 + deckW + splitGap - 0.5, 0).lineTo(x0 + deckW + splitGap - 0.5, height).stroke({ width: 1.5, color: accentColor, alpha: 0.28 });
  } else {
    g.rect(x0, 0, stageW, height).fill({ color: KF_HIGHWAY, alpha: baseAlpha });
    const divAlpha = layoutStyle === 'minimal-glass' ? 0.04 : layoutStyle === 'cinema-widescreen' ? 0.05 : 0.07;
    for (let i = 1; i < 4; i++) {
      const lx = x0 + i * laneW + 0.5;
      g.moveTo(lx, 0).lineTo(lx, height).stroke({ width: 1, color: KF_INK, alpha: divAlpha });
    }
  }

  // Subtle top/bottom cinema matte bars for widescreen framing.
  if (layoutStyle === 'cinema-widescreen') {
    const matteH = Math.round(height * 0.055);
    g.rect(x0, 0, stageW, matteH).fill({ color: 0x050507, alpha: 0.7 });
    g.rect(x0, height - matteH, stageW, matteH).fill({ color: 0x050507, alpha: 0.7 });
  }

  // Arcade cabinet outer bezel & tactile button pads below receptors.
  if (layoutStyle === 'arcade-cab') {
    const bezelW = 8;
    g.rect(x0 - bezelW, 0, bezelW, height).fill({ color: 0x101116, alpha: 0.96 });
    g.rect(x1, 0, bezelW, height).fill({ color: 0x101116, alpha: 0.96 });
    g.moveTo(x0 - bezelW + 0.5, 0).lineTo(x0 - bezelW + 0.5, height).stroke({ width: 1.5, color: borderColor, alpha: 0.85 });
    g.moveTo(x1 + bezelW - 0.5, 0).lineTo(x1 + bezelW - 0.5, height).stroke({ width: 1.5, color: borderColor, alpha: 0.85 });

    // Deck plate + 4 tactile recessed arcade button pads below the receptors (downscroll only).
    if (!p.upscroll) {
      const deckY = Math.round(receptorY + recH * 0.5 + 8);
      const deckH = Math.max(0, height - deckY);
      if (deckH > 16) {
        g.rect(x0, deckY, stageW, deckH).fill({ color: 0x0c0d12, alpha: 0.92 });
        g.moveTo(x0, deckY + 0.5).lineTo(x1, deckY + 0.5).stroke({ width: 1.5, color: KF_INK, alpha: 0.14 });
        const padW = Math.round(laneW * 0.68);
        const padH = Math.min(34, Math.max(18, Math.round(deckH * 0.34)));
        const padY = Math.round(deckY + 10);
        for (let i = 0; i < 4; i++) {
          const cx = computeLaneCenterX(i, x0, laneW, layoutStyle);
          g.roundRect(cx - padW / 2, padY, padW, padH, 6)
            .fill({ color: 0x171922, alpha: 0.92 })
            .stroke({ width: 1.2, color: borderColor, alpha: 0.72 });
          g.roundRect(cx - padW / 2 + 4, padY + 4, padW - 8, Math.max(4, padH * 0.25), 3)
            .fill({ color: KF_INK, alpha: 0.08 });
        }
      }
    }
  }

  // Minimal-glass floating hairline rails.
  if (layoutStyle === 'minimal-glass') {
    g.moveTo(x0, 0).lineTo(x0, height).stroke({ width: 1, color: KF_INK, alpha: 0.12 });
    g.moveTo(x1, 0).lineTo(x1, height).stroke({ width: 1, color: KF_INK, alpha: 0.12 });
  } else {
    g.moveTo(x0 + 1, ry).lineTo(x1 - 1, ry).stroke({
      width: 1,
      color: fever > 0.05 ? KF_GOLD : KF_INK,
      alpha: fever > 0.05 ? 0.34 + fever * 0.3 : 0.24,
    });
  }

  // Outer highway rail glow (fever-bucket aware).
  if (fever > 0.05) {
    const glowCol = fever > 0.65 ? KF_GOLD : KF_VERMILION;
    const glowA = clamp(0.18 + fever * 0.28, 0.18, 0.52);
    g.moveTo(x0 - 1, 0).lineTo(x0 - 1, height).stroke({ width: 4, color: KF_VERMILION, alpha: glowA * 0.55 });
    g.moveTo(x1 + 1, 0).lineTo(x1 + 1, height).stroke({ width: 4, color: KF_VERMILION, alpha: glowA * 0.55 });
    const railA = clamp(0.38 + fever * 0.5, 0.38, 0.9);
    g.moveTo(x0 - 0.5, 0).lineTo(x0 - 0.5, height).stroke({ width: 1.5, color: glowCol, alpha: railA });
    g.moveTo(x1 + 0.5, 0).lineTo(x1 + 0.5, height).stroke({ width: 1.5, color: glowCol, alpha: railA });
  } else if (layoutStyle !== 'minimal-glass') {
    const railCol = layoutStyle === 'monolith-center' ? borderColor : KF_INK;
    const railA = layoutStyle === 'monolith-center' ? 0.65 : 0.2;
    g.moveTo(x0 - 0.5, 0).lineTo(x0 - 0.5, height).stroke({ width: 1.2, color: railCol, alpha: railA });
    g.moveTo(x1 + 0.5, 0).lineTo(x1 + 0.5, height).stroke({ width: 1.2, color: railCol, alpha: railA });
  }
}
