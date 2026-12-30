"""Beat-anchored subdivision grid construction and 4-stem onset/sustain sampling."""

from __future__ import annotations

from dataclasses import dataclass

import librosa
import numpy as np
from scipy.signal import butter, sosfiltfilt

from .timing_analyzer import TimingAnalysis

SR = 22050
HOP = 256


@dataclass
class GridSlot:
    t_ms: int
    beat_idx: int
    sub_idx: int
    is_downbeat: bool
    beat_ms: float
    kick: float = 0.0
    snare: float = 0.0
    hat: float = 0.0
    mel: float = 0.0
    bass: float = 0.0
    energy: float = 0.0
    centroid: float = 0.0
    mel_sustain_beats: float = 0.0
    bass_sustain_beats: float = 0.0


def _butter(sig: np.ndarray, lo: float | None, hi: float | None, sr: int = SR) -> np.ndarray:
    if sig.size < 32:
        return np.zeros_like(sig, dtype=np.float32)
    nyq = sr * 0.5
    if lo is not None and hi is not None:
        sos = butter(2, [max(1.0, lo) / nyq, min(nyq * 0.99, hi) / nyq], btype="bandpass", output="sos")
    elif lo is not None:
        sos = butter(2, max(1.0, lo) / nyq, btype="highpass", output="sos")
    else:
        sos = butter(2, min(nyq * 0.99, float(hi)) / nyq, btype="lowpass", output="sos")
    return sosfiltfilt(sos, sig.astype(np.float64)).astype(np.float32)


def _norm_onset(sig: np.ndarray) -> np.ndarray:
    if sig.size < 1024 or float(np.max(np.abs(sig))) < 1e-4:
        return np.zeros(1, dtype=np.float32)
    env = librosa.onset.onset_strength(y=sig, sr=SR, hop_length=HOP).astype(np.float32)
    p = float(np.percentile(env, 99.5)) if env.size else 0.0
    if p <= 1e-5:
        return np.zeros_like(env)
    return np.clip(env / p, 0.0, 1.4)


def _norm_rms(sig: np.ndarray) -> np.ndarray:
    if sig.size < 1024:
        return np.zeros(1, dtype=np.float32)
    rms = librosa.feature.rms(y=sig, frame_length=1024, hop_length=HOP)[0].astype(np.float32)
    p = float(np.percentile(rms, 98.0)) if rms.size else 0.0
    if p <= 1e-5:
        return np.zeros_like(rms)
    return np.clip(rms / p, 0.0, 1.4)


def _sustain_beats(env: np.ndarray, t_ms: int, beat_ms: float) -> float:
    fps = SR / float(HOP)
    i0 = max(0, min(len(env) - 1, int(round((t_ms / 1000.0) * fps))))
    win = max(2, int(round(0.10 * fps)))
    peak = float(np.max(env[i0 : min(len(env), i0 + win)]))
    if peak < 0.28:
        return 0.0
    thr = peak * 0.56
    max_i = min(len(env), i0 + int(round((beat_ms * 3.2 / 1000.0) * fps)))
    i = i0
    while i < max_i and env[i] >= thr:
        i += 1
    dur_ms = ((i - i0) / fps) * 1000.0
    return dur_ms / max(150.0, beat_ms)


