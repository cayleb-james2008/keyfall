"""BeatSync v2 musical 4K Mania mapper using HPSS, onset snapping, and phrase-aware phrasing."""

from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np

from .mapper_dsp_common import AudioFeatures, GeneratedMap, compute_audio_features, osu_header
from .timing_analyzer import TimingAnalysis, analyze_timing

MANIA_COLS = (64, 192, 320, 448)

DIFF_PRESETS_MANIA = {
    "Normal": {"step_div": 2, "od": 6.0, "hp": 6.0, "chord_p": 0.12, "ln_p": 0.16, "density": 0.60},
    "Hard": {"step_div": 4, "od": 7.5, "hp": 7.0, "chord_p": 0.28, "ln_p": 0.18, "density": 0.74},
    "Expert": {"step_div": 4, "od": 8.5, "hp": 7.8, "chord_p": 0.40, "ln_p": 0.20, "density": 0.90},
}


def _phrase_energy_at(t_ms: int, duration_ms: int, curve: list[float]) -> float:
    if not curve or duration_ms <= 0:
        return 0.55
    pos = max(0.0, min(1.0, t_ms / float(duration_ms))) * (len(curve) - 1)
    idx = int(pos)
    nxt = min(len(curve) - 1, idx + 1)
    frac = pos - idx
    return float(curve[idx] * (1.0 - frac) + curve[nxt] * frac)


def _select_lane(
    preferred: list[int],
    last_col_time: list[int],
    hand_counts: list[int],
    prev_col: int,
    t_ms: int,
    min_jack_ms: int,
    pattern_bias: int,
) -> int:
    valid = [c for c in preferred if t_ms - last_col_time[c] >= min_jack_ms]
    if not valid:
        valid = [c for c in range(4) if t_ms - last_col_time[c] >= min_jack_ms]
    if not valid:
        return -1

    def score(col: int) -> tuple[float, int, int]:
        hand = 0 if col < 2 else 1
        hand_pen = float(hand_counts[hand] - hand_counts[1 - hand]) * 0.65
        repeat_pen = 2.5 if col == prev_col else 0.0
        flow_bonus = -0.35 if abs(col - prev_col) in (1, 2) else 0.0
        age_bonus = -min(1.8, (t_ms - last_col_time[col]) / 420.0)
        return (hand_pen + repeat_pen + flow_bonus + age_bonus, (col ^ pattern_bias) % 4, last_col_time[col])

    return min(valid, key=score)


def _build_grid_times(t_info: TimingAnalysis, step_div: int) -> list[tuple[int, int, bool]]:
    """Build quantized (time_ms, step_idx, is_downbeat) points anchored to real beats."""
    duration_ms = t_info.duration_ms
    beat_len_ms = 60000.0 / max(40.0, t_info.bpm)
    out: list[tuple[int, int, bool]] = []
    if len(t_info.beat_times) >= 4:
        beats_ms = [b * 1000.0 for b in t_info.beat_times if 250.0 <= b * 1000.0 < duration_ms - 550.0]
        down_set = {int(round(d * 10.0)) for d in t_info.downbeat_times}
        step_counter = 0
        for i, b_ms in enumerate(beats_ms):
            nxt_ms = beats_ms[i + 1] if i + 1 < len(beats_ms) else min(duration_ms - 550.0, b_ms + beat_len_ms)
            if nxt_ms - b_ms > beat_len_ms * 1.9 or nxt_ms - b_ms < 140.0:
                nxt_ms = b_ms + beat_len_ms
            is_down = int(round((b_ms / 1000.0) * 10.0)) in down_set or (i % 4 == 0)
            for s in range(step_div):
                t_val = b_ms + (nxt_ms - b_ms) * (s / float(step_div))
                if t_val < duration_ms - 550.0:
                    out.append((int(round(t_val)), step_counter, is_down and s == 0))
                    step_counter += 1
        if out:
            return out

    step_ms = beat_len_ms / step_div
    t = max(250.0, t_info.offset_ms + 400.0)
    idx = 0
    while t < duration_ms - 550.0:
        out.append((int(round(t)), idx, (idx % (step_div * 4)) == 0))
        t += step_ms
        idx += 1
    return out


