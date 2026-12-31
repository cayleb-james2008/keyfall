"""Unified Signature 4K chart generator (Mapperatorinator v32 + Piano DSP fallback)."""

from __future__ import annotations

import logging
import shutil
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

from . import config
from .chart_gates import MANIA_COL_X, parse_mania, split_osu
from .map_qa import compute_star_rating
from .mapper_dsp_common import osu_header
from .mapper_stems import generate_stem_4k_chart
from .mapper_v32_engine import compute_target_star, generate_v32_mania_osu, is_v32_available
from .timing_analyzer import TimingAnalysis, analyze_timing

logger = logging.getLogger(__name__)
SR = 22050


@dataclass
class SignatureMapResult:
    osu_text: str
    engine: str
    stem_counts: dict[str, int] = field(default_factory=dict)
    onset_peaks_ms: list[float] = field(default_factory=list)
    neural: bool = False


def _objs_from_osu(osu_text: str) -> list[tuple[int, int, int, int]]:
    secs, _, _ = split_osu(osu_text)
    return parse_mania(dict(secs).get("[HitObjects]", []))


def _splice_active_dead_gaps(
    audio_path: Path,
    title: str,
    artist: str,
    timing: TimingAnalysis,
    osu_text: str,
    objs: list[tuple[int, int, int, int]],
    gap_ms: int = 4500,
) -> tuple[str, int]:
    """Fill >4.5s active-audio gaps using Pitch-Contour Piano fallback; leave silence empty."""
    if not objs:
        return osu_text, 0
    y, sr = librosa.load(str(audio_path), sr=SR, mono=True)
    if y.size < sr:
        return osu_text, 0
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
    nz = rms[rms > 0.005]
    med_rms = float(np.median(nz)) if nz.size else 0.01
    dur_ms = int(round(len(y) * 1000.0 / sr))
    ts = sorted({t for t, _, _, _ in objs})

    gaps: list[tuple[int, int]] = []
    pairs = [(0, ts[0])] + [(ts[i], ts[i + 1]) for i in range(len(ts) - 1)] + [(ts[-1], dur_ms)]
    for s_ms, e_ms in pairs:
        if e_ms - s_ms <= gap_ms:
            continue
        f0 = int(max(0, s_ms / 1000.0 * sr / 256))
        f1 = int(min(rms.size, e_ms / 1000.0 * sr / 256))
        if f1 > f0 and float(np.mean(rms[f0:f1])) > med_rms * 0.30:
            gaps.append((s_ms + 350, e_ms - 350))
    if not gaps:
        return osu_text, 0

    fb = generate_stem_4k_chart(audio_path, title, artist, timing, use_gpu=False)
    fb_objs = _objs_from_osu(fb.osu_text)
    added: list[tuple[int, int, int, int]] = []
    for gs, ge in gaps:
        for t, col, end_ms, hs in fb_objs:
            if gs <= t <= ge:
                ne = min(ge, end_ms) if end_ms > t else t
                ne = ne if ne - t >= 220 else t
                added.append((t, col, ne, hs))
    if not added:
        return osu_text, 0

    merged = sorted(objs + added, key=lambda o: (o[0], o[1]))
    secs, _, _ = split_osu(osu_text)
    out: list[str] = []
    for name, lines in secs:
        if name == "__header__":
            out.extend(lines)
            continue
        out.append(name)
        if name == "[HitObjects]":
            out.extend(
                f"{MANIA_COL_X[c]},192,{t},128,{hs},{e}:0:0:0:0:" if e > t else f"{MANIA_COL_X[c]},192,{t},1,{hs},0:0:0:0:"
                for t, c, e, hs in merged
            )
        else:
            out.extend(lines)
    return "\n".join(out).rstrip() + "\n", len(added)


