"""Onset-truth-first SuperFlux stem peak detector with local loudness normalization."""

from __future__ import annotations

import bisect
from dataclasses import dataclass

import librosa
import numpy as np
from scipy.ndimage import percentile_filter
from scipy.signal import butter, sosfiltfilt

from .timing_analyzer import TimingAnalysis

SR = 22050
HOP = 128  # 5.8ms precision
N_FFT = 1024
FPS = SR / float(HOP)
MERGE_MS = 55
MIN_EVENT_GAP_MS = 85
MICRO_SNAP_MS = 16.0

_STEM_PRIORITY = {"kick": 5, "snare": 4, "bass": 3, "mel": 2, "hat": 1}


@dataclass
class OnsetEvent:
    t_ms: int
    raw_peak_ms: int
    beat_idx: int
    sub_idx: int  # 0=beat, 2=half, 1/3=quarter/triplet, -1=off-grid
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


def _superflux_env(sig: np.ndarray) -> np.ndarray:
    if sig.size < N_FFT or float(np.max(np.abs(sig))) < 1e-4:
        return np.zeros(1, dtype=np.float32)
    mel = librosa.feature.melspectrogram(
        y=sig, sr=SR, n_fft=N_FFT, hop_length=HOP, n_mels=96, fmin=27.5, fmax=10500.0
    )
    s_db = librosa.power_to_db(mel, ref=np.max)
    env = librosa.onset.onset_strength(S=s_db, sr=SR, hop_length=HOP, lag=2, max_size=3)
    return env.astype(np.float32)


def _local_normalize(env: np.ndarray, win_sec: float = 10.0) -> np.ndarray:
    if env.size <= 1:
        return env
    p95 = float(np.percentile(env, 95))
    if p95 <= 1e-5:
        return np.zeros_like(env)
    stride = 16
    ds = env[::stride]
    if ds.size < 3:
        return np.clip(env / p95, 0.0, 1.5).astype(np.float32)
    k = max(5, int(round(win_sec / (stride / FPS))))
    if k % 2 == 0:
        k += 1
    ceil_ds = percentile_filter(ds, percentile=95, size=min(k, ds.size), mode="nearest")
    ceil = np.interp(np.arange(env.size), np.arange(ds.size) * stride, ceil_ds)
    floor = max(1e-4, 0.20 * p95)
    return np.clip(env / np.maximum(ceil, floor), 0.0, 1.5).astype(np.float32)


def _refine_attack_frame(env: np.ndarray, peak_idx: int, max_back: int = 2) -> int:
    if env.size <= 1 or peak_idx <= 0:
        return max(0, peak_idx)
    p_val = float(env[peak_idx])
    thr = p_val * 0.45
    idx = peak_idx
    steps = 0
    while idx > 0 and steps < max_back:
        prev_v = float(env[idx - 1])
        if prev_v >= thr and (float(env[idx]) - prev_v) >= p_val * 0.14:
            idx -= 1
            steps += 1
        else:
            break
    return idx


def _norm_rms(sig: np.ndarray) -> np.ndarray:
    if sig.size < N_FFT:
        return np.zeros(1, dtype=np.float32)
    rms = librosa.feature.rms(y=sig, frame_length=N_FFT, hop_length=HOP)[0].astype(np.float32)
    p = float(np.percentile(rms, 98)) if rms.size else 0.0
    if p <= 1e-5:
        return np.zeros_like(rms)
    return np.clip(rms / p, 0.0, 1.5).astype(np.float32)


def _sustain_beats(env: np.ndarray, t_ms: int, beat_ms: float) -> float:
    i0 = max(0, min(len(env) - 1, int(round((t_ms / 1000.0) * FPS))))
    win = max(2, int(round(0.10 * FPS)))
    peak = float(np.max(env[i0 : min(len(env), i0 + win)]))
    if peak < 0.24:
        return 0.0
    thr = peak * 0.56
    max_i = min(len(env), i0 + int(round((beat_ms * 3.2 / 1000.0) * FPS)))
    i = i0
    while i < max_i and env[i] >= thr:
        i += 1
    return ((i - i0) / FPS) * 1000.0 / max(150.0, beat_ms)


