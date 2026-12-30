import type { JudgmentType } from '../types/replay';

export const FONT_DISPLAY = 'Saira, Archivo, system-ui, sans-serif';
export const FONT_MONO = '"Share Tech Mono", "JetBrains Mono", ui-monospace, monospace';

export const KAIROS_INK = 0xf4f4f2;
export const KAIROS_CYAN = 0x38bdf8;
export const KAIROS_EMBER = 0xff6a2b;
export const KAIROS_UP = 0x37b87c;
export const KAIROS_DOWN = 0xf0505b;

export function hexToNumber(hex: string, fallback = 0x38bdf8): number {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) ** 3;
}

export function easeOutBack(t: number): number {
  const c = clamp(t, 0, 1);
  const s = 1.70158;
  return 1 + (s + 1) * (c - 1) ** 3 + s * (c - 1) ** 2;
}

export const JUDGMENT_COLORS: Record<JudgmentType, number> = {
  MAX: KAIROS_CYAN,
  '300': KAIROS_INK,
  '200': KAIROS_UP,
  '100': 0xf5a524,
  '50': KAIROS_EMBER,
  MISS: KAIROS_DOWN,
};

export const JUDGMENT_LABELS: Record<JudgmentType, string> = {
  MAX: 'MARVELOUS',
  '300': 'PERFECT',
  '200': 'GREAT',
  '100': 'GOOD',
  '50': 'OK',
  MISS: 'MISS',
};
