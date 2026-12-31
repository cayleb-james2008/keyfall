"""Neural beat_this (GPU) + librosa beat/downbeat, BPM, phase-calibration, and energy analyzer."""

from __future__ import annotations

import logging
from dataclasses import asdict, dataclass, field
from pathlib import Path

import librosa
import numpy as np
from scipy.signal import butter, sosfiltfilt

logger = logging.getLogger(__name__)
_BEAT_THIS_CACHE: dict[str, object] = {}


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
    section_timings: list[tuple[float, float]] = field(default_factory=list)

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
    start = int(smooth.size * 0.12)
    end = max(start + 1, int(smooth.size * 0.90))
    best = start + int(np.argmax(smooth[start:end]))
    return int(round((best / fps) * 1000.0))


def _estimate_bpm_and_offset(beat_times: list[float]) -> tuple[float, float]:
    """Estimate accurate continuous BPM (trimmed mean + steady-run regression) without hop quantization."""
    if len(beat_times) < 2:
        return 120.0, 0.0
    arr = np.asarray(beat_times, dtype=np.float64)
    diffs = np.diff(arr)
    valid = diffs[(diffs > 0.22) & (diffs < 1.35)]
    if valid.size == 0:
        return 120.0, float(round(beat_times[0] * 1000.0, 2))

    lo, hi = float(np.percentile(valid, 20)), float(np.percentile(valid, 80))
    trimmed = valid[(valid >= lo) & (valid <= hi)]
    med_dt = float(np.mean(trimmed)) if trimmed.size else float(np.median(valid))

    # Refine slope via least-squares regression on the longest steady beat run.
    best_start, best_len, cur_start, cur_len = 0, 0, 0, 0
    for i, d in enumerate(diffs):
        if abs(d - med_dt) <= max(0.032, med_dt * 0.08):
            if cur_len == 0:
                cur_start = i
            cur_len += 1
            if cur_len > best_len:
                best_start, best_len = cur_start, cur_len
        else:
            cur_len = 0
    if best_len >= 8:
        seg = arr[best_start : best_start + best_len + 1]
        xs = np.arange(seg.size, dtype=np.float64)
        slope = float(np.polyfit(xs, seg, 1)[0])
        if 0.22 < slope < 1.35:
            med_dt = slope
        seg_std_ms = float(np.std(np.diff(seg)) * 1000.0)
    else:
        seg_std_ms = float(np.std(valid) * 1000.0)

    bpm = 60.0 / med_dt if med_dt > 0 else 120.0
    while bpm < 75.0:
        bpm *= 2.0
    while bpm > 215.0:
        bpm /= 2.0

    # Gently snap tight electronic/studio tempos to exact integer or .5 BPM.
    if seg_std_ms < 18.0:
        nearest_half = round(bpm * 2.0) / 2.0
        if abs(bpm - nearest_half) <= 0.18:
            bpm = nearest_half

    offset_ms = float(beat_times[0] * 1000.0)
    beat_len_ms = 60000.0 / bpm
    while offset_ms >= beat_len_ms:
        offset_ms -= beat_len_ms
    return round(bpm, 2), round(max(0.0, offset_ms), 2)