def _generate_per_chapter_edit(
    audio_path: Path,
    title: str,
    artist: str,
    timing: TimingAnalysis,
    chapters: list[dict],
    subtitles: list[dict] | None,
    crescendos: list[dict] | None,
) -> SignatureMapResult:
    """Loudness-normalize and map each Edit chapter independently with v32/gamemode=3."""
    y_full, sr = librosa.load(str(audio_path), sr=SR, mono=True)
    dur_ms = int(round(len(y_full) * 1000.0 / sr))
    ordered = sorted(chapters, key=lambda c: int(c.get("startMs", 0)))
    all_tps: list[tuple[float, float]] = []
    all_objs: list[tuple[int, int, int, int]] = []
    label = "Mapperatorinator v32 (4K)"
    piano_chapters = 0

    tmp_dir = Path(tempfile.mkdtemp(prefix="keyfall_edit_v32_", dir=str(config.LOCK_PATH.parent)))
    try:
        for idx, ch in enumerate(ordered):
            s_ms = max(0, int(ch.get("startMs", 0)))
            e_ms = min(dur_ms, int(ordered[idx + 1].get("startMs", dur_ms)) if idx + 1 < len(ordered) else dur_ms)
            if e_ms - s_ms < 1500:
                continue
            seg = y_full[int(s_ms / 1000.0 * sr) : int(e_ms / 1000.0 * sr)].copy()
            rms = float(np.sqrt(np.mean(seg ** 2)) + 1e-8)
            seg = np.clip(seg * min(8.0, 0.16 / rms), -0.98, 0.98).astype(np.float32)
            ch_wav = tmp_dir / f"ch_{idx}.wav"
            sf.write(str(ch_wav), seg, sr, subtype="PCM_16")

            ch_timing = analyze_timing(ch_wav, use_beat_this=True, use_gpu=True)
            tp_ms = float(s_ms) + float(ch_timing.offset_ms)
            if all_tps and tp_ms <= all_tps[-1][0] + 50.0:
                tp_ms = all_tps[-1][0] + 50.0
            all_tps.append((round(tp_ms, 2), round(ch_timing.bpm, 2)))

            ch_dur_s = max(1.0, (e_ms - s_ms) / 1000.0)
            target = compute_target_star(ch_timing)
            osu_ch, label = generate_v32_mania_osu(
                ch_wav, f"{title} #{idx + 1}", artist, ch_timing, target_star=target, seed=42 + idx,
            )
            objs_ch = _objs_from_osu(osu_ch)
            ch_nps = len(objs_ch) / ch_dur_s

            if 0.5 <= ch_nps < 1.5:
                osu_ch, label = generate_v32_mania_osu(
                    ch_wav, f"{title} #{idx + 1}", artist, ch_timing, target_star=target + 0.55, seed=100 + idx,
                )
                objs_ch = _objs_from_osu(osu_ch)
                ch_nps = len(objs_ch) / ch_dur_s

            if ch_nps < 0.8:
                ch_subs = [
                    {**sb, "startMs": max(0, int(sb["startMs"]) - s_ms), "endMs": int(sb["endMs"]) - s_ms}
                    for sb in (subtitles or [])
                    if int(sb.get("endMs", 0)) > s_ms and int(sb.get("startMs", 0)) < e_ms
                ]
                ch_cresc = [
                    {**cr, "startMs": max(0, int(cr["startMs"]) - s_ms), "endMs": int(cr["endMs"]) - s_ms}
                    for cr in (crescendos or [])
                    if int(cr.get("endMs", 0)) > s_ms and int(cr.get("startMs", 0)) < e_ms
                ]
                fb = generate_stem_4k_chart(ch_wav, f"{title} #{idx + 1}", artist, ch_timing, ch_subs, ch_cresc, use_gpu=False)
                objs_ch = _objs_from_osu(fb.osu_text)
                piano_chapters += 1

            cap_end = e_ms - 130 if idx + 1 < len(ordered) else dur_ms - 200
            lo_bound = max(150, s_ms + 80)
            for t_c, col, end_c, hs in objs_ch:
                gt = s_ms + t_c
                if gt < lo_bound or gt >= cap_end:
                    continue
                ge = s_ms + end_c if end_c > t_c else gt
                if ge > cap_end:
                    ge = cap_end if (cap_end - gt >= 220) else gt
                all_objs.append((gt, col, ge, hs))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    all_objs.sort(key=lambda o: (o[0], o[1]))
    tp_0 = all_tps[0] if all_tps else (timing.offset_ms, timing.bpm)
    lines = osu_header(
        3, title, artist, "Signature 4K",
        timing.preview_time_ms, tp_0[1], tp_0[0],
        hp=4.5, cs=4.0, od=6.5, ar=5.0,
        section_timings=all_tps or None,
    )
    lines.extend(
        f"{MANIA_COL_X[c]},192,{t},128,{hs},{e}:0:0:0:0:" if e > t else f"{MANIA_COL_X[c]},192,{t},1,{hs},0:0:0:0:"
        for t, c, e, hs in all_objs
    )
    osu_text = "\n".join(lines) + "\n"
    if piano_chapters:
        logger.info("Used Piano 4K fallback for %d quiet/speech chapter(s) in %s", piano_chapters, title)
    return SignatureMapResult(osu_text=osu_text, engine=label, neural=True)


