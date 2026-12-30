"""Tests for acoustic video sync, URL validation, and strict candidate scoring."""

from __future__ import annotations

import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest

from backend.audio_ingest import IngestError, validate_media_url
from backend.video_sync import estimate_video_offset_ms, has_video_stream
from backend.video_visuals import score_video_candidate


def _write_transient_wav(path: Path, duration_s: float = 12.0, seed: int = 7, sr: int = 16000) -> None:
    """Create a non-periodic rhythmic burst signal with a unique correlation peak."""
    rng = np.random.default_rng(seed)
    n = int(duration_s * sr)
    sig = np.zeros(n, dtype=np.float32)
    t = 0.2
    while t < duration_s - 0.3:
        start = int(t * sr)
        length = int(rng.uniform(0.05, 0.16) * sr)
        env = np.linspace(1.0, 0.0, length, dtype=np.float32) ** 2
        amp = float(rng.uniform(0.3, 0.95))
        burst = rng.normal(0.0, 1.0, length).astype(np.float32) * env * amp
        end = min(n, start + length)
        sig[start:end] += burst[: end - start]
        t += float(rng.uniform(0.18, 0.55))
    sig = np.clip(sig, -1.0, 1.0)
    pcm16 = (sig * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())


def _mux_video_with_shift(audio_in: Path, mp4_out: Path, shift_ms: int) -> None:
    """Create an MP4 where video_time_ms = song_time_ms + shift_ms."""
    cmd = ["ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i", "color=c=black:s=160x90:r=15:d=15"]
    if shift_ms >= 0:
        # Video audio starts later by shift_ms -> prepend silence.
        cmd += ["-i", str(audio_in), "-af", f"adelay={shift_ms}|{shift_ms}"]
    else:
        # Video audio starts earlier by |shift_ms| -> trim head of song.
        cmd += ["-ss", f"{abs(shift_ms) / 1000.0:.3f}", "-i", str(audio_in)]
    cmd += [
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-shortest", str(mp4_out),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    assert proc.returncode == 0, proc.stderr[-300:]


def test_estimate_video_offset_positive_and_negative(tmp_path: Path):
    song_wav = tmp_path / "song.wav"
    _write_transient_wav(song_wav, duration_s=12.0, seed=42)

    plus_mp4 = tmp_path / "plus_2400.mp4"
    _mux_video_with_shift(song_wav, plus_mp4, +2400)
    assert has_video_stream(plus_mp4)
    res_plus = estimate_video_offset_ms(song_wav, plus_mp4)
    assert abs(res_plus.offset_ms - 2400) <= 120, res_plus
    assert res_plus.confidence >= 0.5, res_plus

    minus_mp4 = tmp_path / "minus_1200.mp4"
    _mux_video_with_shift(song_wav, minus_mp4, -1200)
    res_minus = estimate_video_offset_ms(song_wav, minus_mp4)
    assert abs(res_minus.offset_ms - (-1200)) <= 120, res_minus
    assert res_minus.confidence >= 0.5, res_minus


def test_estimate_video_offset_rejects_uncorrelated_noise(tmp_path: Path):
    song_wav = tmp_path / "song.wav"
    noise_wav = tmp_path / "noise.wav"
    _write_transient_wav(song_wav, duration_s=12.0, seed=101)
    _write_transient_wav(noise_wav, duration_s=12.0, seed=9999)

    noise_mp4 = tmp_path / "noise.mp4"
    _mux_video_with_shift(noise_wav, noise_mp4, 0)
    res = estimate_video_offset_ms(song_wav, noise_mp4)
    assert res.confidence < 0.35, res


def test_validate_media_url_platforms():
    for url in (
        "https://www.instagram.com/reel/ABC123/",
        "https://www.tiktok.com/@u/video/123",
        "https://youtu.be/dQw4w9WgXcQ",
        "https://soundcloud.com/artist/track",
    ):
        assert validate_media_url(url) == url

    with pytest.raises(IngestError):
        validate_media_url("https://evil.example.com/reel/ABC123/")


def test_score_video_candidate_rejects_off_track_and_gd_layouts():
    cases = [
        ("2hollis - Hurt (Official Music Video)", "2hollis crush burnt rice"),
        ("Rimera - your pretty boys", "all for you rimera"),
        ("Egotrip Layout - Geometry Dash", "john michel ego trip"),
    ]
    for title, query in cases:
        entry = {
            "id": "vid1",
            "title": title,
            "uploader": "somechannel",
            "description": "",
            "duration": 120,
            "view_count": 200_000,
        }
        assert score_video_candidate(entry, query) < -1e6, (title, query)
