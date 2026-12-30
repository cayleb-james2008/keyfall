"""Instrument-locked 4-stem 4K Mania mapper (HDemucs ROCm + Butterworth DSP fallback)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

import librosa
import numpy as np
from scipy.signal import butter, find_peaks, sosfiltfilt

from .mapper_dsp_common import osu_header
from .timing_analyzer import TimingAnalysis

logger = logging.getLogger(__name__)
SR = 22050
HOP = 256
COL_X = (64, 192, 320, 448)
_STEM_NAMES = ("drums", "bass", "other", "vocals")
_HDEMUCS_CACHE: dict[str, object] = {}


@dataclass
class StemMapResult:
    osu_text: str
    engine: str
    stem_counts: dict[str, int]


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


def _cpu_fallback_stems(y: np.ndarray) -> dict[str, np.ndarray]:
    y_harm, y_perc = librosa.effects.hpss(y, margin=(1.0, 2.0))
    return {
        "drums": y_perc.astype(np.float32),
        "bass": _butter(y_harm, None, 180.0),
        "vocals": _butter(y_harm, 300.0, 3400.0),
        "other": _butter(y_harm, 180.0, 8000.0),
    }


def _load_hdemucs():
    if "model" in _HDEMUCS_CACHE:
        return _HDEMUCS_CACHE["model"], _HDEMUCS_CACHE["sr"], _HDEMUCS_CACHE["sources"]
    import torchaudio

    bundle = torchaudio.pipelines.HDEMUCS_HIGH_MUSDB_PLUS
    model = bundle.get_model().to("cuda").eval()
    sources = list(model.sources)
    _HDEMUCS_CACHE["model"], _HDEMUCS_CACHE["sr"], _HDEMUCS_CACHE["sources"] = model, int(bundle.sample_rate), sources
    return model, int(bundle.sample_rate), sources


def _separate_with_engine(audio_path: Path, use_gpu: bool = True) -> tuple[dict[str, np.ndarray], bool]:
    y_mono, _ = librosa.load(str(audio_path), sr=SR, mono=True)
    if y_mono.size == 0:
        empty = np.zeros(0, dtype=np.float32)
        return {k: empty.copy() for k in _STEM_NAMES}, False
    if not use_gpu:
        return _cpu_fallback_stems(y_mono), False
    try:
        import torch
        import torchaudio

        if not torch.cuda.is_available():
            return _cpu_fallback_stems(y_mono), False
        import soundfile as sf
        model, h_sr, sources = _load_hdemucs()
        arr, orig_sr = sf.read(str(audio_path), dtype="float32", always_2d=True)
        wav = torch.from_numpy(arr.T.copy())
        if wav.shape[0] == 1:
            wav = wav.repeat(2, 1)
        elif wav.shape[0] > 2:
            wav = wav[:2, :]
        if orig_sr != h_sr:
            wav = torchaudio.functional.resample(wav, orig_sr, h_sr)
        total = wav.shape[1]
        chunk, overlap = h_sr * 10, int(h_sr * 0.5)
        step = max(1, chunk - overlap)
        acc = torch.zeros((len(sources), 2, total), dtype=torch.float32)
        weight = torch.zeros((total,), dtype=torch.float32)
        fade = torch.ones((chunk,), dtype=torch.float32)
        if overlap > 0 and chunk > 2 * overlap:
            ramp = torch.linspace(0.0, 1.0, overlap)
            fade[:overlap], fade[-overlap:] = ramp, ramp.flip(0)
        with torch.inference_mode():
            for start in range(0, total, step):
                end = min(total, start + chunk)
                seg = wav[:, start:end]
                seg_len = seg.shape[1]
                if seg_len < chunk:
                    seg = torch.nn.functional.pad(seg, (0, chunk - seg_len))
                out = model(seg.unsqueeze(0).to("cuda"))[0].cpu()[:, :, :seg_len]
                w = fade[:seg_len]
                acc[:, :, start:end] += out * w.view(1, 1, -1)
                weight[start:end] += w
        acc /= torch.clamp(weight, min=1e-4).view(1, 1, -1)
        stems: dict[str, np.ndarray] = {}
        for name in _STEM_NAMES:
            if name in sources:
                mono = acc[sources.index(name)].mean(dim=0).numpy()
                stems[name] = librosa.resample(mono, orig_sr=h_sr, target_sr=SR).astype(np.float32)
            else:
                stems[name] = np.zeros_like(y_mono, dtype=np.float32)
        return stems, True
    except Exception as exc:
        logger.warning("HDemucs unavailable (%s); using CPU Butterworth stem fallback.", exc)
        return _cpu_fallback_stems(y_mono), False


def separate_stems(audio_path: Path, use_gpu: bool = True) -> dict[str, np.ndarray]:
    """Return mono float32 stems {'drums','bass','other','vocals'} at 22050 Hz."""
    stems, _ = _separate_with_engine(audio_path, use_gpu=use_gpu)
    return stems


def _rms_env(sig: np.ndarray) -> np.ndarray:
    rms = librosa.feature.rms(y=sig, frame_length=1024, hop_length=HOP)[0]
    return rms.astype(np.float32)


def _detect_onsets(sig: np.ndarray, min_gap_s: float = 0.09, rel_height: float = 0.22,
                   prominence: float = 0.14) -> list[tuple[int, float]]:
    if sig.size < 1024 or float(np.max(np.abs(sig))) < 1e-4:
        return []
    env = librosa.onset.onset_strength(y=sig, sr=SR, hop_length=HOP)
    peak = float(np.max(env)) if env.size else 0.0
    if peak <= 1e-5:
        return []
    norm = env / peak
    dist = max(1, int(round(min_gap_s * SR / HOP)))
    peaks, _ = find_peaks(norm, height=rel_height, prominence=prominence, distance=dist)
    return [(int(round((p * HOP / SR) * 1000.0)), float(norm[p])) for p in peaks]


def _sustain_end_ms(env: np.ndarray, start_ms: int, duration_ms: int) -> int:
    fps = SR / float(HOP)
    i0 = max(0, min(len(env) - 1, int(round((start_ms / 1000.0) * fps))))
    win_end = min(len(env), i0 + max(3, int(round(0.12 * fps))))
    peak = float(np.max(env[i0:win_end])) if win_end > i0 else 0.0
    if peak < 1e-4:
        return start_ms
    thresh, i, max_i = 0.5 * peak, i0, min(len(env), i0 + int(round(1.25 * fps)))
    while i < max_i and env[i] >= thresh:
        i += 1
    dur = int(round(((i - i0) / fps) * 1000.0))
    return start_ms + min(1200, max(240, dur)) if dur >= 360 else start_ms


def _snap_ms(t_ms: int, bpm: float, offset_ms: float) -> int:
    step = 60000.0 / max(40.0, bpm) / 4.0  # 1/4 beat grid
    grid = offset_ms + round((t_ms - offset_ms) / step) * step
    return int(round(grid)) if abs(grid - t_ms) <= 28.0 else t_ms


def _in_window(t_ms: int, windows: list[dict] | None, match_key: str | None = None, match_val: str | None = None) -> bool:
    for w in windows or []:
        if match_key and str(w.get(match_key, "")).lower() != str(match_val).lower():
            continue
        if int(w.get("startMs", 0)) <= t_ms <= int(w.get("endMs", 0)):
            return True
    return False


def _enforce_chart(candidates: list[tuple[int, int, int, int, float, str]], bpm: float, offset_ms: float,
                   subtitles: list[dict] | None, crescendos: list[dict] | None,
                   downbeats_ms: list[int], energy: np.ndarray) -> tuple[list[tuple[int, int, int, int]], dict[str, int]]:
    fps = SR / float(HOP)
    med_e = float(np.median(energy[energy > 1e-4])) if np.any(energy > 1e-4) else 0.1
    by_time: dict[int, list[tuple[int, int, int, int, float, str]]] = {}
    for item in candidates:
        t = max(0, _snap_ms(item[0], bpm, offset_ms))
        by_time.setdefault(t, []).append((t, item[1], item[2], item[3], item[4], item[5]))

    accepted: list[tuple[int, int, int, int, str]] = []
    recent_times: list[int] = []
    lane_last_end = [-1000, -1000, -1000, -1000]
    counts = {"kick": 0, "snare": 0, "melody": 0, "hihat": 0, "bass": 0}

    for t in sorted(by_time):
        recent_times = [rt for rt in recent_times if t - rt <= 1000]
        idx = max(0, min(len(energy) - 1, int(round((t / 1000.0) * fps))))
        e_ratio = float(energy[idx]) / max(med_e, 1e-4)
        is_whisper = _in_window(t, subtitles, "intensity", "whisper")
        is_cresc = _in_window(t, crescendos)
        if is_whisper:
            cap_nps = 3.5
        elif is_cresc or e_ratio >= 1.35:
            cap_nps = 12.5
        elif e_ratio < 0.72:
            cap_nps = 3.5
        else:
            cap_nps = 7.5
        group = sorted(by_time[t], key=lambda x: -x[4])
        is_drop = (is_cresc or e_ratio >= 1.35) and any(abs(t - d) <= 40 for d in downbeats_ms)
        max_chord = 2 if (is_drop or len(group) >= 2 and group[0][5] == "kick") else 1
        picked_cols: set[int] = set()
        for _, col, end_ms, hs, strength, stem in group:
            if len(picked_cols) >= max_chord or col in picked_cols:
                continue
            if len(recent_times) >= cap_nps and strength < 0.85:
                continue
            if t - lane_last_end[col] < 150:
                continue
            if end_ms > t and len(recent_times) >= 5.5:
                end_ms = t
            picked_cols.add(col)
            accepted.append((t, col, end_ms, hs, stem))
            lane_last_end[col] = end_ms if end_ms > t else t
            recent_times.append(t)
            counts[stem] = counts.get(stem, 0) + 1

    # Guarantee >= 120ms gap before next note in same lane for LNs
    out: list[tuple[int, int, int, int]] = []
    for i, (t, col, end_ms, hs, _stem) in enumerate(accepted):
        if end_ms > t:
            for nt, ncol, _, _, _ in accepted[i + 1 :]:
                if ncol == col:
                    if nt - end_ms < 120:
                        end_ms = max(t, min(end_ms, nt - 120))
                    break
            if end_ms - t < 240:
                end_ms = t
        out.append((t, col, end_ms, hs))
    return out, counts


def generate_stem_4k_chart(
    audio_path: Path,
    title: str,
    artist: str,
    timing: TimingAnalysis,
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
    use_gpu: bool = True,
) -> StemMapResult:
    """Generate a single playable 4-stem instrument-locked 4K Mania .osu chart."""
    stems, used_gpu = _separate_with_engine(audio_path, use_gpu=use_gpu)
    drums, bass, mel = stems["drums"], stems["bass"], stems["vocals"] + stems["other"]
    kick_s, snare_s, hat_s = _butter(drums, 20.0, 160.0), _butter(drums, 180.0, 2600.0), _butter(drums, 4200.0, None)
    kick_on, snare_on, hat_on = _detect_onsets(kick_s, 0.11, 0.22, 0.14), _detect_onsets(snare_s, 0.10, 0.22, 0.14), _detect_onsets(hat_s, 0.08, 0.24, 0.15)
    mel_on, bass_on = _detect_onsets(mel, 0.12, 0.20, 0.12), _detect_onsets(bass, 0.20, 0.26, 0.18)

    mel_env, bass_env = _rms_env(mel), _rms_env(bass)
    total_energy = np.maximum(_rms_env(drums), mel_env)
    centroid = librosa.feature.spectral_centroid(y=mel, sr=SR, hop_length=HOP)[0] if mel.size >= 1024 else np.zeros(1)
    fps = SR / float(HOP)
    cands: list[tuple[int, int, int, int, float, str]] = []

    for t, st in kick_on:
        cands.append((t, 0, t, 4, st * 1.15, "kick"))
    for t, st in snare_on:
        if any(abs(kt - t) <= 45 and kst >= st * 0.9 for kt, kst in kick_on):
            continue
        cands.append((t, 1, t, 8, st * 1.05, "snare"))
    for t, st in hat_on:
        cands.append((t, 3, t, 2, st * 0.85, "hihat"))

    prev_c: float | None = None
    for t, st in mel_on:
        ci = max(0, min(len(centroid) - 1, int(round((t / 1000.0) * fps))))
        cur_c = float(centroid[ci])
        col = 3 if (prev_c and cur_c > prev_c * 1.08) else (1 if (prev_c and cur_c < prev_c * 0.92) else 2)
        prev_c = cur_c
        cands.append((t, col, _sustain_end_ms(mel_env, t, timing.duration_ms), 0, st, "melody"))
    for t, st in bass_on:
        end_ms = _sustain_end_ms(bass_env, t, timing.duration_ms)
        if end_ms > t:
            cands.append((t, 0, end_ms, 4, st * 0.78, "bass"))
    downbeats_ms = [int(round(d * 1000.0)) for d in timing.downbeat_times]
    notes, counts = _enforce_chart(cands, timing.bpm, timing.offset_ms, subtitles, crescendos, downbeats_ms, total_energy)
    lines = osu_header(3, title, artist, "Signature 4K", timing.preview_time_ms, timing.bpm,
                       timing.offset_ms, hp=4.5, cs=4.0, od=6.0, ar=5.0)
    lines.extend(
        f"{COL_X[col]},192,{t},128,{hs},{end_ms}:0:0:0:0:" if end_ms > t else f"{COL_X[col]},192,{t},1,{hs},0:0:0:0:"
        for t, col, end_ms, hs in notes
    )
    return StemMapResult("\n".join(lines) + "\n", "Keyfall 4-Stem HDemucs" if used_gpu else "Keyfall 4-Stem DSP", counts)
