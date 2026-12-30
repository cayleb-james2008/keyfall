"""Public facade for Keyfall's fast BeatSync v2 DSP beatmap generators."""

from __future__ import annotations

from pathlib import Path

from .mapper_beatsync_mania import (
    DIFF_PRESETS_MANIA,
    MANIA_COLS,
    generate_mania_beatsync,
)
from .mapper_beatsync_std import (
    DIFF_PRESETS_STD,
    generate_std_beatsync,
)
from .mapper_dsp_common import AudioFeatures, GeneratedMap, compute_audio_features
from .timing_analyzer import TimingAnalysis


def generate_mania_dsp(
    audio_path: Path,
    title: str,
    artist: str,
    diff_name: str = "Normal",
    timing: TimingAnalysis | None = None,
    style: str = "balanced",
    features: AudioFeatures | None = None,
) -> GeneratedMap:
    return generate_mania_beatsync(audio_path, title, artist, diff_name, timing, style, features)


def generate_std_dsp(
    audio_path: Path,
    title: str,
    artist: str,
    diff_name: str = "Normal",
    timing: TimingAnalysis | None = None,
    features: AudioFeatures | None = None,
) -> GeneratedMap:
    return generate_std_beatsync(audio_path, title, artist, diff_name, timing, features)


__all__ = [
    "AudioFeatures",
    "DIFF_PRESETS_MANIA",
    "DIFF_PRESETS_STD",
    "MANIA_COLS",
    "GeneratedMap",
    "compute_audio_features",
    "generate_mania_dsp",
    "generate_std_dsp",
]
