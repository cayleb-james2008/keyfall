import { unzipSync } from 'fflate';
import type { HitSoundFlags, ParsedBeatmap } from '../types/beatmap';

function encodeHitSound(hs: HitSoundFlags): number {
  let m = 0;
  if (hs.normal) m |= 1;
  if (hs.whistle) m |= 2;
  if (hs.finish) m |= 4;
  if (hs.clap) m |= 8;
  return m;
}

export function serializeOsu(map: ParsedBeatmap): string {
  const modeNum = map.mode === 'mania' ? 3 : 0;
  const out: string[] = [
    `osu file format v${map.formatVersion || 14}`,
    '',
    '[General]',
    `AudioFilename: ${map.audioFilename}`,
    'AudioLeadIn: 0',
    `PreviewTime: ${Math.round(map.previewTimeMs)}`,
    `Mode: ${modeNum}`,
    '',
    '[Metadata]',
    `Title:${map.title}`,
    `TitleUnicode:${map.titleUnicode || map.title}`,
    `Artist:${map.artist}`,
    `ArtistUnicode:${map.artistUnicode || map.artist}`,
    `Creator:${map.creator}`,
    `Version:${map.version}`,
    `Source:${map.source}`,
    `Tags:${map.tags.join(' ')}`,
    `BeatmapID:${map.beatmapId}`,
    '',
    '[Difficulty]',
    `HPDrainRate:${map.hp}`,
    `CircleSize:${map.cs}`,
    `OverallDifficulty:${map.od}`,
    `ApproachRate:${map.ar}`,
    `SliderMultiplier:${map.sliderMultiplier}`,
    `SliderTickRate:${map.sliderTickRate}`,
    '',
    '[TimingPoints]',
  ];

  for (const tp of map.timingPoints) {
    const bl = tp.uninherited ? tp.beatLengthMs : -100 / Math.max(0.1, tp.sliderVelocity);
    out.push(
      `${tp.timeMs},${Number(bl.toFixed(6))},${tp.meter},${tp.sampleSet},${tp.sampleIndex},${tp.volume},${tp.uninherited ? 1 : 0},${tp.effects}`
    );
  }

  out.push('', '[HitObjects]');
  if (map.mode === 'mania') {
    const keys = Math.max(1, Math.round(map.cs || 4));
    for (const n of map.maniaNotes) {
      const x = Math.floor((n.lane + 0.5) * (512 / keys));
      const hs = encodeHitSound(n.hitSound);
      if (n.endTimeMs !== null) {
        out.push(`${x},192,${Math.round(n.timeMs)},128,${hs},${Math.round(n.endTimeMs)}:0:0:0:0:`);
      } else {
        out.push(`${x},192,${Math.round(n.timeMs)},1,${hs},0:0:0:0:`);
      }
    }
  } else {
    for (const obj of map.stdObjects) {
      const hs = encodeHitSound(obj.hitSound);
      const nc = obj.newCombo ? 4 : 0;
      if (obj.kind === 'circle') {
        out.push(`${Math.round(obj.x)},${Math.round(obj.y)},${Math.round(obj.timeMs)},${1 | nc},${hs},0:0:0:0:`);
      } else if (obj.kind === 'slider') {
        const rest = obj.controlPoints.slice(1).map((pt) => `${Math.round(pt.x)}:${Math.round(pt.y)}`).join('|');
        const curve = rest ? `${obj.curveType}|${rest}` : obj.curveType;
        out.push(
          `${Math.round(obj.x)},${Math.round(obj.y)},${Math.round(obj.timeMs)},${2 | nc},${hs},${curve},${obj.slides},${Number(obj.pixelLength.toFixed(2))}`
        );
      } else {
        out.push(`256,192,${Math.round(obj.timeMs)},${8 | nc},${hs},${Math.round(obj.endTimeMs)},0:0:0:0:`);
      }
    }
  }
  return out.join('\n') + '\n';
}

export interface ExtractedOsz {
  beatmaps: Array<{ filename: string; content: string; parsed: ParsedBeatmap }>;
  audioFiles: Record<string, Uint8Array>;
  imageFiles: Record<string, Uint8Array>;
}

export function extractOsz(
  bytes: Uint8Array,
  parseFn: (text: string) => ParsedBeatmap
): ExtractedOsz {
  const files = unzipSync(bytes);
  const decoder = new TextDecoder('utf-8');
  const beatmaps: ExtractedOsz['beatmaps'] = [];
  const audioFiles: Record<string, Uint8Array> = {};
  const imageFiles: Record<string, Uint8Array> = {};

  for (const [name, data] of Object.entries(files)) {
    const lower = name.toLowerCase();
    if (lower.endsWith('.osu')) {
      const content = decoder.decode(data);
      beatmaps.push({ filename: name, content, parsed: parseFn(content) });
    } else if (lower.endsWith('.mp3') || lower.endsWith('.ogg') || lower.endsWith('.wav')) {
      audioFiles[name] = data;
    } else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') || lower.endsWith('.webp')) {
      imageFiles[name] = data;
    }
  }

  return { beatmaps, audioFiles, imageFiles };
}