def _calibrate_beat_phase(
    y: np.ndarray, sr: int, beat_times: list[float], downbeat_times: list[float], max_shift_ms: float = 18.0
) -> tuple[list[float], list[float]]:
    """Shift beat timestamps to land dead-center on the physical kick/low-mid attack transient."""
    if y.size < 2048 or len(beat_times) < 8:
        return beat_times, downbeat_times
    nyq = sr * 0.5
    sos = butter(2, [25.0 / nyq, min(nyq * 0.99, 160.0) / nyq], btype="bandpass", output="sos")
    yk = sosfiltfilt(sos, y.astype(np.float64)).astype(np.float32)
    hop = 128
    env = librosa.onset.onset_strength(y=yk, sr=sr, hop_length=hop)
    if env.size < 16:
        return beat_times, downbeat_times
    fps = sr / float(hop)
    thr = float(np.percentile(env, 62))
    half_win = max(2, int(round(0.025 * fps)))
    offs: list[float] = []
    for b in beat_times[:240]:
        ci = int(round(b * fps))
        lo, hi = max(0, ci - half_win), min(env.size, ci + half_win + 1)
        if hi <= lo:
            continue
        pi = lo + int(np.argmax(env[lo:hi]))
        if env[pi] >= thr:
            offs.append((pi / fps - b) * 1000.0)
    if len(offs) < 6:
        return beat_times, downbeat_times
    med_ms = float(np.median(offs))
    iqr_ms = float(np.percentile(offs, 75) - np.percentile(offs, 25))
    if iqr_ms < 16.0 and 0.5 < abs(med_ms) <= max_shift_ms:
        shift_s = med_ms / 1000.0
        beat_times = [round(max(0.0, t + shift_s), 4) for t in beat_times]
        downbeat_times = [round(max(0.0, t + shift_s), 4) for t in downbeat_times]
    return beat_times, downbeat_times


def _try_beat_this_array(arr: np.ndarray, sr: int, use_gpu: bool = True) -> tuple[list[float], list[float]] | None:
    try:
        import torch
        from beat_this.inference import Audio2Beats
    except Exception:
        return None
    try:
        device = "cuda" if (use_gpu and torch.cuda.is_available()) else "cpu"
        tracker = _BEAT_THIS_CACHE.get(device)
        if tracker is None:
            tracker = Audio2Beats(checkpoint_path="final0", device=device, dbn=False)
            _BEAT_THIS_CACHE[device] = tracker
        with torch.inference_mode():
            beats, downbeats = tracker(arr, sr)
        b_list = [round(float(x), 4) for x in beats]
        d_list = [round(float(x), 4) for x in downbeats]
        if len(b_list) >= 4:
            return b_list, d_list
    except Exception as exc:
        logger.warning("beat_this unavailable (%s); falling back to librosa.", exc)
    return None


def _try_beat_this(audio_path: Path, use_gpu: bool = True) -> tuple[list[float], list[float]] | None:
    try:
        import soundfile as sf
        arr, sr = sf.read(str(audio_path), dtype="float32")
    except Exception:
        return None
    return _try_beat_this_array(arr, sr, use_gpu=use_gpu)


def _librosa_beats(y: np.ndarray, sr: int) -> tuple[list[float], list[float], float]:
    hop = 256
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr, hop_length=hop, units="frames")
    beats = [round(float(t), 4) for t in librosa.frames_to_time(beat_frames, sr=sr, hop_length=hop)]
    return beats, beats[::4], (float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 120.0)


