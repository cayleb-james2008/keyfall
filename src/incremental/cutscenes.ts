import type { CutsceneScript, EraNumber } from './types';

export const CUTSCENES: Record<EraNumber, CutsceneScript> = {
  1: {
    era: 1,
    id: 'era-1-signal',
    title: 'Sanctum Threshold',
    rival: 'THE VEILED SOVEREIGN',
    subtitle: 'Rite of the Four Keys',
    plateUrl: '/mascot/sanctum-throne-backdrop.webp',
    accent: '#7F9DF2',
    rootFreqHz: 55.0,
    beats: [
      {
        speaker: 'THE VEILED SOVEREIGN',
        role: 'SANCTUM THRESHOLD · I',
        text: 'Step forward, Fallen. My blindfold spares me the glare, leaving only the four iron bones inside every hymn—Pulse, Crack, Voice, and Spark.',
        accent: '#7F9DF2',
      },
      {
        speaker: 'THE VEILED SOVEREIGN',
        role: 'THE HEX TREE',
        text: 'Each note you strike yields Pulse. Offer it to the Hex Tree to wake Gold Notes, Fever Mode, and the silent Phantom Decks.',
        accent: '#D6C390',
      },
      {
        speaker: 'THE VEILED SOVEREIGN',
        role: 'WARDENS OF THE FOUR CHOIRS',
        text: 'Four Wardens guard the ascent beyond this door: KIRA, VEX, SORA, and ZERO. Answer my scores and break their bars one by one.',
        accent: '#DB786E',
      },
    ],
  },
  2: {
    era: 2,
    id: 'era-2-kira',
    title: 'KIRA',
    rival: 'KIRA',
    subtitle: 'Speed Duel',
    plateUrl: '/covers/stairs.jpg',
    accent: '#FF3D2E',
    rootFreqHz: 61.74,
    beats: [
      {
        speaker: 'KIRA',
        role: 'RIVAL · SPEED DUEL',
        text: 'Fast hands on the warmup track. Let us see if your combo holds when the Fever bar climbs.',
        accent: '#FF3D2E',
      },
      {
        speaker: 'KIRA',
        role: 'GOLD SURGE',
        text: 'Watch for Gold Notes on the highway—each one hits for 5× Pulse and chunks my Rival Bar twice as fast.',
        accent: '#38BDF8',
      },
      {
        speaker: 'KIRA',
        role: 'STAGE CLEARED',
        text: 'Fair win. Slot your best clears into Phantom Decks and bring that speed to VEX.',
        accent: '#FF3D2E',
      },
    ],
  },
  3: {
    era: 3,
    id: 'era-3-vex',
    title: 'VEX',
    rival: 'VEX',
    subtitle: 'Pattern Trial',
    plateUrl: '/covers/reel.jpg',
    accent: '#38BDF8',
    rootFreqHz: 65.41,
    beats: [
      {
        speaker: 'VEX',
        role: 'RIVAL · PATTERN TRIAL',
        text: 'KIRA tests speed. I test clean charts. Spam walls crumble on contact here.',
        accent: '#38BDF8',
      },
      {
        speaker: 'VEX',
        role: 'CHART MASTERY',
        text: 'Build clean four-lane patterns, clear your own custom chart at 90% or better, and your Phantom Decks will sing.',
        accent: '#38BDF8',
      },
      {
        speaker: 'VEX',
        role: 'STAGE CLEARED',
        text: 'Your accuracy held under pressure. Charge your Fever Mode and step onto SORA’s stage.',
        accent: '#FF3D2E',
      },
    ],
  },
  4: {
    era: 4,
    id: 'era-4-sora',
    title: 'SORA',
    rival: 'SORA',
    subtitle: 'Fever Showdown',
    plateUrl: '/covers/overpass.jpg',
    accent: '#FF3D2E',
    rootFreqHz: 73.42,
    beats: [
      {
        speaker: 'SORA',
        role: 'RIVAL · FEVER SHOWDOWN',
        text: 'Chain Arcs lighting up all four lanes—now the whole hall can feel your rhythm.',
        accent: '#FF3D2E',
      },
      {
        speaker: 'SORA',
        role: 'ASCEND CORE',
        text: 'At 24K Pulse, the Ascend Core wakes up. Trade your run for permanent Cores and every future hit scales higher.',
        accent: '#F4F2ED',
      },
      {
        speaker: 'SORA',
        role: 'FINAL STAGE',
        text: 'Only ZERO stands above this arena. Bring Rival Breaker and full Fever when you go up.',
        accent: '#FF3D2E',
      },
    ],
  },
  5: {
    era: 5,
    id: 'era-5-zero',
    title: 'ZERO',
    rival: 'ZERO',
    subtitle: 'Final Boss',
    plateUrl: '/covers/stairs.jpg',
    accent: '#F4F2ED',
    rootFreqHz: 49.0,
    beats: [
      {
        speaker: 'ZERO',
        role: 'RIVAL · FINAL BOSS',
        text: 'Zero wasted notes. You broke four Rivals and brought the entire Hex Tree to the top stage.',
        accent: '#F4F2ED',
      },
      {
        speaker: 'ZERO',
        role: 'ENDLESS CLIMB',
        text: 'Every custom chart you verify, every Phantom Deck, and every Ascend Core now stacks with no ceiling.',
        accent: '#38BDF8',
      },
      {
        speaker: 'ZERO',
        role: 'KEYFALL CROWN',
        text: 'The stage is yours. Keep ascending, keep mapping, and push Keyfall as high as your hands can take it.',
        accent: '#FF3D2E',
      },
    ],
  },
};

export function getCutsceneScript(era: EraNumber): CutsceneScript {
  return CUTSCENES[era] ?? CUTSCENES[1];
}
