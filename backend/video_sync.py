"""Acoustic audio-to-video offset estimation and muted 720p H.264 transcoding."""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass(frozen=True)
class VideoSyncResult:
    offset_ms: int
    confidence: float
    audio_duration_ms: int
    video_duration_ms: int


def probe_duration_ms(media_path: Path) -> int:
    """Return container duration in milliseconds via ffprobe, or 0 on failure."""
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(media_path)],
            capture_output=True, text=True, timeout=20, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return 0
    if proc.returncode != 0 or not proc.stdout.strip():
        return 0
    try:
        return max(0, int(round(float(proc.stdout.strip()) * 1000.0)))
    except ValueError:
        return 0


def has_video_stream(media_path: Path) -> bool:
    """Return True if media_path contains at least one video stream."""
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=codec_type",
             "-of", "default=noprint_wrappers=1:nokey=1", str(media_path)],
            capture_output=True, text=True, timeout=15, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return proc.returncode == 0 and "video" in proc.stdout.lower()


def extract_pcm_envelope(
    media_path: Path, sample_rate: int = 8000, hop_ms: int = 20, max_sec: int = 120,
) -> np.ndarray | None:
    """Extract zero-mean unit-variance RMS + onset-flux envelope at 1000/hop_ms Hz."""
    try:
        proc = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-t", str(int(max(1, max_sec))),
             "-i", str(media_path), "-vn", "-ac", "1", "-ar", str(int(sample_rate)),
             "-f", "f32le", "pipe:1"],
            capture_output=True, timeout=30, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0 or not proc.stdout:
        return None
    pcm = np.frombuffer(proc.stdout, dtype=np.float32)
    hop = max(1, int(round(sample_rate * hop_ms / 1000.0)))
    n_frames = pcm.size // hop
    if n_frames < 20:
        return None
    frames = pcm[: n_frames * hop].reshape(n_frames, hop)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    flux = np.zeros_like(rms)
    flux[1:] = np.maximum(0.0, np.diff(rms))
    env = rms + 2.0 * flux
    std = float(np.std(env))
    if std < 1e-7:
        return None
    return ((env - float(np.mean(env))) / std).astype(np.float64)


def estimate_video_offset_ms(
    song_audio_path: Path, video_path: Path, max_lag_s: float = 35.0,
) -> VideoSyncResult:
    """Estimate lag so video_time_ms = song_time_ms + offset_ms via FFT correlation."""
    hop_ms = 20
    audio_dur = probe_duration_ms(song_audio_path)
    video_dur = probe_duration_ms(video_path)
    s_env = extract_pcm_envelope(song_audio_path, hop_ms=hop_ms)
    v_env = extract_pcm_envelope(video_path, hop_ms=hop_ms)
    if s_env is None or v_env is None:
        return VideoSyncResult(0, 0.0, audio_dur, video_dur)

    n_s, n_v = s_env.size, v_env.size
    max_lag = min(int(round(max_lag_s * 1000.0 / hop_ms)), max(n_s, n_v) - 20)
    if max_lag < 1:
        return VideoSyncResult(0, 0.0, audio_dur, video_dur)

    n_fft = 1 << int(np.ceil(np.log2(n_s + n_v - 1)))
    cc_full = np.fft.irfft(np.fft.rfft(v_env, n_fft) * np.conj(np.fft.rfft(s_env, n_fft)), n_fft)
    lags = np.arange(-max_lag, max_lag + 1, dtype=np.int64)
    raw = cc_full[lags % n_fft]

    s_cs = np.concatenate(([0.0], np.cumsum(s_env * s_env)))
    v_cs = np.concatenate(([0.0], np.cumsum(v_env * v_env)))
    min_overlap = max(50, min(250, min(n_s, n_v) // 2))
    s_start, s_end = np.maximum(0, -lags), np.minimum(n_s, n_v - lags)
    v_start, v_end = np.maximum(0, lags), np.minimum(n_v, n_s + lags)
    valid = (s_end - s_start) >= min_overlap
    if not np.any(valid):
        return VideoSyncResult(0, 0.0, audio_dur, video_dur)

    ncc = np.full(lags.shape, -1.0, dtype=np.float64)
    e_s = s_cs[s_end[valid]] - s_cs[s_start[valid]]
    e_v = v_cs[v_end[valid]] - v_cs[v_start[valid]]
    ncc[valid] = np.clip(raw[valid] / np.sqrt(np.maximum(e_s * e_v, 1e-12)), -1.0, 1.0)

    scores = ncc[valid]
    best_idx = int(np.argmax(ncc))
    peak = float(ncc[best_idx])
    z = (peak - float(np.median(scores))) / max(float(np.std(scores)), 0.05)
    peak_term = max(0.0, (peak - 0.12) / 0.88)
    z_term = min(1.0, max(0.0, (z - 4.0) / 8.0))
    confidence = float(np.clip(peak_term * 0.70 + z_term * 0.30, 0.0, 1.0))
    return VideoSyncResult(int(lags[best_idx]) * hop_ms, round(confidence, 4), audio_dur, video_dur)


def transcode_synced_video(src: Path, dst: Path, max_duration_s: int = 600) -> bool:
    """Transcode src to muted 720p H.264 with 1s GOP atomically via temp file."""
    tmp = dst.parent / "_video.tmp.mp4"
    tmp.unlink(missing_ok=True)
    timeout_s = max(90, int(max_duration_s * 0.3))
    try:
        proc = subprocess.run(
            ["ffmpeg", "-nostdin", "-y", "-i", str(src),
             "-an", "-vf", "scale='min(1280,iw)':-2",
             "-c:v", "libx264", "-preset", "fast", "-crf", "25",
             "-g", "30", "-keyint_min", "30",
             "-pix_fmt", "yuv420p", "-movflags", "+faststart",
             "-t", str(int(max(5, max_duration_s))), str(tmp)],
            capture_output=True, text=True, timeout=timeout_s, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        tmp.unlink(missing_ok=True)
        return False
    if proc.returncode != 0 or not tmp.exists() or tmp.stat().st_size < 4096:
        tmp.unlink(missing_ok=True)
        return False
    os.replace(tmp, dst)
    return True
