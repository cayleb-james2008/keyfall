"""Beat, downbeat, BPM, energy curve, and chorus preview analyzer."""

from __future__ import annotations

import logging
from dataclasses import asdict, dataclass
from pathlib import Path

import librosa
import numpy as np

logger = logging.getLogger(__name__)


@dataclass
class TimingAnalysis:
    bpm: float
    offset_ms: float
    duration_ms: int
    beat_times: list[float]
    downbeat_times: list[float]
    energy_curve: list[float]
    preview_time_ms: int
    engine: str

    def to_dict(self) -> dict:
        return asdict(self)


def _compute_energy_curve(y: np.ndarray, sr: int, bins: int = 64) -> list[float]:
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=512)[0]
    if rms.size == 0:
        return [0.0] * bins
    peak = float(np.max(rms)) or 1.0
    norm = np.clip(rms / peak, 0.0, 1.0)
    idx = np.linspace(0, norm.size - 1, bins)
    sampled = np.interp(idx, np.arange(norm.size), norm)
    return [round(float(v), 4) for v in sampled]


def _pick_preview_time_ms(y: np.ndarray, sr: int, duration_s: float) -> int:
    if duration_s <= 12.0:
        return 0
    hop = 512
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=hop)[0]
    fps = sr / hop
    win = max(1, int(round(12.0 * fps)))
    if rms.size <= win:
        return int(duration_s * 300)
    kernel = np.ones(win, dtype=np.float32) / win
    smooth = np.convolve(rms, kernel, mode="valid")
    # Skip very intro (first 12%) and outro (last 10%) when searching for chorus.
    start = int(smooth.size * 0.12)
    end = max(start + 1, int(smooth.size * 0.90))
    best = start + int(np.argmax(smooth[start:end]))
    return int(round((best / fps) * 1000.0))


def _estimate_bpm_and_offset(beat_times: list[float]) -> tuple[float, float]:
    if len(beat_times) < 2:
        return 120.0, 0.0
    arr = np.asarray(beat_times, dtype=np.float64)
    diffs = np.diff(arr)
    valid = diffs[(diffs > 0.2) & (diffs < 1.5)]
    if valid.size == 0:
        return 120.0, float(round(beat_times[0] * 1000.0, 2))
    med = float(np.median(valid))
    bpm = 60.0 / med if med > 0 else 120.0
    # Keep BPM inside practical rhythm-game range.
    while bpm < 75.0:
        bpm *= 2.0
    while bpm > 215.0:
        bpm /= 2.0
    offset_ms = float(beat_times[0] * 1000.0)
    beat_len_ms = 60000.0 / bpm
    while offset_ms >= beat_len_ms:
        offset_ms -= beat_len_ms
    return round(bpm, 2), round(max(0.0, offset_ms), 2)


def _try_beat_this(audio_path: Path, use_gpu: bool = False) -> tuple[list[float], list[float]] | None:
    try:
        from beat_this.inference import File2Beats
    except Exception:
        return None
    try:
        device = "cuda" if use_gpu else "cpu"
        tracker = File2Beats(checkpoint_path="final0", device=device, dbn=False)
        beats, downbeats = tracker(str(audio_path))
        b_list = [round(float(x), 4) for x in beats]
        d_list = [round(float(x), 4) for x in downbeats]
        if len(b_list) >= 4:
            return b_list, d_list
    except Exception as exc:
        logger.debug("beat_this unavailable, falling back to librosa: %s", exc)
    return None


def analyze_timing(audio_path: Path, use_beat_this: bool = False) -> TimingAnalysis:
    """Analyze audio file timing. Uses librosa reliably, optionally beat_this."""
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    duration_s = float(len(y)) / float(sr) if sr > 0 else 0.0
    duration_ms = int(round(duration_s * 1000.0))

    beat_times: list[float] = []
    downbeat_times: list[float] = []
    engine = "librosa"

    if use_beat_this:
        res = _try_beat_this(audio_path, use_gpu=False)
        if res is not None:
            beat_times, downbeat_times = res
            engine = "beat_this"

    if not beat_times:
        onset_env = librosa.onset.onset_strength(y=y, sr=sr)
        tempo, beat_frames = librosa.beat.beat_track(
            onset_envelope=onset_env, sr=sr, units="frames"
        )
        beat_times = [round(float(t), 4) for t in librosa.frames_to_time(beat_frames, sr=sr)]
        downbeat_times = beat_times[::4]
        est_bpm = float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 120.0
    else:
        est_bpm = 0.0

    bpm, offset_ms = _estimate_bpm_and_offset(beat_times)
    if est_bpm >= 75.0 and est_bpm <= 215.0 and len(beat_times) < 8:
        bpm = round(est_bpm, 2)

    energy_curve = _compute_energy_curve(y, sr, bins=64)
    preview_time_ms = _pick_preview_time_ms(y, sr, duration_s)

    return TimingAnalysis(
        bpm=bpm,
        offset_ms=offset_ms,
        duration_ms=duration_ms,
        beat_times=beat_times,
        downbeat_times=downbeat_times,
        energy_curve=energy_curve,
        preview_time_ms=preview_time_ms,
        engine=engine,
    )
