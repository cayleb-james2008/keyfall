"""Shared DSP helpers and osu! file header builder for Keyfall fallback mappers."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import librosa
import numpy as np


@dataclass
class GeneratedMap:
    diff_name: str
    mode: str  # "mania" | "standard"
    osu_text: str
    engine: str
    notes_count: int


@dataclass
class AudioFeatures:
    """Precomputed HPSS, onset, and spectral-band envelopes reused across diffs."""

    fps: float
    p_env: np.ndarray
    h_env: np.ndarray
    low_e: np.ndarray
    mid_e: np.ndarray
    high_e: np.ndarray
    n_frames: int


def _norm_env(arr: np.ndarray) -> np.ndarray:
    peak = float(np.max(arr)) if arr.size else 1.0
    return (arr / (peak or 1.0)).astype(np.float32)


def compute_audio_features(audio_path: Path, sr: int = 22050, hop: int = 512) -> AudioFeatures:
    """Compute HPSS + onset + band envelopes once per track for fast multi-diff mapping."""
    y, sr_loaded = librosa.load(str(audio_path), sr=sr, mono=True)
    y_harm, y_perc = librosa.effects.hpss(y, margin=(1.0, 2.0))
    p_env = _norm_env(librosa.onset.onset_strength(y=y_perc, sr=sr_loaded, hop_length=hop))
    h_env = _norm_env(librosa.onset.onset_strength(y=y_harm, sr=sr_loaded, hop_length=hop))
    low_e, mid_e, high_e = band_envelopes(y, sr_loaded, hop=hop)
    n_frames = min(len(p_env), len(h_env), len(low_e), len(mid_e), len(high_e))
    return AudioFeatures(
        fps=sr_loaded / float(hop),
        p_env=p_env,
        h_env=h_env,
        low_e=low_e,
        mid_e=mid_e,
        high_e=high_e,
        n_frames=n_frames,
    )


def band_envelopes(y: np.ndarray, sr: int, hop: int = 512) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Compute normalized low/mid/high spectral band energy envelopes."""
    stft = np.abs(librosa.stft(y, n_fft=2048, hop_length=hop))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)

    def env(lo: float, hi: float) -> np.ndarray:
        mask = (freqs >= lo) & (freqs < hi)
        if not np.any(mask):
            return np.zeros(stft.shape[1], dtype=np.float32)
        e = np.mean(stft[mask, :], axis=0)
        p = float(np.max(e)) or 1.0
        return (e / p).astype(np.float32)

    return env(30, 160), env(160, 1800), env(1800, 10000)


def osu_header(
    mode_int: int,
    title: str,
    artist: str,
    version: str,
    preview_ms: int,
    bpm: float,
    offset_ms: float,
    hp: float,
    cs: float,
    od: float,
    ar: float,
    sm: float = 1.4,
    audio_file: str = "audio.ogg",
    cover_file: str = "cover.jpg",
    section_timings: list[tuple[float, float]] | None = None,
) -> list[str]:
    """Build a valid osu! v14 file header through [HitObjects]."""
    tp_lines: list[str] = []
    if section_timings:
        last_t = -1.0
        for raw_t, raw_bpm in sorted(section_timings, key=lambda pair: float(pair[0])):
            t_ms = max(0.0, float(raw_t))
            if t_ms <= last_t:
                continue
            tp_lines.append(f"{t_ms:.2f},{60000.0 / max(40.0, float(raw_bpm)):.6f},4,2,0,80,1,0")
            last_t = t_ms
    if not tp_lines:
        beat_len = 60000.0 / max(40.0, bpm)
        tp_lines.append(f"{offset_ms:.2f},{beat_len:.6f},4,2,0,80,1,0")
    return [
        "osu file format v14",
        "",
        "[General]",
        f"AudioFilename: {audio_file}",
        "AudioLeadIn: 0",
        f"PreviewTime: {int(preview_ms)}",
        "Countdown: 0",
        "SampleSet: Soft",
        "StackLeniency: 0.7",
        f"Mode: {mode_int}",
        "LetterboxInBreaks: 0",
        "WidescreenStoryboard: 1",
        "",
        "[Editor]",
        "DistanceSpacing: 1.0",
        "BeatDivisor: 4",
        "GridSize: 4",
        "TimelineZoom: 1.0",
        "",
        "[Metadata]",
        f"Title:{title}",
        f"TitleUnicode:{title}",
        f"Artist:{artist}",
        f"ArtistUnicode:{artist}",
        "Creator:Keyfall DSP",
        f"Version:{version}",
        "Source:Keyfall",
        "Tags:keyfall dsp auto",
        "BeatmapID:0",
        "BeatmapSetID:-1",
        "",
        "[Difficulty]",
        f"HPDrainRate:{hp:.1f}",
        f"CircleSize:{cs:.1f}",
        f"OverallDifficulty:{od:.1f}",
        f"ApproachRate:{ar:.1f}",
        f"SliderMultiplier:{sm:.2f}",
        "SliderTickRate:1",
        "",
        "[Events]",
        f'0,0,"{cover_file}",0,0',
        "",
        "[TimingPoints]",
        *tp_lines,
        "",
        "[HitObjects]",
    ]
