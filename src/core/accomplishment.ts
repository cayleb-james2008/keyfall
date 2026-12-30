import type { GameResult, GradeType, HitEvent, JudgmentCounts, JudgmentType } from '../types/replay';
import { DEFAULT_MODS } from '../types/beatmap';

export type AccomplishmentTier =
  | 'all-perfect'
  | 'full-combo-s'
  | 'full-combo'
  | 'clear-high'
  | 'clear-pass'
  | 'failed';

export interface AccomplishmentInfo {
  tier: AccomplishmentTier;
  headline: string;
  stamp: string;
  subline: string;
  primary: string;
  secondary: string;
  glowRgba: string;
  durationMs: number;
  isAce: boolean;
}

const ACCOMPLISHMENT_META: Record<AccomplishmentTier, AccomplishmentInfo> = {
  'all-perfect': {
    tier: 'all-perfect', headline: 'HYMN PERFECTED', stamp: 'AP', subline: 'The Veiled Sovereign bows its iron crown',
    primary: '#E4DCCB', secondary: '#D6C390', glowRgba: 'rgba(214, 195, 144, 0.34)', durationMs: 2350, isAce: true,
  },
  'full-combo-s': {
    tier: 'full-combo-s', headline: 'UNBROKEN VOW', stamp: 'PFC', subline: 'Not a single key fell to silence',
    primary: '#D6C390', secondary: '#7F9DF2', glowRgba: 'rgba(214, 195, 144, 0.30)', durationMs: 2350, isAce: true,
  },
  'full-combo': {
    tier: 'full-combo', headline: 'CHAIN HELD', stamp: 'FC', subline: 'Four voices answered as one',
    primary: '#7F9DF2', secondary: '#E4DCCB', glowRgba: 'rgba(127, 157, 242, 0.28)', durationMs: 2100, isAce: false,
  },
  'clear-high': {
    tier: 'clear-high', headline: 'CHORD ANSWERED', stamp: 'CLEAR', subline: 'The Sanctum remembers your cadence',
    primary: '#94B594', secondary: '#E4DCCB', glowRgba: 'rgba(148, 181, 148, 0.26)', durationMs: 1850, isAce: false,
  },
  'clear-pass': {
    tier: 'clear-pass', headline: 'STILL BREATHING', stamp: 'PASS', subline: 'Heard faintly above the static',
    primary: '#D6C390', secondary: '#9B9589', glowRgba: 'rgba(214, 195, 144, 0.22)', durationMs: 1850, isAce: false,
  },
  failed: {
    tier: 'failed', headline: 'SILENCE CLAIMED', stamp: 'FAIL', subline: 'The score shattered beneath your hands',
    primary: '#DB786E', secondary: '#632927', glowRgba: 'rgba(219, 120, 110, 0.30)', durationMs: 1750, isAce: false,
  },
};

export function classifyAccomplishment(
  result: Pick<GameResult, 'mode' | 'passed' | 'failed' | 'accuracy' | 'grade' | 'judgments'>
): AccomplishmentInfo {
  const j = result.judgments;
  const total = j.MAX + j['300'] + j['200'] + j['100'] + j['50'] + j.MISS;
  if (!result.passed || result.failed) return ACCOMPLISHMENT_META.failed;
  if (
    j.MISS === 0 && j['50'] === 0 && j['100'] === 0 && j['200'] === 0 &&
    (result.mode === 'std' || j['300'] === 0) && (total > 0 || result.accuracy >= 100)
  ) return ACCOMPLISHMENT_META['all-perfect'];
  if (j.MISS === 0 && (result.grade === 'SS' || result.accuracy >= 98)) return ACCOMPLISHMENT_META['full-combo-s'];
  if (j.MISS === 0) return ACCOMPLISHMENT_META['full-combo'];
  if (result.grade === 'S' || result.grade === 'A') return ACCOMPLISHMENT_META['clear-high'];
  return ACCOMPLISHMENT_META['clear-pass'];
}

interface PreviewSpec {
  score: number; accuracy: number; grade: GradeType; maxCombo: number;
  judgments: JudgmentCounts; unstableRate: number; meanErrorMs: number;
  passed: boolean; failed: boolean; pattern: JudgmentType[];
}

