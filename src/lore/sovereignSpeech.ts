import type { AccomplishmentTier } from '../core/accomplishment';
import type { DifficultySummary, SongSummary } from '../types/beatmap';
import type { GameResult } from '../types/replay';

export type VisemeFrame = 0 | 1 | 2 | 3;
export type SovereignMood = 'vigil' | 'speaking' | 'weaving' | 'triumph' | 'static';
export type HoloCharacter = 'sovereign' | 'kira' | 'vex' | 'sora' | 'zero';

export const SOVEREIGN_ASSETS = {
  visemes: [
    '/mascot/sovereign-holo-0.webp',
    '/mascot/sovereign-holo-1.webp',
    '/mascot/sovereign-holo-2.webp',
    '/mascot/sovereign-holo-3.webp',
  ] as const,
  moods: {
    vigil: '/mascot/sovereign-mood-vigil.webp',
    weaving: '/mascot/sovereign-mood-weaving.webp',
    triumph: '/mascot/sovereign-mood-triumph.webp',
    static: '/mascot/sovereign-mood-static.webp',
  } as const,
  wardens: {
    kira: '/mascot/warden-kira.webp',
    vex: '/mascot/warden-vex.webp',
    sora: '/mascot/warden-sora.webp',
    zero: '/mascot/warden-zero.webp',
  } as const,
  emblem: '/mascot/sovereign-emblem.webp',
  pedestal: '/mascot/sovereign-pedestal.webp',
  throneBackdrop: '/mascot/sanctum-throne-backdrop.webp',
  hero: '/mascot/sovereign-holo-hero.webp',
} as const;

const SILENCE_RE = /[\s.,;:!?—–\-…'"()[\]/·|]/;
const OPEN_VOWELS = new Set(['a', 'o']);
const MID_VOWELS = new Set(['e', 'i', 'u', 'y']);

export function charToViseme(ch: string | undefined, index = 0): VisemeFrame {
  if (!ch || SILENCE_RE.test(ch)) return 0;
  const c = ch.toLowerCase();
  if (OPEN_VOWELS.has(c)) {
    return index % 4 === 3 ? 2 : 3;
  }
  if (MID_VOWELS.has(c)) {
    return index % 5 === 4 ? 3 : 2;
  }
  if (/[a-z0-9]/.test(c)) {
    return index % 6 === 5 ? 2 : 1;
  }
  return 0;
}

export function audioEnergyToViseme(mid: number, bass: number, timeSec: number): VisemeFrame {
  const energy = Math.max(0, mid) * 0.72 + Math.max(0, bass) * 0.28;
  if (energy < 0.14) return 0;
  const sway = Math.sin(timeSec * 8.4) * 0.06;
  const v = energy + sway;
  if (v >= 0.56) return 3;
  if (v >= 0.34) return 2;
  return 1;
}

export function speakerToHoloCharacter(speaker: string): HoloCharacter {
  const s = speaker.toUpperCase();
  if (s.includes('KIRA')) return 'kira';
  if (s.includes('VEX')) return 'vex';
  if (s.includes('SORA')) return 'sora';
  if (s.includes('ZERO')) return 'zero';
  return 'sovereign';
}

export function tierToSovereignMood(tier: AccomplishmentTier): SovereignMood {
  if (tier === 'all-perfect' || tier === 'full-combo-s' || tier === 'full-combo') return 'triumph';
  if (tier === 'failed') return 'static';
  return 'vigil';
}

function hashId(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const FAST_LINES = [
  'The pulse runs swift here. Keep your wrists loose when the iron strings answer.',
  'A hurried hymn cuts clean—strike straight through the snare before it fades.',
] as const;

const HOLD_LINES = [
  'Let the voice linger beneath your fingers; releasing early breaks the vow.',
  'Long threads demand stillness. Hold the chord until the final shimmer dies.',
] as const;

const HEAVY_LINES = [
  'Four bare stems forged sharp. Answer the kick like a hammer on cold gilt.',
  'A cruel measure lies waiting. Trust your ear more than the glare ahead.',
] as const;

const CALM_LINES = [
  'Listen beneath the static. Even a quiet hymn hides four true bones.',
  'The Sanctum keeps this one warm. Walk its measures without haste.',
] as const;

export function getTrackWhisper(song: SongSummary, diff: DifficultySummary): string {
  const h = hashId(`${song.id}:${diff.id}`);
  if (diff.starRating >= 2.75) return HEAVY_LINES[h % HEAVY_LINES.length];
  if (diff.lnPercent >= 22) return HOLD_LINES[h % HOLD_LINES.length];
  if (diff.bpm >= 145) return FAST_LINES[h % FAST_LINES.length];
  return CALM_LINES[h % CALM_LINES.length];
}

export function getEditJourneyWhisper(song: SongSummary | null): string {
  if (!song) return 'Offer broken reels to the altar, and I will braid them into one unbroken vigil.';
  const tag = (song.themeTag ?? '').toUpperCase();
  if (tag.includes('WANDER') || tag.includes('PRESENCE')) {
    return 'Seven horizons stitched into one breath. Walk slowly and listen to every word.';
  }
  if (tag.includes('REDEMP') || tag.includes('ANIME')) {
    return 'Ash does not keep the crown forever. Begin again when the silence lifts.';
  }
  if (tag.includes('GRIT') || tag.includes('OBSESSION')) {
    return 'Heavy iron yields only to repetition. Carry the weight until the last bar bends.';
  }
  if (tag.includes('FAITH') || tag.includes('DIALOGUE')) {
    return 'Still water reflects the clearest vow. Hear the quiet voice between the strikes.';
  }
  return 'Chronicles braided into one unbroken vigil. Strike cleanly and let the speech linger.';
}

export function getResultsVerdict(result: GameResult, tier: AccomplishmentTier): string {
  const acc = `${result.accuracy.toFixed(2)}%`;
  const ur = `${result.unstableRate.toFixed(0)} UR`;
  if (tier === 'all-perfect') {
    return `Unblemished at ${acc} (${ur}). The iron crown inclines to your hands.`;
  }
  if (tier === 'full-combo-s') {
    return `Not a single string broke—${acc} held true across ${result.maxCombo} strikes.`;
  }
  if (tier === 'full-combo') {
    return `An unbroken vow at ${result.maxCombo}x combo. Now sharpen the timing beneath ${ur}.`;
  }
  if (tier === 'clear-high') {
    return `Well answered at ${acc}. Return when you are ready to leave no note silent.`;
  }
  if (tier === 'clear-pass') {
    return `You remained standing through the static at ${acc}. Listen closer to the kick.`;
  }
  return `The hymn slipped to silence at ${acc}. Breathe, steady your fingers, and try again.`;
}
