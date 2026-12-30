export type NoteShape = 'bar' | 'orb' | 'arrow' | 'diamond';

export type KeyStyle = 'faceted-gem' | 'chevron-kite' | 'hollow-prism' | 'glass-orb' | 'vinyl-disc' | 'neon-ring';

export type StageLayoutStyle = 'monolith-center' | 'arcade-cab' | 'minimal-glass' | 'split-deck' | 'cinema-widescreen';

export type LnStyle = 'beam' | 'rail' | 'braid';

export type VisualMode = 'video' | 'album-glow' | 'minimal';

export type HitsoundPackId =
  | 'soft-thock'
  | 'crisp-click'
  | 'mech-switch'
  | 'arcade-synth'
  | 'taiko-wood';

export interface SkinColors {
  lanes: [string, string, string, string];
  laneAccents: [string, string, string, string];
  receptorRim: string;
  receptorActive: string;
  stageBg: string;
  stageBorder: string;
  comboText: string;
  accent: string;
  cursor: string;
  cursorTrail: string;
  approachRing: string;
  sliderBorder: string;
  sliderTrack: string;
  comboPalette: string[];
}

export interface SkinAssets {
  noteSprites?: Partial<Record<0 | 1 | 2 | 3, string>>;
  receptorSprite?: string;
  receptorActiveSprite?: string;
  lnBodySprite?: string;
  hitCircleSprite?: string;
  cursorSprite?: string;
  stageBackdrop?: string;
}

export interface SkinConfig {
  id: string;
  name: string;
  description: string;
  author: string;
  builtIn: boolean;
  shape: NoteShape;
  hitsoundPack: HitsoundPackId;
  colors: SkinColors;
  assets: SkinAssets;
  glowIntensity: number; // 0..1
  noteHeightRatio: number; // 0.3..1.4 for bar/arrow/orb scaling
  laneWidthPx: number; // base width in 1080p logical px
  keyStyle?: KeyStyle;
  layoutStyle?: StageLayoutStyle;
  lnStyle?: LnStyle;
  receptorYRatio?: number;
  stageAlpha?: number;
  referenceImageUrl?: string;
  createdAt?: number;
}
