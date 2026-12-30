import { describe, expect, it } from 'vitest';
import { extractOsz, parseOsu, serializeOsu } from '../../src/core/osuParser';
import { strToU8, zipSync } from 'fflate';

const SAMPLE_MANIA_OSU = `osu file format v14

[General]
AudioFilename: audio.ogg
PreviewTime: 12000
Mode: 3

[Metadata]
Title:Test Track
TitleUnicode:Test Track
Artist:Keyfall Synth
ArtistUnicode:Keyfall Synth
Creator:Keyfall
Version:4K Hard
Source:original
Tags:synth 4k
BeatmapID:101

[Difficulty]
HPDrainRate:6
CircleSize:4
OverallDifficulty:8
ApproachRate:8
SliderMultiplier:1.4
SliderTickRate:1

[TimingPoints]
0,400,4,1,0,100,1,0
2000,-50,4,1,0,100,0,0

[HitObjects]
64,192,1000,1,0,0:0:0:0:
192,192,1200,128,2,1600:0:0:0:0:
320,192,2000,1,4,0:0:0:0:
448,192,2200,1,8,0:0:0:0:
`;

const SAMPLE_STD_OSU = `osu file format v14

[General]
AudioFilename: audio.ogg
PreviewTime: 5000
Mode: 0

[Metadata]
Title:Std Test
Artist:Keyfall
Creator:Keyfall
Version:Standard Normal

[Difficulty]
HPDrainRate:5
CircleSize:4
OverallDifficulty:7
ApproachRate:8
SliderMultiplier:1.6
SliderTickRate:2

[TimingPoints]
0,500,4,1,0,100,1,0

[HitObjects]
120,150,1000,5,0,0:0:0:0:
200,200,1500,2,0,B|260:120|320:200,2,140
256,192,3500,12,0,5000,0:0:0:0:
`;

describe('osuParser & serializer', () => {
  it('parses and round-trips 4K Mania beatmap including LN and green SV', () => {
    const parsed = parseOsu(SAMPLE_MANIA_OSU);
    expect(parsed.mode).toBe('mania');
    expect(parsed.bpm).toBe(150);
    expect(parsed.timingPoints).toHaveLength(2);
    expect(parsed.timingPoints[0].uninherited).toBe(true);
    expect(parsed.timingPoints[1].uninherited).toBe(false);
    expect(parsed.timingPoints[1].sliderVelocity).toBeCloseTo(2.0, 4);

    expect(parsed.maniaNotes).toHaveLength(4);
    expect(parsed.maniaNotes.map((n) => n.lane)).toEqual([0, 1, 2, 3]);
    expect(parsed.maniaNotes[1].endTimeMs).toBe(1600);
    expect(parsed.maniaNotes[1].hitSound.whistle).toBe(true);
    expect(parsed.maniaNotes[2].hitSound.finish).toBe(true);
    expect(parsed.maniaNotes[3].hitSound.clap).toBe(true);

    const reparsed = parseOsu(serializeOsu(parsed));
    expect(reparsed.maniaNotes).toHaveLength(4);
    expect(reparsed.maniaNotes.map((n) => n.lane)).toEqual([0, 1, 2, 3]);
    expect(reparsed.maniaNotes[1].endTimeMs).toBe(1600);
    expect(reparsed.timingPoints[1].sliderVelocity).toBeCloseTo(2.0, 3);
  });

  it('parses osu! Standard circles, Bezier sliders, and spinners', () => {
    const parsed = parseOsu(SAMPLE_STD_OSU);
    expect(parsed.mode).toBe('std');
    expect(parsed.stdObjects).toHaveLength(3);

    const [circle, slider, spinner] = parsed.stdObjects;
    expect(circle.kind).toBe('circle');
    expect(slider.kind).toBe('slider');
    if (slider.kind === 'slider') {
      expect(slider.slides).toBe(2);
      expect(slider.sampledPath.length).toBeGreaterThan(5);
      expect(slider.durationMs).toBeGreaterThan(0);
      expect(slider.tickTimesMs.length).toBeGreaterThan(0);
    }
    expect(spinner.kind).toBe('spinner');
    if (spinner.kind === 'spinner') {
      expect(spinner.endTimeMs).toBe(5000);
    }
  });

  it('extracts .osz zip bundles', () => {
    const zipBytes = zipSync({
      'test.osu': strToU8(SAMPLE_MANIA_OSU),
      'audio.ogg': new Uint8Array([1, 2, 3, 4]),
      'bg.jpg': new Uint8Array([5, 6, 7]),
    });
    const extracted = extractOsz(zipBytes);
    expect(extracted.beatmaps).toHaveLength(1);
    expect(extracted.beatmaps[0].parsed.title).toBe('Test Track');
    expect(extracted.audioFiles['audio.ogg']).toHaveLength(4);
    expect(extracted.imageFiles['bg.jpg']).toHaveLength(3);
  });
});