def generate_signature_4k_chart(
    audio_path: Path,
    title: str,
    artist: str,
    timing: TimingAnalysis,
    chapters: list[dict] | None = None,
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
    use_gpu: bool = True,
) -> SignatureMapResult:
    """Generate a Signature 4K chart via Mapperatorinator v32 (or Piano 4K fallback)."""
    if not use_gpu or not is_v32_available():
        fb = generate_stem_4k_chart(audio_path, title, artist, timing, subtitles, crescendos, use_gpu=use_gpu)
        return SignatureMapResult(fb.osu_text, fb.engine, fb.stem_counts, fb.onset_peaks_ms, neural=False)

    try:
        if chapters and len(chapters) > 1:
            return _generate_per_chapter_edit(audio_path, title, artist, timing, chapters, subtitles, crescendos)

        target = compute_target_star(timing)
        osu_text, label = generate_v32_mania_osu(audio_path, title, artist, timing, target_star=target)
        objs = _objs_from_osu(osu_text)
        dur_s = max(1.0, float(timing.duration_ms) / 1000.0)
        stars = compute_star_rating(osu_text) if objs else 0.0
        nps = len(objs) / dur_s

        if stars < 1.55 or nps < 1.8:
            osu_retry, label = generate_v32_mania_osu(audio_path, title, artist, timing, target_star=target + 0.55, seed=77)
            objs_retry = _objs_from_osu(osu_retry)
            if len(objs_retry) > len(objs):
                osu_text, objs = osu_retry, objs_retry
        elif stars > 3.95:
            osu_retry, label = generate_v32_mania_osu(audio_path, title, artist, timing, target_star=max(1.8, target - 0.55), seed=77)
            objs_retry = _objs_from_osu(osu_retry)
            if objs_retry:
                osu_text, objs = osu_retry, objs_retry

        osu_text, spliced = _splice_active_dead_gaps(audio_path, title, artist, timing, osu_text, objs)
        if spliced:
            logger.info("Filled active dead gap(s) with %d Piano 4K note(s) in %s", spliced, title)
        return SignatureMapResult(osu_text=osu_text, engine=label, neural=True)
    except Exception as exc:
        logger.warning("Mapperatorinator v32 failed (%s); falling back to Piano 4K DSP.", exc)
        fb = generate_stem_4k_chart(audio_path, title, artist, timing, subtitles, crescendos, use_gpu=False)
        return SignatureMapResult(fb.osu_text, fb.engine, fb.stem_counts, fb.onset_peaks_ms, neural=False)
