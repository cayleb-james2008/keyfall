"""Unit and API tests for Keyfall AI backend."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient
from PIL import Image

from backend import app as backend_app
from backend import config
from backend.audio_ingest import IngestError, ingest_upload, safe_song_dir, validate_media_url
from backend.map_qa import validate_and_repair
from backend.mapper_musical import generate_mania_dsp, generate_std_dsp
from backend.skin_forge import ensure_min_lightness, extract_palette, generate_skin_from_references, rgb_to_oklch
from backend.timing_analyzer import analyze_timing


def _make_test_wav(path: Path, bpm: float = 128.0, duration_s: float = 6.0) -> Path:
    sr = 22050
    n = int(sr * duration_s)
    t = np.arange(n, dtype=np.float32) / sr
    beat_s = 60.0 / bpm
    env = np.zeros(n, dtype=np.float32)
    b = 0.0
    while b < duration_s:
        idx = int(b * sr)
        span = min(int(0.18 * sr), n - idx)
        if span > 0:
            env[idx : idx + span] += np.exp(-np.arange(span) / (0.04 * sr))
        b += beat_s
    sig = 0.6 * np.sin(2.0 * np.pi * 110.0 * t) * env + 0.12 * np.sin(2.0 * np.pi * 440.0 * t)
    sf.write(str(path), sig, sr, subtype="PCM_16")
    return path


def _make_test_png(color: tuple[int, int, int]) -> bytes:
    img = Image.new("RGB", (64, 64), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_validate_media_url_and_traversal():
    assert validate_media_url("https://soundcloud.com/artist/track").startswith("https://")
    assert validate_media_url("https://youtu.be/dQw4w9WgXcQ").startswith("https://")
    with pytest.raises(IngestError):
        validate_media_url("file:///etc/passwd")
    with pytest.raises(IngestError):
        validate_media_url("https://evil.example.com/song.mp3")
    with pytest.raises(IngestError):
        safe_song_dir("../escape")
    with pytest.raises(IngestError):
        safe_song_dir("a/b")


def test_ingest_upload_and_reject_empty(tmp_path: Path):
    wav = _make_test_wav(tmp_path / "kick.wav", bpm=128.0, duration_s=5.0)
    ingested = ingest_upload("kick.wav", wav.read_bytes(), title="Kick Test", artist="QA", base_dir=tmp_path)
    assert ingested.audio_path.exists()
    assert ingested.cover_path.exists()
    assert ingested.duration_ms >= 4500
    with pytest.raises(IngestError):
        ingest_upload("empty.wav", b"", base_dir=tmp_path)
    with pytest.raises(IngestError):
        ingest_upload("bad.exe", b"nope", base_dir=tmp_path)


def test_timing_and_dsp_mappers(tmp_path: Path):
    wav = _make_test_wav(tmp_path / "groove.wav", bpm=128.0, duration_s=8.0)
    timing = analyze_timing(wav)
    assert 75.0 <= timing.bpm <= 215.0
    assert len(timing.energy_curve) == 64

    mania = generate_mania_dsp(wav, "Groove", "QA", "Hard", timing=timing)
    qa_m = validate_and_repair(mania.osu_text, auto_repair=True)
    assert qa_m.valid
    assert qa_m.mode == "mania"
    assert qa_m.object_count > 5
    assert qa_m.stars > 0.0

    std = generate_std_dsp(wav, "Groove", "QA", "Normal", timing=timing)
    qa_s = validate_and_repair(std.osu_text, auto_repair=True)
    assert qa_s.valid
    assert qa_s.mode == "standard"
    assert qa_s.object_count > 5


def test_map_qa_repairs_planted_defects():
    broken = """osu file format v14

[General]
AudioFilename: audio.ogg
Mode: 3

[Difficulty]
HPDrainRate:6
CircleSize:4
OverallDifficulty:7
ApproachRate:5

[TimingPoints]
-50,-500,4,2,0,80,1,0
nan,0,4,2,0,80,0,0

