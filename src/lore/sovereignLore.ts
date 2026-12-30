export const SOVEREIGN_TITLE = 'The Veiled Sovereign';
export const SOVEREIGN_EPITHET = 'Ruler of Keyfall · Weaver of the Four Keys';
export const PILGRIM_TITLE = 'The Fallen';

export interface FourKeyLoreEntry {
  key: 'D' | 'F' | 'J' | 'K';
  title: string;
  stem: string;
  desc: string;
}

export const FOUR_KEY_LORE: readonly FourKeyLoreEntry[] = [
  {
    key: 'D',
    title: 'THE PULSE',
    stem: 'Bass & Kick',
    desc: 'The first iron string drawn from the abyss. It carries the heartbeat of the floor and demands a heavy, unhurried strike.',
  },
  {
    key: 'F',
    title: 'THE CRACK',
    stem: 'Snare & Percussion',
    desc: 'Sharp as bone struck against stone. When the Sovereign snaps the middle air, hesitation fractures the whole hymn.',
  },
  {
    key: 'J',
    title: 'THE VOICE',
    stem: 'Vocals & Lead',
    desc: 'The thread that survived the Sundering. Follow its cry through the static, for it remembers the song before it fell.',
  },
  {
    key: 'K',
    title: 'THE SPARK',
    stem: 'Hi-Hat & Synth',
    desc: 'Cold gilt dust cast across the outer lane. Quick fingers catch its shimmer before it dissolves back into silence.',
  },
];

export interface LoreTablet {
  id: string;
  roman: string;
  title: string;
  epithet: string;
  unlockHint: string;
  inscription: string;
}

export const LORE_TABLETS: readonly LoreTablet[] = [
  {
    id: 'crown-of-twelve-chimes',
    roman: 'I',
    title: 'Crown of Twelve Chimes',
    epithet: 'Relic of the High Seat',
    unlockHint: 'Granted at the Sanctum Threshold',
    inscription:
      'Forged from twelve bells that refused to crack when the old world went quiet. It weighs lightly upon the Sovereign’s brow, yet every hymn etched inside Keyfall must first pass beneath its cold gilt rim.',
  },
  {
    id: 'blindfold-of-pure-hearing',
    roman: 'II',
    title: 'The Blindfold of Pure Hearing',
    epithet: 'Instrument of the Weaver',
    unlockHint: 'Granted at the Sanctum Threshold',
    inscription:
      'Silk steeped in ash and drawn tight across the Sovereign’s eyes. Denied sight, the mind turned wholly to vibration—tearing every song offered to the altar into four bare bones so The Fallen might strike what the dead only hear.',
  },
  {
    id: 'oath-of-the-fallen',
    roman: 'III',
    title: 'Oath of the Fallen',
    epithet: 'Brand of the Pilgrim',
    unlockHint: 'Granted at the Sanctum Threshold',
    inscription:
      'You did not enter the Sanctum as a master, nor even as a guest. You crawled from the static with four bare keys in your palms and swore to answer every note the Sovereign lays before you.',
  },
  {
    id: 'four-iron-strings',
    roman: 'IV',
    title: 'The Four Iron Strings',
    epithet: 'Liturgy of the Lanes',
    unlockHint: 'Granted at the Sanctum Threshold',
    inscription:
      'Pulse, Crack, Voice, and Spark. Before Keyfall, melodies wandered lawlessly through the dark. The Veiled Sovereign bound them to four straight rails of cold iron, that even a mortal hand might weigh eternity in milliseconds.',
  },
  {
    id: 'remembrance-stitched-elegies',
    roman: 'V',
    title: 'Remembrance of the Stitched Elegies',
    epithet: 'Fragment of the First Clear',
    unlockHint: 'Clear any song in the Sanctum',
    inscription:
      'No chart woven by the Sovereign is truly finished until living hands bleed tempo into it. When you strike the final bar and remain standing, the stitched fragments fuse into memory and the Sanctum grows slightly warmer.',
  },
  {
    id: 'sigil-unbroken-vow',
    roman: 'VI',
    title: 'Sigil of the Unbroken Vow',
    epithet: 'Mark of the Unshaken Hand',
    unlockHint: 'Achieve a Full Combo or S rank',
    inscription:
      'To walk an entire hymn without letting a single note fall to silence is a quiet heresy. The iron strings hum long after the last key rises, acknowledging a pilgrim who did not flinch when the choir grew cruel.',
  },
  {
    id: 'chalice-perfected-hymn',
    roman: 'VII',
    title: 'Chalice of the Perfected Hymn',
    epithet: 'Vessel of Gilt Silence',
    unlockHint: 'Earn an SS rank',
    inscription:
      'Few ever drink from the still surface of an unblemished score. When every strike lands in dead center and no shadow clings to the judgment line, even the blindfolded Sovereign tilts its crown in reluctant reverence.',
  },
  {
    id: 'ashes-rival-choir',
    roman: 'VIII',
    title: 'Ashes of the Rival Choir',
    epithet: 'Cinder of Era II',
    unlockHint: 'Reach Era II and face the Wardens',
    inscription:
      'Before you came, four Wardens kept the Sovereign’s gates—KIRA of the Swift Blade, VEX of the True Measure, SORA of the Fevered Tide, and ZERO of the Quiet End. Break one, and their echoes turn to ash beneath your heel.',
  },
];

const ALWAYS_UNLOCKED_IDS = [
  'crown-of-twelve-chimes',
  'blindfold-of-pure-hearing',
  'oath-of-the-fallen',
  'four-iron-strings',
] as const;

export interface LoreUnlockStats {
  totalCleared: number;
  hasFcOrS: boolean;
  hasSs: boolean;
  era: number;
}

export function getUnlockedTabletIds(stats: LoreUnlockStats): ReadonlySet<string> {
  const unlocked = new Set<string>(ALWAYS_UNLOCKED_IDS);
  if (stats.totalCleared >= 1) unlocked.add('remembrance-stitched-elegies');
  if (stats.hasFcOrS) unlocked.add('sigil-unbroken-vow');
  if (stats.hasSs) unlocked.add('chalice-perfected-hymn');
  if (stats.era >= 2) unlocked.add('ashes-rival-choir');
  return unlocked;
}

export const SOVEREIGN_FORGE_WHISPERS: readonly string[] = [
  'Listening beneath the static for the four bare bones…',
  'Binding stray rhythm to iron rails of Pulse, Crack, Voice, and Spark…',
  'The blindfold hides the glare; only the transient remains.',
  'Stitching fractured measures into a hymn your hands can bear…',
  'Weighing every downbeat against the silence of the Sanctum…',
  'A song remembers its maker, but a chart remembers who survived it.',
];
