"""Tests for edit_stitcher and edit_charts using real ffmpeg synthetic clips."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from backend import edit_stitcher
from backend.edit_charts import polish_edit_chart
from backend.edit_stitcher import stitch_clips_to_journey
from backend.map_qa import validate_and_repair
from backend.video_sync import probe_duration_ms


def _make_clip(path: Path, width: int, height: int, duration_s: float, volume: float) -> None:
    proc = subprocess.run(
        [
            "ffmpeg", "-nostdin", "-y",
            "-f", "lavfi", "-i", f"color=c=#182438:s={width}x{height}:r=30:d={duration_s}",
            "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=44100:duration={duration_s}",
            "-filter_complex", f"[1:a]volume={volume}[a]", "-map", "0:v", "-map", "[a]",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-shortest", str(path),
        ],
        capture_output=True, text=True, timeout=60, check=False,
    )
    assert proc.returncode == 0, proc.stderr[-300:]


def _probe_video_size(path: Path) -> tuple[int, int]:
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height", "-of", "json", str(path)],
        capture_output=True, text=True, timeout=20, check=True,
    )
    st = json.loads(proc.stdout)["streams"][0]
    return int(st["width"]), int(st["height"])


def test_stitch_clips_to_journey_real_ffmpeg(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(edit_stitcher, "CLIPS_DIR", tmp_path / "edit-clips")
    vert_clip, horiz_clip = tmp_path / "vert.mp4", tmp_path / "horiz.mp4"
    _make_clip(vert_clip, 640, 1136, 3.0, 0.25)
    _make_clip(horiz_clip, 1280, 720, 4.0, 0.90)

    song_dir = tmp_path / "journey"
    result = stitch_clips_to_journey(
        [
            {"id": "test-vert-1", "path": vert_clip, "title": "Opening", "creator": "creatorA",
             "quote": "Stay locked in", "segments": [{"start": 0.4, "end": 2.0, "text": "Stay locked in"}]},
            {"id": "test-horiz-2", "path": horiz_clip, "title": "The Drop", "creator": "creatorB",
             "quote": "Now we rise", "segments": [{"start": 0.5, "end": 3.2, "text": "Now we rise"}]},
        ],
        song_dir, crossfade_s=0.60,
    )

    video_out, audio_out, cover_out = song_dir / "video.mp4", song_dir / "audio.ogg", song_dir / "cover.jpg"
    assert video_out.exists() and video_out.stat().st_size > 1000
    assert audio_out.exists() and audio_out.stat().st_size > 1000
    assert cover_out.exists() and cover_out.stat().st_size > 500
    assert _probe_video_size(video_out) == (1280, 720)
    assert abs(probe_duration_ms(audio_out) - result["durationMs"]) <= 300
    assert result["clipCount"] == 2 and len(result["chapters"]) == 2
    assert result["chapters"][0]["startMs"] == 0 and result["chapters"][1]["startMs"] > 2000
    assert len(result["subtitles"]) == 2
    assert result["subtitles"][1]["startMs"] > result["chapters"][1]["startMs"]
    assert isinstance(result["crescendos"], list)


def test_polish_edit_chart_thins_whisper_preserves_climax() -> None:
    hit_objects = [f"{64 + ((t // 100) % 4) * 128},192,{t},1,0,0:0:0:0:" for t in range(1000, 3000, 100)]
    hit_objects.append("448,192,1550,128,0,2200:0:0:0:")
    hit_objects.extend(f"{64 + ((t // 125) % 4) * 128},192,{t},1,0,0:0:0:0:" for t in range(4000, 6000, 125))
    osu_text = "\n".join([
        "osu file format v14", "[General]", "AudioFilename: audio.ogg", "Mode: 3",
        "[Metadata]", "Title: Edit Test", "Artist: Theme", "Version: 4K Expert",
        "[Difficulty]", "HPDrainRate:5", "CircleSize:4", "OverallDifficulty:8", "ApproachRate:8",
        "[TimingPoints]", "0,500,4,2,0,100,1,0", "[HitObjects]", *hit_objects,
    ]) + "\n"
    subs = [
        {"startMs": 1000, "endMs": 3000, "text": "whisper...", "intensity": "whisper"},
        {"startMs": 4000, "endMs": 6000, "text": "ROAR!", "intensity": "climax"},
    ]
    crescendos = [{"startMs": 4000, "peakMs": 5000, "endMs": 6000, "energy": 2.0}]

    qa = validate_and_repair(polish_edit_chart(osu_text, "4K Expert", subs, crescendos), auto_repair=True)
    assert qa.valid, f"QA failed: {qa.issues}"
    in_ho, times_w, times_c, has_hold = False, [], [], False
    for line in qa.osu_text.splitlines():
        if line.strip() == "[HitObjects]":
            in_ho = True
        elif in_ho and line.strip():
            parts = line.split(",")
            t = int(parts[2])
            has_hold = has_hold or bool(int(parts[3]) & 128)
            if 1000 <= t < 3000:
                times_w.append(t)
            elif 4000 <= t < 6000:
                times_c.append(t)
    assert has_hold
    assert len(times_w) < 20 and len(times_c) >= 14