def _pick_stem_peaks(
    sig: np.ndarray,
    rms_gate: np.ndarray,
    silence_thr: float,
    delta: float,
    min_floor: float,
    wait_frames: int = 13,
) -> list[tuple[int, float]]:
    env = _superflux_env(sig)
    if env.size <= 16:
        return []
    norm = _local_normalize(env)
    peaks = librosa.util.peak_pick(
        norm, pre_max=6, post_max=6, pre_avg=14, post_avg=14, delta=delta, wait=wait_frames
    )
    out: list[tuple[int, float]] = []
    for p in peaks:
        val = float(norm[p])
        if val < min_floor:
            continue
        if rms_gate.size > p and float(rms_gate[p]) < silence_thr:
            continue
        rf = _refine_attack_frame(env, int(p), max_back=2)
        t_ms = int(round((rf / FPS) * 1000.0))
        if t_ms >= 100:
            out.append((t_ms, round(val, 4)))
    return out


def _build_local_beat_anchors(timing: TimingAnalysis) -> list[tuple[float, int, int, bool, float]]:
    beats_ms = sorted(float(b) * 1000.0 for b in timing.beat_times if b >= 0.0)
    if len(beats_ms) < 2:
        return []
    down_ms = [float(d) * 1000.0 for d in timing.downbeat_times]
    diffs = [beats_ms[i + 1] - beats_ms[i] for i in range(len(beats_ms) - 1)]
    anchors: list[tuple[float, int, int, bool, float]] = []
    for bi, b0 in enumerate(beats_ms):
        lo, hi = max(0, bi - 2), min(len(diffs), bi + 3)
        local_med = float(np.median(diffs[lo:hi])) if hi > lo else 500.0
        span = diffs[bi] if bi < len(diffs) else local_med
        b_len = span if 0.55 * local_med <= span <= 1.65 * local_med else local_med
        if b_len < 180.0 or b_len > 1500.0:
            continue
        is_down = any(abs(b0 - dm) <= 45.0 for dm in down_ms) if down_ms else (bi % 4 == 0)
        anchors.append((b0, bi, 0, is_down, b_len))
        if bi < len(diffs) and 0.55 * local_med <= span <= 1.65 * local_med:
            for s in (1, 2, 3):
                anchors.append((b0 + b_len * (s / 4.0), bi, s, False, b_len))
            for s in (1, 2):
                anchors.append((b0 + b_len * (s / 3.0), bi, s, False, b_len))
    anchors.sort(key=lambda a: a[0])
    return anchors


def _cluster_peaks(raw: list[tuple[int, str, float]]) -> list[dict]:
    if not raw:
        return []
    raw.sort(key=lambda x: x[0])
    clusters: list[list[tuple[int, str, float]]] = [[raw[0]]]
    for item in raw[1:]:
        if item[0] - clusters[-1][0][0] <= MERGE_MS:
            clusters[-1].append(item)
        else:
            clusters.append([item])
    merged: list[dict] = []
    for grp in clusters:
        best = max(grp, key=lambda x: (_STEM_PRIORITY.get(x[1], 0), x[2]))
        entry = {"raw_ms": best[0], "score": best[2], "kick": 0.0, "snare": 0.0, "bass": 0.0, "mel": 0.0, "hat": 0.0}
        for _, name, val in grp:
            if val > entry[name]:
                entry[name] = val
        merged.append(entry)
    return merged


