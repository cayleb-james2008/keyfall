import type { SkinConfig } from '../types/skin';
import { CORE_SKIN_PRESETS } from './presetsCore';
import { EXTENDED_SKIN_PRESETS } from './presetsExtended';

export const DEFAULT_SKIN_ID = 'obsidian-diamond';

export const SKIN_PRESETS: readonly SkinConfig[] = [
  ...CORE_SKIN_PRESETS,
  ...EXTENDED_SKIN_PRESETS,
];

export function getPresetById(id: string): SkinConfig {
  return SKIN_PRESETS.find((s) => s.id === id) ?? SKIN_PRESETS[0];
}
