import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SOVEREIGN_ASSETS,
  audioEnergyToViseme,
  charToViseme,
  getEditJourneyWhisper,
  getResultsVerdict,
  getTrackWhisper,
  speakerToHoloCharacter,
  tierToSovereignMood,
} from '../../src/lore/sovereignSpeech';
import type { DifficultySummary, SongSummary } from '../../src/types/beatmap';
import type { GameResult } from '../../src/types/replay';

const BASE_SONG: SongSummary = {
  id: 'test-song',
  title: 'Echoes of Iron',
  artist: 'Test Artist',
  bpm: 132,
  lengthMs: 120000,
  previewTimeMs: 15000,
  source: 'soundcloud',
  audioUrl: '/audio.ogg',
  coverUrl: '/cover.jpg',
  difficulties: [],
};

const BASE_DIFF: DifficultySummary = {
  id: 'signature-4k',
  name: 'Signature 4K',
  mode: 'mania',
  starRating: 2.2,
  bpm: 132,
  lengthMs: 120000,
  objectCount: 400,
  lnPercent: 10,
  peakNps: 4.5,
  od: 6,
  ar: 8,
  cs: 4,
  hp: 4.5,
  osuUrl: '/chart.osu',
};

const BASE_RESULT: GameResult = {
  songId: 'test-song',
  songTitle: 'Echoes of Iron',
  difficultyId: 'signature-4k',
  difficultyName: 'Signature 4K',
  mode: 'mania',
  score: 985000,
  accuracy: 99.42,
  grade: 'S',
  maxCombo: 400,
  passed: true,
  failed: false,
  replay: {
    version: 1,
    songId: 'test-song',
    difficultyId: 'signature-4k',
    mode: 'mania',
    mods: {
      doubleTime: false, nightcore: false, halfTime: false, mirror: false,
      random: false, hidden: false, suddenDeath: false, relax: false,
      noFail: false, hardRock: false, easy: false, auto: false, rate: 1,
    },
    rate: 1,
    createdAt: Date.now(),
    score: 985000,
    accuracy: 99.42,
    grade: 'S',
    maxCombo: 400,
    events: [],
  },
  meanErrorMs: -2.1,
  unstableRate: 64.5,
  judgments: { MAX: 320, '300': 70, '200': 10, '100': 0, '50': 0, MISS: 0 },
  hitEvents: [],
  mods: {
    doubleTime: false, nightcore: false, halfTime: false, mirror: false,
    random: false, hidden: false, suddenDeath: false, relax: false,
    noFail: false, hardRock: false, easy: false, auto: false, rate: 1,
  },
  completedAt: Date.now(),
};

describe('sovereignSpeech', () => {
  it('maps characters to appropriate viseme frames', () => {
    expect(charToViseme(' ')).toBe(0);
    expect(charToViseme('.')).toBe(0);
    expect(charToViseme('—')).toBe(0);
    expect(charToViseme(undefined)).toBe(0);
    expect(charToViseme('m', 0)).toBe(1);
    expect(charToViseme('t', 1)).toBe(1);
    expect(charToViseme('e', 0)).toBe(2);
    expect(charToViseme('i', 1)).toBe(2);
    expect(charToViseme('a', 0)).toBe(3);
    expect(charToViseme('o', 1)).toBe(3);
  });

  it('maps audio spectrum energy from silence (0) to peak (3)', () => {
    expect(audioEnergyToViseme(0.0, 0.0, 0)).toBe(0);
    expect(audioEnergyToViseme(0.08, 0.1, 0)).toBe(0);
    expect(audioEnergyToViseme(0.24, 0.2, 0)).toBe(1);
    expect(audioEnergyToViseme(0.45, 0.35, 0)).toBe(2);
    expect(audioEnergyToViseme(0.85, 0.75, 0.1)).toBe(3);
  });

  it('maps speaker names and accomplishment tiers accurately', () => {
    expect(speakerToHoloCharacter('THE VEILED SOVEREIGN')).toBe('sovereign');
    expect(speakerToHoloCharacter('KIRA')).toBe('kira');
    expect(speakerToHoloCharacter('VEX')).toBe('vex');
    expect(speakerToHoloCharacter('SORA')).toBe('sora');
    expect(speakerToHoloCharacter('ZERO')).toBe('zero');

    expect(tierToSovereignMood('all-perfect')).toBe('triumph');
    expect(tierToSovereignMood('full-combo-s')).toBe('triumph');
    expect(tierToSovereignMood('full-combo')).toBe('triumph');
    expect(tierToSovereignMood('clear-high')).toBe('vigil');
    expect(tierToSovereignMood('clear-pass')).toBe('vigil');
    expect(tierToSovereignMood('failed')).toBe('static');
  });

  it('generates deterministic non-empty whispers and verdicts', () => {
    const w1 = getTrackWhisper(BASE_SONG, BASE_DIFF);
    const w2 = getTrackWhisper(BASE_SONG, BASE_DIFF);
    expect(w1).toBe(w2);
    expect(w1.length).toBeGreaterThan(20);

    const wFast = getTrackWhisper(BASE_SONG, { ...BASE_DIFF, bpm: 165 });
    expect(wFast.length).toBeGreaterThan(20);

    const wHeavy = getTrackWhisper(BASE_SONG, { ...BASE_DIFF, starRating: 3.1 });
    expect(wHeavy.length).toBeGreaterThan(20);

    expect(getEditJourneyWhisper(null).length).toBeGreaterThan(20);
    expect(getEditJourneyWhisper({ ...BASE_SONG, themeTag: 'WANDERLUST · PRESENCE' })).toContain('horizons');
    expect(getEditJourneyWhisper({ ...BASE_SONG, themeTag: 'REDEMPTION · ANIME' })).toContain('Begin again');
    expect(getEditJourneyWhisper({ ...BASE_SONG, themeTag: 'GRIT · OBSESSION' })).toContain('weight');
    expect(getEditJourneyWhisper({ ...BASE_SONG, themeTag: 'FAITH · DIALOGUE' })).toContain('Still water');

    expect(getResultsVerdict(BASE_RESULT, 'all-perfect')).toContain('99.42%');
    expect(getResultsVerdict(BASE_RESULT, 'failed')).toContain('silence');
  });

  it('references existing public mascot assets on disk', () => {
    const publicDir = join(process.cwd(), 'public');
    const urls = [
      ...SOVEREIGN_ASSETS.visemes,
      ...Object.values(SOVEREIGN_ASSETS.moods),
      ...Object.values(SOVEREIGN_ASSETS.wardens),
      SOVEREIGN_ASSETS.emblem,
      SOVEREIGN_ASSETS.pedestal,
      SOVEREIGN_ASSETS.throneBackdrop,
      SOVEREIGN_ASSETS.hero,
    ];
    for (const url of urls) {
      expect(existsSync(join(publicDir, url.replace(/^\//, ''))), `Missing asset: ${url}`).toBe(true);
    }
  });
});
