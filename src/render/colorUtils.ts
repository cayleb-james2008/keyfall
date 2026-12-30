import type { JudgmentType } from '../types/replay';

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
  MAX: 0x38bdf8,
  '300': 0xf8fafc,
  '200': 0x34d399,
  '100': 0xfbbf24,
  '50': 0xfb923c,
  MISS: 0xf43f5e,
};

export const JUDGMENT_LABELS: Record<JudgmentType, string> = {
  MAX: 'MARVELOUS',
  '300': 'PERFECT',
  '200': 'GREAT',
  '100': 'GOOD',
  '50': 'OK',
  MISS: 'MISS',
};
