import type { DifficultySummary, SongSummary, SongVisualSpec } from '../types/beatmap';
import type { SkinConfig } from '../types/skin';

export interface EffectiveSkinResult {
  skin: SkinConfig;
  isMapSkin: boolean;
}

export function resolveEffectiveSkin(
  globalSkin: SkinConfig,
  song: SongSummary | null | undefined,
  diff: DifficultySummary | null | undefined,
  useMapSkins: boolean,
): EffectiveSkinResult {
  const ms = diff?.mapSkin;
  if (!useMapSkins || !ms || !ms.colors?.lanes) {
    return { skin: globalSkin, isMapSkin: false };
  }
  const rawShape = ms.shape === 'orb' || ms.shape === 'diamond' ? ms.shape : 'diamond';
  const skin: SkinConfig = {
    id: ms.id || `map-${song?.id ?? 'track'}-${diff?.id ?? 'diff'}`,
    name: ms.name || `${song?.title ?? 'Map'} Skin`,
    description: `Auto-crafted contrast-locked skin for ${diff?.name ?? 'this difficulty'}.`,
    author: 'Keyfall AI',
    builtIn: false,
    shape: rawShape,
    keyStyle: ms.keyStyle ?? (rawShape === 'orb' ? 'glass-orb' : 'faceted-gem'),
    layoutStyle: ms.layoutStyle ?? globalSkin.layoutStyle ?? 'monolith-center',
    lnStyle: ms.lnStyle ?? globalSkin.lnStyle ?? 'beam',
    receptorYRatio: typeof ms.receptorYRatio === 'number' ? ms.receptorYRatio : globalSkin.receptorYRatio,
    stageAlpha: typeof ms.stageAlpha === 'number' ? ms.stageAlpha : globalSkin.stageAlpha,
    hitsoundPack: ms.hitsoundPack || globalSkin.hitsoundPack,
    colors: {
      lanes: ms.colors.lanes,
      laneAccents: ms.colors.laneAccents,
      receptorRim: ms.colors.receptorRim,
      receptorActive: ms.colors.receptorActive,
      stageBg: ms.colors.stageBg,
      stageBorder: ms.colors.stageBorder,
      comboText: ms.colors.comboText || '#F4F2ED',
      accent: ms.colors.accent,
      cursor: ms.colors.cursor || '#F4F2ED',
      cursorTrail: ms.colors.cursorTrail || ms.colors.lanes[0],
      approachRing: ms.colors.approachRing || ms.colors.accent,
      sliderBorder: ms.colors.sliderBorder || '#F4F2ED',
      sliderTrack: ms.colors.sliderTrack || ms.colors.stageBg,
      comboPalette: ms.colors.comboPalette?.length
        ? ms.colors.comboPalette
        : [ms.colors.lanes[0], ms.colors.accent],
    },
    assets: {},
    glowIntensity: typeof ms.glowIntensity === 'number' ? ms.glowIntensity : 0.74,
    noteHeightRatio: 1.0,
    laneWidthPx: typeof ms.laneWidthPx === 'number' ? ms.laneWidthPx : (globalSkin.laneWidthPx || 110),
  };
  return { skin, isMapSkin: true };
}

export function resolveSongVisuals(
  song: SongSummary | null | undefined,
  fallbackAccent = '#FF3D2E',
): SongVisualSpec {
  if (song?.visuals?.theme && song.visuals.primary) return song.visuals;
  return {
    theme: 'cover-halo',
    primary: '#38BDF8',
    secondary: '#F4F2ED',
    accent: fallbackAccent,
    bgTint: '#050507',
    bloom: 0.62,
    bpm: song?.bpm || 120,
  };
}
