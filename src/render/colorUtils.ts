import type { JudgmentType } from '../types/replay';

export const FONT_DISPLAY = "'Space Grotesk Variable', system-ui, sans-serif";
export const FONT_MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

export const KF_GROUND = 0x050507;
export const KF_HIGHWAY = 0x07070a;
export const KF_SURFACE = 0x0c0c10;
export const KF_RAISED = 0x14141a;
export const KF_INK = 0xf4f2ed;
export const KF_MUTED = 0x9a9893;
export const KF_VERMILION = 0xff3d2e;
export const KF_CYAN = 0x38bdf8;
export const KF_OK = 0x22c55e;
export const KF_WARN = 0xf59e0b;

export function hexToNumber(hex: string, fallback = KF_CYAN): number {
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
  MAX: KF_CYAN,
  '300': KF_INK,
  '200': KF_OK,
  '100': KF_WARN,
  '50': 0xff7a45,
  MISS: KF_VERMILION,
};

export const JUDGMENT_LABELS: Record<JudgmentType, string> = {
  MAX: 'MARVELOUS',
  '300': 'PERFECT',
  '200': 'GREAT',
  '100': 'GOOD',
  '50': 'OK',
  MISS: 'MISS',
};