def build_beat_grid(timing: TimingAnalysis) -> list[GridSlot]:
    """Build exact beat-anchored 1/4-beat slots with hard >= 90ms separation (0 micro-flams)."""
    dur = max(0, int(timing.duration_ms))
    nom_beat = 60000.0 / max(45.0, min(220.0, float(timing.bpm or 120.0)))
    beats_ms = [float(b) * 1000.0 for b in timing.beat_times if 0.0 <= b * 1000.0 < dur - 250.0]

    if len(beats_ms) < 4:
        beats_ms = []
        t = float(max(0.0, timing.offset_ms))
        while t < dur - 300.0:
            beats_ms.append(t)
            t += nom_beat
    else:
        first = beats_ms[0]
        while first - nom_beat >= 180.0:
            first -= nom_beat
            beats_ms.insert(0, first)
        last = beats_ms[-1]
        while last + nom_beat < dur - 350.0:
            last += nom_beat
            beats_ms.append(last)

    down_ms = [float(d) * 1000.0 for d in timing.downbeat_times]
    slots: list[GridSlot] = []
    last_t = -1000

    for bi, b0 in enumerate(beats_ms):
        if bi + 1 < len(beats_ms):
            span = beats_ms[bi + 1] - b0
            b_len = span if 0.58 * nom_beat <= span <= 1.65 * nom_beat else nom_beat
        else:
            b_len = nom_beat
        is_down = any(abs(b0 - dm) <= 45.0 for dm in down_ms) if down_ms else (bi % 4 == 0)
        for s in range(4):
            t_ms = int(round(b0 + b_len * (s / 4.0)))
            if t_ms < 150 or t_ms > dur - 350:
                continue
            if t_ms - last_t < 90:
                continue
            slots.append(GridSlot(t_ms=t_ms, beat_idx=bi, sub_idx=s, is_downbeat=(is_down and s == 0), beat_ms=b_len))
            last_t = t_ms
    return slots


def _local_peak(env: np.ndarray, t_ms: int, fps: float, half_ms: float = 24.0) -> float:
    if env.size <= 1:
        return 0.0
    ci = int(round((t_ms / 1000.0) * fps))
    hw = max(1, int(round((half_ms / 1000.0) * fps)))
    lo, hi = max(0, ci - hw), min(env.size, ci + hw + 1)
    if hi <= lo:
        return 0.0
    return float(np.max(env[lo:hi]))


def sample_stems_on_grid(slots: list[GridSlot], stems: dict[str, np.ndarray]) -> None:
    """Evaluate separated stem onset strengths & sustain durations at each beat grid slot."""
    drums = stems["drums"]
    bass = stems["bass"]
    mel = stems["vocals"] + stems["other"]

    kick_e = _norm_onset(_butter(drums, 20.0, 155.0))
    snare_e = _norm_onset(_butter(drums, 180.0, 2600.0))
    hat_e = _norm_onset(_butter(drums, 4500.0, None))
    mel_e = _norm_onset(mel)
    bass_e = _norm_onset(bass)

    mel_rms = _norm_rms(mel)
    bass_rms = _norm_rms(bass)
    tot_rms = np.maximum(_norm_rms(drums), mel_rms)
    centroid = librosa.feature.spectral_centroid(y=mel, sr=SR, hop_length=HOP)[0] if mel.size >= 1024 else np.zeros(1)
    fps = SR / float(HOP)

    for sl in slots:
        sl.kick = _local_peak(kick_e, sl.t_ms, fps, 24.0)
        sl.snare = _local_peak(snare_e, sl.t_ms, fps, 24.0)
        sl.hat = _local_peak(hat_e, sl.t_ms, fps, 20.0)
        sl.mel = _local_peak(mel_e, sl.t_ms, fps, 24.0)
        sl.bass = _local_peak(bass_e, sl.t_ms, fps, 24.0)
        ci = max(0, min(tot_rms.size - 1, int(round((sl.t_ms / 1000.0) * fps))))
        sl.energy = float(tot_rms[ci]) if tot_rms.size else 0.5
        cci = max(0, min(centroid.size - 1, int(round((sl.t_ms / 1000.0) * fps))))
        sl.centroid = float(centroid[cci]) if centroid.size else 0.0
        if sl.sub_idx in (0, 2) and sl.mel >= 0.30:
            sl.mel_sustain_beats = _sustain_beats(mel_rms, sl.t_ms, sl.beat_ms)
        if sl.sub_idx == 0 and sl.bass >= 0.32:
            sl.bass_sustain_beats = _sustain_beats(bass_rms, sl.t_ms, sl.beat_ms)