def analyze_chapter_timings(
    audio_path: Path,
    chapters: list[dict],
    use_beat_this: bool = True,
    use_gpu: bool = True,
) -> TimingAnalysis:
    """Analyze each stitched chapter independently so multi-tempo edits get exact per-chapter BPMs."""
    if not chapters or len(chapters) <= 1:
        return analyze_timing(audio_path, use_beat_this=use_beat_this, use_gpu=use_gpu)
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    duration_s = float(len(y)) / float(sr) if sr > 0 else 0.0
    duration_ms = int(round(duration_s * 1000.0))
    all_beats: list[float] = []
    all_downs: list[float] = []
    section_timings: list[tuple[float, float]] = []
    bpm_weights: list[tuple[float, float]] = []
    used_neural = False
    ordered = sorted(chapters, key=lambda c: int(c.get("startMs", 0)))
    for idx, ch in enumerate(ordered):
        s_ms = max(0, int(ch.get("startMs", 0)))
        e_ms = min(duration_ms, int(ch.get("endMs", duration_ms)))
        if e_ms - s_ms < 1500:
            continue
        seg = y[int(s_ms / 1000.0 * sr) : int(e_ms / 1000.0 * sr)]
        if seg.size < sr:
            continue
        res = _try_beat_this_array(seg, sr, use_gpu=use_gpu) if use_beat_this else None
        if res is not None:
            cb, cd = res
            used_neural = True
            est_bpm = 0.0
        else:
            cb, cd, est_bpm = _librosa_beats(seg, sr)
        cb, cd = _calibrate_beat_phase(seg, sr, cb, cd)
        ch_bpm, ch_off_ms = _estimate_bpm_and_offset(cb)
        if 75.0 <= est_bpm <= 215.0 and len(cb) < 8:
            ch_bpm = round(est_bpm, 2)
        next_s = int(ordered[idx + 1].get("startMs", duration_ms)) if idx + 1 < len(ordered) else duration_ms
        tp_ms = float(s_ms) + ch_off_ms
        if tp_ms >= next_s - 50.0:
            tp_ms = float(s_ms)
        if section_timings and tp_ms <= section_timings[-1][0] + 50.0:
            tp_ms = section_timings[-1][0] + 50.0
        section_timings.append((round(tp_ms, 2), round(ch_bpm, 2)))
        bpm_weights.append((round(ch_bpm, 2), max(1.0, (e_ms - s_ms) / 1000.0)))
        shift_s = s_ms / 1000.0
        for b in cb:
            bt = round(shift_s + b, 4)
            if not all_beats or bt - all_beats[-1] >= 0.15:
                all_beats.append(bt)
        for d in cd:
            dt = round(shift_s + d, 4)
            if not all_downs or dt - all_downs[-1] >= 0.25:
                all_downs.append(dt)
    if not section_timings:
        return analyze_timing(audio_path, use_beat_this=use_beat_this, use_gpu=use_gpu)
    bpm_weights.sort(key=lambda x: x[0])
    total_w = sum(w for _, w in bpm_weights)
    acc_w = 0.0
    dom_bpm = bpm_weights[0][0]
    for b_val, w in bpm_weights:
        acc_w += w
        if acc_w >= total_w * 0.5:
            dom_bpm = b_val
            break
    return TimingAnalysis(
        bpm=round(dom_bpm, 2), offset_ms=round(section_timings[0][0], 2), duration_ms=duration_ms,
        beat_times=all_beats, downbeat_times=all_downs,
        energy_curve=_compute_energy_curve(y, sr, bins=64),
        preview_time_ms=_pick_preview_time_ms(y, sr, duration_s),
        engine="beat_this-chapters" if used_neural else "librosa-chapters",
        section_timings=section_timings,
    )


def analyze_timing(audio_path: Path, use_beat_this: bool = True, use_gpu: bool = True) -> TimingAnalysis:
    """Analyze audio file timing. Uses neural beat_this on GPU by default with calibrated librosa fallback."""
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    duration_s = float(len(y)) / float(sr) if sr > 0 else 0.0
    duration_ms = int(round(duration_s * 1000.0))

    beat_times: list[float] = []
    downbeat_times: list[float] = []
    engine = "librosa"
    est_bpm = 0.0

    if use_beat_this:
        res = _try_beat_this(audio_path, use_gpu=use_gpu)
        if res is not None:
            beat_times, downbeat_times = res
            engine = "beat_this"

    if not beat_times:
        beat_times, downbeat_times, est_bpm = _librosa_beats(y, sr)

    beat_times, downbeat_times = _calibrate_beat_phase(y, sr, beat_times, downbeat_times)
    bpm, offset_ms = _estimate_bpm_and_offset(beat_times)
    if 75.0 <= est_bpm <= 215.0 and len(beat_times) < 8:
        bpm = round(est_bpm, 2)

    return TimingAnalysis(
        bpm=bpm, offset_ms=offset_ms, duration_ms=duration_ms,
        beat_times=beat_times, downbeat_times=downbeat_times,
        energy_curve=_compute_energy_curve(y, sr, bins=64),
        preview_time_ms=_pick_preview_time_ms(y, sr, duration_s),
        engine=engine, section_timings=[(round(offset_ms, 2), round(bpm, 2))],
    )