const PREVIEW_SPECS: Record<AccomplishmentTier, PreviewSpec> = {
  'all-perfect': {
    score: 1000000, accuracy: 100, grade: 'SS', maxCombo: 320,
    judgments: { MAX: 320, '300': 0, '200': 0, '100': 0, '50': 0, MISS: 0 },
    unstableRate: 42.6, meanErrorMs: -0.4, passed: true, failed: false, pattern: ['MAX'],
  },
  'full-combo-s': {
    score: 984250, accuracy: 98.92, grade: 'S', maxCombo: 320,
    judgments: { MAX: 274, '300': 42, '200': 4, '100': 0, '50': 0, MISS: 0 },
    unstableRate: 68.4, meanErrorMs: 1.8, passed: true, failed: false, pattern: ['MAX', 'MAX', '300', 'MAX', '200'],
  },
  'full-combo': {
    score: 912400, accuracy: 94.35, grade: 'A', maxCombo: 320,
    judgments: { MAX: 210, '300': 76, '200': 22, '100': 10, '50': 2, MISS: 0 },
    unstableRate: 96.2, meanErrorMs: -3.2, passed: true, failed: false, pattern: ['MAX', '300', '200', '100', '50'],
  },
  'clear-high': {
    score: 846900, accuracy: 91.6, grade: 'A', maxCombo: 184,
    judgments: { MAX: 182, '300': 84, '200': 30, '100': 16, '50': 4, MISS: 4 },
    unstableRate: 118.5, meanErrorMs: 4.1, passed: true, failed: false, pattern: ['MAX', '300', '200', 'MISS', '100'],
  },
  'clear-pass': {
    score: 682150, accuracy: 81.4, grade: 'C', maxCombo: 72,
    judgments: { MAX: 118, '300': 76, '200': 54, '100': 38, '50': 18, MISS: 16 },
    unstableRate: 164.8, meanErrorMs: 8.6, passed: true, failed: false, pattern: ['300', '200', '100', '50', 'MISS'],
  },
  failed: {
    score: 214600, accuracy: 62.5, grade: 'D', maxCombo: 28,
    judgments: { MAX: 42, '300': 30, '200': 18, '100': 14, '50': 12, MISS: 32 },
    unstableRate: 212.0, meanErrorMs: -14.2, passed: false, failed: true, pattern: ['200', '100', 'MISS', '50', 'MISS'],
  },
};

export function buildPreviewOutroResult(
  tier: AccomplishmentTier,
  songTitle = 'Outro Preview',
  difficultyName = 'Expert'
): GameResult {
  const spec = PREVIEW_SPECS[tier];
  const hitEvents: HitEvent[] = Array.from({ length: 24 }, (_, i) => {
    const judgment = spec.pattern[i % spec.pattern.length];
    const errorMs = judgment === 'MISS' ? 0 : judgment === 'MAX' ? (i % 3 - 1) * 4 : (i % 2 === 0 ? 1 : -1) * (12 + (i % 5) * 6);
    const targetTimeMs = 1000 + i * 250;
    return { noteId: i + 1, lane: i % 4, targetTimeMs, hitTimeMs: targetTimeMs + errorMs, errorMs, judgment };
  });
  const now = Date.now();
  const mods = { ...DEFAULT_MODS };
  const difficultyId = `preview-${tier}`;
  return {
    songId: 'preview-outro', difficultyId, songTitle, difficultyName, mode: 'mania', mods,
    score: spec.score, accuracy: spec.accuracy, grade: spec.grade, maxCombo: spec.maxCombo,
    judgments: { ...spec.judgments }, hitEvents, unstableRate: spec.unstableRate, meanErrorMs: spec.meanErrorMs,
    failed: spec.failed, passed: spec.passed, completedAt: now,
    replay: {
      version: 1, songId: 'preview-outro', difficultyId, mode: 'mania', mods, rate: 1.0,
      createdAt: now, score: spec.score, accuracy: spec.accuracy, grade: spec.grade, maxCombo: spec.maxCombo, events: [],
    },
  };
}