def generate_mania_beatsync(
    audio_path: Path,
    title: str,
    artist: str,
    diff_name: str = "Normal",
    timing: TimingAnalysis | None = None,
    style: str = "balanced",
    features: AudioFeatures | None = None,
) -> GeneratedMap:
    """Generate a phrase-aware, beat-locked 4K Mania chart with HPSS onset separation."""
    t_info = timing or analyze_timing(audio_path)
    cfg = DIFF_PRESETS_MANIA.get(diff_name, DIFF_PRESETS_MANIA["Normal"])
    feat = features or compute_audio_features(audio_path)
    fps = feat.fps
    p_env, h_env = feat.p_env, feat.h_env
    low_e, mid_e, high_e = feat.low_e, feat.mid_e, feat.high_e
    n_frames = feat.n_frames
    duration_ms = t_info.duration_ms
    beat_len_ms = 60000.0 / max(40.0, t_info.bpm)
    step_div = cfg["step_div"]
    min_jack_ms = int(max(128, beat_len_ms * (0.46 if diff_name == "Normal" else 0.34 if diff_name == "Hard" else 0.28)))

    if style == "chordjack":
        chord_boost, ln_scale = 0.24, 0.35
    elif style == "tech":
        chord_boost, ln_scale = -0.04, 1.55
    elif style == "rice":
        chord_boost, ln_scale = 0.06, 0.0
    else:
        chord_boost, ln_scale = 0.0, 1.0

    lines = osu_header(
        mode_int=3, title=title, artist=artist, version=f"4K {diff_name}",
        preview_ms=t_info.preview_time_ms, bpm=t_info.bpm, offset_ms=t_info.offset_ms,
        hp=cfg["hp"], cs=4.0, od=cfg["od"], ar=5.0,
    )

    last_col_time = [-10_000] * 4
    hand_counts = [0, 0]
    prev_col = 0
    hit_objects: list[str] = []
    grid = _build_grid_times(t_info, step_div)
    pattern_mode = 0  # 0=stair, 1=trill, 2=out-in

    for t_ms, step_idx, is_downbeat in grid:
        if is_downbeat:
            pattern_mode = (step_idx // max(1, step_div * 4)) % 3
        f_idx = min(max(0, n_frames - 1), max(0, int(round((t_ms / 1000.0) * fps))))
        pv = float(p_env[f_idx])
        hv = float(h_env[f_idx])
        lv, mv, hv_b = float(low_e[f_idx]), float(mid_e[f_idx]), float(high_e[f_idx])
        phrase_e = _phrase_energy_at(t_ms, duration_ms, t_info.energy_curve)

        # Blend percussive snap + harmonic attack + spectral energy.
        score = 0.44 * pv + 0.22 * hv + 0.20 * lv + 0.14 * mv
        on_beat = (step_idx % step_div) == 0
        on_half = (step_idx % max(1, step_div // 2)) == 0
        local_peak = True
        if 0 < f_idx < n_frames - 1 and not on_beat:
            local_peak = (p_env[f_idx] + h_env[f_idx]) >= 0.88 * max(p_env[f_idx - 1] + h_env[f_idx - 1], p_env[f_idx + 1] + h_env[f_idx + 1])

        base_thr = 0.30 - 0.15 * cfg["density"] - 0.05 * (phrase_e - 0.45)
        if on_beat:
            thr = base_thr * 0.56
        elif on_half:
            thr = base_thr * 0.82
        else:
            thr = base_thr * 1.12

        if score < thr or not local_peak:
            continue

        # Musical lane phrasing driven by phrase pattern + band identity.
        if pattern_mode == 0:  # rolling staircase
            anchor = (step_idx // 1) % 4
            preferred = [anchor, (anchor + 1) % 4, 3 - anchor]
        elif pattern_mode == 1:  # alternating trill
            preferred = [0, 2] if (step_idx % 2 == 0) else [1, 3]
        else:  # band-mapped outer kicks / inner snare-melody
            preferred = [0, 3] if lv >= mv and lv >= hv_b else [1, 2]

        col = _select_lane(preferred, last_col_time, hand_counts, prev_col, t_ms, min_jack_ms, pattern_mode)
        if col < 0:
            continue

        # Phrase-aware chords during high-energy sections & strong beats.
        want_chord = (
            (on_beat or (diff_name == "Expert" and on_half and phrase_e > 0.72))
            and score > (0.46 - chord_boost - (0.06 if phrase_e > 0.7 else 0.0))
            and ((step_idx % max(1, step_div)) == 0 or phrase_e > 0.78)
        )
        # Expressive LNs during lower-density harmonic sustains.
        is_ln = (
            ln_scale > 0.0
            and not want_chord
            and on_beat
            and hv > 0.28
            and phrase_e < (0.82 if style == "tech" else 0.68)
            and (is_downbeat or (step_idx // step_div) % 4 == 2)
            and t_ms + int(beat_len_ms * 1.5) < duration_ms - 500
        )

        cols_here = [col]
        if want_chord and not is_ln:
            opp = [2, 3] if col < 2 else [0, 1]
            second = _select_lane(opp, last_col_time, hand_counts, col, t_ms, min_jack_ms, pattern_mode + 1)
            if second >= 0 and second != col:
                cols_here.append(second)

        for c in cols_here:
            x = MANIA_COLS[c]
            if is_ln and len(cols_here) == 1:
                mult = 1.0 if phrase_e > 0.52 else 1.5 if energy_ok(lv, mv) else 2.0
                ln_dur = int(round(beat_len_ms * mult))
                end_ms = min(duration_ms - 450, t_ms + max(180, ln_dur))
                hit_objects.append(f"{x},192,{t_ms},128,0,{end_ms}:0:0:0:0:")
                last_col_time[c] = end_ms
            else:
                hit_objects.append(f"{x},192,{t_ms},1,0,0:0:0:0:")
                last_col_time[c] = t_ms
            hand_counts[0 if c < 2 else 1] += 1
        prev_col = cols_here[-1]

    lines.extend(hit_objects)
    engine_label = "Keyfall BeatSync v2 (beat_this)" if t_info.engine == "beat_this" else "Keyfall BeatSync v2"
    return GeneratedMap(
        diff_name=f"4K {diff_name}",
        mode="mania",
        osu_text="\n".join(lines) + "\n",
        engine=engine_label,
        notes_count=len(hit_objects),
    )


def energy_ok(lv: float, mv: float) -> bool:
    return (lv + mv) > 0.65