def detect_stem_onsets(
    stems: dict[str, np.ndarray],
    timing: TimingAnalysis,
) -> tuple[list[OnsetEvent], list[float]]:
    """Detect real SuperFlux stem onsets, cluster simultaneous hits, micro-quantize <=16ms."""
    drums = stems["drums"]
    bass = stems["bass"]
    mel = stems["vocals"] + stems["other"]
    mix = drums + bass + mel
    if mix.size < N_FFT:
        return [], []

    mix_rms = _norm_rms(mix)
    mel_rms = _norm_rms(mel)
    bass_rms = _norm_rms(bass)
    nz_rms = mix_rms[mix_rms > 0.01]
    silence_thr = max(0.035, float(np.percentile(nz_rms, 8)) * 0.6) if nz_rms.size else 0.04
    dur_ms = int(round((mix.size / float(SR)) * 1000.0))

    raw: list[tuple[int, str, float]] = []
    specs = (
        ("kick", _butter(drums, 25.0, 150.0), 0.19, 0.34, 15),
        ("snare", _butter(drums, 180.0, 2600.0), 0.19, 0.34, 15),
        ("mel", mel, 0.21, 0.36, 16),
        ("bass", bass, 0.24, 0.40, 18),
        ("hat", _butter(drums, 5000.0, None), 0.28, 0.46, 14),
    )
    for name, sig, delta, floor, wait in specs:
        for t_ms, val in _pick_stem_peaks(sig, mix_rms, silence_thr, delta, floor, wait):
            if 100 <= t_ms <= dur_ms - 220:
                raw.append((t_ms, name, val))

    # Verified stem onset peaks (exact physical attack times) for audio-onset truth gate validation.
    clusters = _cluster_peaks(raw)
    strong_peaks_ms = [round(float(cl["raw_ms"]), 1) for cl in clusters]
    anchors = _build_local_beat_anchors(timing)
    anchor_times = [a[0] for a in anchors]
    nom_beat = 60000.0 / max(45.0, min(220.0, float(timing.bpm or 120.0)))
    centroid = librosa.feature.spectral_centroid(y=mel, sr=SR, hop_length=HOP)[0] if mel.size >= N_FFT else np.zeros(1)

    events: list[OnsetEvent] = []
    for cl in clusters:
        raw_ms = int(cl["raw_ms"])
        t_ms, beat_idx, sub_idx, is_down, beat_ms = raw_ms, 0, -1, False, nom_beat
        if anchor_times:
            pos = bisect.bisect_left(anchor_times, raw_ms)
            best_i = -1
            best_d = MICRO_SNAP_MS + 1.0
            for cand in (pos - 1, pos):
                if 0 <= cand < len(anchor_times):
                    d = abs(anchor_times[cand] - raw_ms)
                    tol = MICRO_SNAP_MS if anchors[cand][2] in (0, 2) else 12.0
                    if d <= tol and d < best_d:
                        best_d, best_i = d, cand
            if best_i >= 0:
                a_t, beat_idx, sub_idx, is_down, beat_ms = anchors[best_i]
                t_ms = int(round(a_t))
        if events and t_ms - events[-1].t_ms < MIN_EVENT_GAP_MS:
            prev_best = max(events[-1].kick, events[-1].snare, events[-1].bass, events[-1].mel, events[-1].hat)
            cur_best = max(cl["kick"], cl["snare"], cl["bass"], cl["mel"], cl["hat"])
            if cur_best <= prev_best:
                continue
            events.pop()
        ci = max(0, min(mix_rms.size - 1, int(round((t_ms / 1000.0) * FPS))))
        cci = max(0, min(centroid.size - 1, int(round((t_ms / 1000.0) * FPS))))
        mel_sus = _sustain_beats(mel_rms, t_ms, beat_ms) if cl["mel"] >= 0.30 else 0.0
        bass_sus = _sustain_beats(bass_rms, t_ms, beat_ms) if cl["bass"] >= 0.32 else 0.0
        events.append(OnsetEvent(
            t_ms=t_ms, raw_peak_ms=raw_ms, beat_idx=beat_idx, sub_idx=sub_idx,
            is_downbeat=is_down, beat_ms=beat_ms,
            kick=cl["kick"], snare=cl["snare"], hat=cl["hat"], mel=cl["mel"], bass=cl["bass"],
            energy=float(mix_rms[ci]) if mix_rms.size else 0.5,
            centroid=float(centroid[cci]) if centroid.size else 0.0,
            mel_sustain_beats=mel_sus, bass_sustain_beats=bass_sus,
        ))
    return events, strong_peaks_ms
