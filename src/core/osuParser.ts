import type {
  CurveType,
  GameMode,
  HitSoundFlags,
  ManiaNote,
  ParsedBeatmap,
  StdSlider,
  TimingPoint,
  Vec2,
} from '../types/beatmap';
import { buildSliderPath } from './sliderPath';
import { extractOsz as extractOszRaw, type ExtractedOsz } from './osuSerializer';
export { serializeOsu } from './osuSerializer';
export type { ExtractedOsz };

const DEFAULT_COMBO_COLORS = ['#38BDF8', '#F59E0B', '#F8FAFC', '#34D399'];

function parseHitSound(mask: number): HitSoundFlags {
  return {
    normal: (mask & 1) !== 0 || mask === 0,
    whistle: (mask & 2) !== 0,
    finish: (mask & 4) !== 0,
    clap: (mask & 8) !== 0,
  };
}

function parseRgb(raw: string): string {
  const parts = raw.split(',').map((s) => Math.max(0, Math.min(255, Number(s.trim()) || 0)));
  if (parts.length < 3) return '#38BDF8';
  return (
    '#' +
    parts
      .slice(0, 3)
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function getBeatLengthAndSv(points: TimingPoint[], timeMs: number): { beatLengthMs: number; sv: number } {
  let beatLengthMs = 500;
  let sv = 1;
  for (const tp of points) {
    if (tp.timeMs > timeMs + 1) break;
    if (tp.uninherited) {
      beatLengthMs = tp.beatLengthMs > 0 ? tp.beatLengthMs : 500;
      sv = 1;
    } else {
      sv = tp.sliderVelocity;
    }
  }
  return { beatLengthMs, sv };
}

export function parseOsu(rawText: string): ParsedBeatmap {
  const lines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const formatMatch = lines[0]?.match(/osu file format v(\d+)/i);
  const formatVersion = formatMatch ? Number(formatMatch[1]) : 14;

  const map: ParsedBeatmap = {
    formatVersion,
    mode: 'mania',
    audioFilename: 'audio.ogg',
    previewTimeMs: 0,
    title: 'Untitled',
    titleUnicode: 'Untitled',
    artist: 'Unknown',
    artistUnicode: 'Unknown',
    creator: 'Keyfall',
    version: 'Normal',
    source: '',
    tags: [],
    beatmapId: 0,
    hp: 5,
    cs: 4,
    od: 7,
    ar: 8,
    sliderMultiplier: 1.4,
    sliderTickRate: 1,
    timingPoints: [],
    maniaNotes: [],
    stdObjects: [],
    lengthMs: 0,
    bpm: 120,
    comboColors: [...DEFAULT_COMBO_COLORS],
  };

  let section = '';
  const hitObjectLines: string[] = [];
  const customColors: string[] = [];
  let rawMode = 3;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.slice(1, -1);
      continue;
    }

    if (section === 'TimingPoints') {
      const p = line.split(',');
      if (p.length < 2) continue;
      const timeMs = Number(p[0]) || 0;
      const beatLengthRaw = Number(p[1]) || 500;
      const uninherited = p.length >= 7 ? Number(p[6]) === 1 : beatLengthRaw > 0;
      const sv = uninherited ? 1 : Math.max(0.1, Math.min(10, -100 / (beatLengthRaw || -100)));
      map.timingPoints.push({
        timeMs,
        beatLengthMs: uninherited ? Math.max(10, beatLengthRaw) : beatLengthRaw,
        meter: Math.max(1, Number(p[2]) || 4),
        sampleSet: Number(p[3]) || 1,
        sampleIndex: Number(p[4]) || 0,
        volume: Math.max(0, Math.min(100, Number(p[5]) || 100)),
        uninherited,
        effects: Number(p[7]) || 0,
        sliderVelocity: sv,
      });
      continue;
    }

    if (section === 'HitObjects') {
      hitObjectLines.push(line);
      continue;
    }

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();

    if (section === 'General') {
      if (key === 'AudioFilename') map.audioFilename = val;
      else if (key === 'PreviewTime') map.previewTimeMs = Math.max(0, Number(val) || 0);
      else if (key === 'Mode') rawMode = Number(val) || 0;
    } else if (section === 'Metadata') {
      if (key === 'Title') map.title = val;
      else if (key === 'TitleUnicode') map.titleUnicode = val;
      else if (key === 'Artist') map.artist = val;
      else if (key === 'ArtistUnicode') map.artistUnicode = val;
      else if (key === 'Creator') map.creator = val;
      else if (key === 'Version') map.version = val;
      else if (key === 'Source') map.source = val;
      else if (key === 'Tags') map.tags = val.split(/\s+/).filter(Boolean);
      else if (key === 'BeatmapID') map.beatmapId = Number(val) || 0;
    } else if (section === 'Difficulty') {
      if (key === 'HPDrainRate') map.hp = Number(val) || 5;
      else if (key === 'CircleSize') map.cs = Number(val) || 4;
      else if (key === 'OverallDifficulty') map.od = Number(val) || 7;
      else if (key === 'ApproachRate') map.ar = Number(val) || 8;
      else if (key === 'SliderMultiplier') map.sliderMultiplier = Math.max(0.4, Number(val) || 1.4);
      else if (key === 'SliderTickRate') map.sliderTickRate = Math.max(0.5, Number(val) || 1);
    } else if (section === 'Colours' && key.startsWith('Combo')) {
      customColors.push(parseRgb(val));
    }
  }

  if (customColors.length > 0) map.comboColors = customColors;
  map.mode = (rawMode === 3 ? 'mania' : 'std') as GameMode;
  map.timingPoints.sort((a, b) => a.timeMs - b.timeMs || (a.uninherited ? -1 : 1));

  const firstRed = map.timingPoints.find((t) => t.uninherited);
  if (firstRed && firstRed.beatLengthMs > 0) {
    map.bpm = Math.round((60000 / firstRed.beatLengthMs) * 100) / 100;
  }

  const keyCount = map.mode === 'mania' ? Math.max(1, Math.round(map.cs || 4)) : 4;
  let comboIndex = 0;
  let comboNumber = 0;
  let maxEndMs = 0;

  hitObjectLines.forEach((line, idx) => {
    const p = line.split(',');
    if (p.length < 5) return;
    const x = Number(p[0]) || 0;
    const y = Number(p[1]) || 0;
    const timeMs = Number(p[2]) || 0;
    const type = Number(p[3]) || 1;
    const hitSound = parseHitSound(Number(p[4]) || 0);

    if (map.mode === 'mania') {
      const lane = Math.max(0, Math.min(keyCount - 1, Math.floor((x * keyCount) / 512)));
      const isHold = (type & 128) !== 0;
      const tailParts = (p[5] ?? '').split(':');
      const endTimeMs = isHold ? Math.max(timeMs, Number(tailParts[0]) || timeMs) : null;
      const sampleSet = Number(isHold ? tailParts[1] : tailParts[0]) || 1;
      const volume = Number(isHold ? tailParts[4] : tailParts[3]) || 100;
      const note: ManiaNote = { id: idx, lane, timeMs, endTimeMs, hitSound, sampleSet, volume };
      map.maniaNotes.push(note);
      maxEndMs = Math.max(maxEndMs, endTimeMs ?? timeMs);
      return;
    }

    const newCombo = (type & 4) !== 0 || idx === 0;
    if (newCombo) {
      const skip = (type >> 4) & 7;
      comboIndex = (comboIndex + 1 + skip) % map.comboColors.length;
      comboNumber = 1;
    } else {
      comboNumber += 1;
    }

    if ((type & 2) !== 0 && p.length >= 8) {
      const curveParts = (p[5] ?? 'L').split('|');
      const curveType = (['L', 'P', 'B', 'C'].includes(curveParts[0]) ? curveParts[0] : 'B') as CurveType;
      const controlPoints: Vec2[] = [{ x, y }];
      for (let i = 1; i < curveParts.length; i++) {
        const [cx, cy] = curveParts[i].split(':').map(Number);
        if (Number.isFinite(cx) && Number.isFinite(cy)) controlPoints.push({ x: cx, y: cy });
      }
      const slides = Math.max(1, Number(p[6]) || 1);
      const pixelLength = Math.max(1, Number(p[7]) || 100);
      const { beatLengthMs, sv } = getBeatLengthAndSv(map.timingPoints, timeMs);
      const singleMs = (pixelLength / (100 * map.sliderMultiplier * sv)) * beatLengthMs;
      const durationMs = Math.max(1, singleMs * slides);
      const endTimeMs = timeMs + durationMs;
      const path = buildSliderPath(curveType, controlPoints, pixelLength);

      const tickInterval = beatLengthMs / Math.max(0.5, map.sliderTickRate);
      const tickTimesMs: number[] = [];
      for (let s = 0; s < slides; s++) {
        const sStart = timeMs + s * singleMs;
        for (let t = tickInterval; t < singleMs - 10; t += tickInterval) {
          tickTimesMs.push(sStart + t);
        }
      }

      const slider: StdSlider = {
        kind: 'slider',
        id: idx,
        x,
        y,
        timeMs,
        endTimeMs,
        newCombo,
        comboIndex,
        comboNumber,
        curveType,
        controlPoints,
        sampledPath: path.points,
        pathLengths: path.lengths,
        totalLength: path.totalLength,
        slides,
        pixelLength,
        durationMs,
        tickTimesMs,
        hitSound,
      };
      map.stdObjects.push(slider);
      maxEndMs = Math.max(maxEndMs, endTimeMs);
    } else if ((type & 8) !== 0) {
      const endTimeMs = Math.max(timeMs + 100, Number(p[5]) || timeMs + 1000);
      map.stdObjects.push({
        kind: 'spinner',
        id: idx,
        x: 256,
        y: 192,
        timeMs,
        endTimeMs,
        newCombo,
        comboIndex,
        comboNumber,
        hitSound,
      });
      maxEndMs = Math.max(maxEndMs, endTimeMs);
    } else {
      map.stdObjects.push({ kind: 'circle', id: idx, x, y, timeMs, newCombo, comboIndex, comboNumber, hitSound });
      maxEndMs = Math.max(maxEndMs, timeMs);
    }
  });

  map.maniaNotes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  map.stdObjects.sort((a, b) => a.timeMs - b.timeMs);
  map.lengthMs = maxEndMs;
  return map;
}

export function extractOsz(bytes: Uint8Array): ExtractedOsz {
  return extractOszRaw(bytes, parseOsu);
}
