"""Instrument-locked 4-stem 4K Mania mapper (HDemucs ROCm + Butterworth DSP fallback)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path

import librosa
import numpy as np
from scipy.signal import butter, sosfiltfilt

from .mapper_flow import build_fluid_4k_osu
from .timing_analyzer import TimingAnalysis

logger = logging.getLogger(__name__)
SR = 22050
_STEM_NAMES = ("drums", "bass", "other", "vocals")
_HDEMUCS_CACHE: dict[str, object] = {}


@dataclass
class StemMapResult:
    osu_text: str
    engine: str
    stem_counts: dict[str, int]
    onset_peaks_ms: list[float] = field(default_factory=list)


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
        import soundfile as sf
        import torch
        import torchaudio

        if not torch.cuda.is_available():
            return _cpu_fallback_stems(y_mono), False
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


def generate_stem_4k_chart(
    audio_path: Path,
    title: str,
    artist: str,
    timing: TimingAnalysis,
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
    use_gpu: bool = True,
) -> StemMapResult:
    """Generate a single beat-locked, fluid 4-stem Signature 4K Mania .osu chart."""
    stems, used_gpu = _separate_with_engine(audio_path, use_gpu=use_gpu)
    osu_text, counts, onset_peaks_ms = build_fluid_4k_osu(
        title=title,
        artist=artist,
        timing=timing,
        stems=stems,
        subtitles=subtitles,
        crescendos=crescendos,
    )
    engine = "Keyfall 4-Stem BeatSync" if used_gpu else "Keyfall 4-Stem DSP"
    return StemMapResult(osu_text, engine, counts, onset_peaks_ms)