[HitObjects]
64,192,-100,1,0,0:0:0:0:
64,192,1000,128,0,900:0:0:0:0:
64,192,1000,1,0,0:0:0:0:
192,192,1200,1,0,0:0:0:0:
320,192,1400,128,0,2000:0:0:0:0:
320,192,1600,1,0,0:0:0:0:
nan,192,2000,1,0,0:0:0:0:
"""
    report = validate_and_repair(broken, auto_repair=True)
    assert report.valid
    assert report.repaired
    assert len(report.repairs) >= 4
    assert report.object_count >= 3
    assert report.stars > 0.0


def test_skin_forge_palette_and_contrast(tmp_path: Path):
    dark_png = _make_test_png((18, 20, 45))
    palette = extract_palette([dark_png])
    assert palette["laneOuter"].startswith("#")
    assert palette["laneInner"].startswith("#")
    rgb = ensure_min_lightness((20, 20, 30), min_L=0.68)
    L, _, _ = rgb_to_oklch(rgb)
    assert L >= 0.65

    meta = generate_skin_from_references("Midnight Test", [dark_png], shape="orb", skins_dir=tmp_path)
    assert meta["id"] == "midnight-test"
    assert (tmp_path / "midnight-test" / "note-outer.png").exists()
    assert (tmp_path / "midnight-test" / "cursor.png").exists()


def test_api_routes_and_headers(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "lib")
    monkeypatch.setattr(config, "SKINS_DATA_DIR", tmp_path / "skins")
    config.ensure_dirs()
    client = TestClient(backend_app.app)

    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    # Reject disallowed Origin on mutating endpoint.
    r_bad = client.post("/api/maps/generate", headers={"Origin": "https://evil.example"})
    assert r_bad.status_code == 403

    r_lib = client.get("/api/library")
    assert r_lib.status_code == 200
    assert "songs" in r_lib.json()

    # Upload a tiny WAV and generate with fast DSP engine.
    wav = _make_test_wav(tmp_path / "api_test.wav", bpm=124.0, duration_s=5.0)
    r_gen = client.post(
        "/api/maps/generate",
        files={"file": ("api_test.wav", wav.read_bytes(), "audio/wav")},
        data={"modes": "mania", "difficulties": "Normal", "engine": "dsp"},
    )
    assert r_gen.status_code == 200
    job_id = r_gen.json()["job_id"]
    assert job_id

    # Generate a skin from a PNG reference.
    png = _make_test_png((230, 85, 50))
    r_skin = client.post(
        "/api/skins/generate",
        files={"images": ("ref.png", png, "image/png")},
        data={"name": "Ember Test", "shape": "diamond"},
    )
    assert r_skin.status_code == 200
    assert r_skin.json()["skin"]["id"] == "ember-test"

    # Invalid .osz upload rejected cleanly.
    r_osz = client.post(
        "/api/maps/import-osz",
        files={"file": ("bad.osz", b"not-a-zip", "application/octet-stream")},
    )
    assert r_osz.status_code == 400


def test_corrupt_upload_cleanup_and_sanitized_error(tmp_path: Path):
    with pytest.raises(IngestError) as exc:
        ingest_upload("corrupt_fake.mp3", b"not real audio data", base_dir=tmp_path)
    msg = str(exc.value)
    assert "/home/" not in msg
    assert "valid MP3" in msg
    # No leftover empty song folders.
    assert list(tmp_path.iterdir()) == []


def test_parse_modes_both_and_osz_bpm_preservation(tmp_path: Path, monkeypatch):
    assert backend_app._parse_modes("both") == ["mania", "standard"]
    assert backend_app._parse_modes("4k,std") == ["mania", "standard"]
    assert backend_app._parse_modes("standard") == ["standard"]

    # Build a minimal valid .osz archive with 136.0 BPM and verify import preserves it.
    from backend.library import import_osz_bytes
    wav = _make_test_wav(tmp_path / "bpm_test.wav", bpm=136.0, duration_s=5.0)
    osu_content = """osu file format v14

[General]
AudioFilename: audio.wav
Mode: 3

[Metadata]
Title:BPM Test
Artist:QA
Version:4K Normal

[Difficulty]
HPDrainRate:6
CircleSize:4
OverallDifficulty:7
ApproachRate:5

[TimingPoints]
120,441.1764705882353,4,2,0,80,1,0
1000,-100,4,2,0,80,0,0

[HitObjects]
64,192,1000,1,0,0:0:0:0:
192,192,1500,1,0,0:0:0:0:
320,192,2000,1,0,0:0:0:0:
"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("audio.wav", wav.read_bytes())
        zf.writestr("test.osu", osu_content)
    meta = import_osz_bytes(buf.getvalue(), base_dir=tmp_path / "osz_lib")
    assert meta["bpm"] == 136.0


def test_generate_both_modes_via_api(tmp_path: Path, monkeypatch):
    import asyncio
    from backend.job_runner import run_generation_job
    from backend.jobs import create_job

    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "lib")
    monkeypatch.setattr(config, "SKINS_DATA_DIR", tmp_path / "skins")
    config.ensure_dirs()
    wav = _make_test_wav(tmp_path / "both_test.wav", bpm=128.0, duration_s=6.0)

    job = create_job()
    asyncio.run(
        run_generation_job(
            job.job_id,
            None,
            "both_test.wav",
            wav.read_bytes(),
            "Both Test",
            "QA",
            backend_app._parse_modes("both"),
            ["Normal", "Hard"],
            "dsp",
            "balanced",
        )
    )
    assert job.status == "done"

    client = TestClient(backend_app.app)
    songs = client.get("/api/library").json()["songs"]
    assert len(songs) == 1
    diffs = songs[0]["difficulties"]
    modes_found = {d["mode"] for d in diffs}
    assert modes_found == {"mania", "standard"}
    # Verify monotonic star sorting within each mode.
    for mode in ("mania", "standard"):
        stars = [d["stars"] for d in diffs if d["mode"] == mode]
        assert stars == sorted(stars)
        assert all("BeatSync v2" in d["engine"] for d in diffs if d["mode"] == mode)


def test_upgrade_neural_endpoint_validation(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "lib")
    config.ensure_dirs()
    client = TestClient(backend_app.app)
    r_bad = client.post("/api/library/..%2Fescape/upgrade-neural")
    assert r_bad.status_code in (400, 404)
    r_missing = client.post("/api/library/nonexistent-song/upgrade-neural")
    assert r_missing.status_code == 404
