"""Fast (<3s) deterministic DSP fallback mapper for 4K Mania and osu! Standard."""

from __future__ import annotations

import math
from pathlib import Path

import librosa

from .mapper_dsp_common import GeneratedMap, band_envelopes, osu_header
from .timing_analyzer import TimingAnalysis, analyze_timing

MANIA_COLS = (64, 192, 320, 448)
STD_MIN_X, STD_MAX_X = 48, 464
STD_MIN_Y, STD_MAX_Y = 48, 336

DIFF_PRESETS_MANIA = {
    "Normal": {"step_div": 2, "od": 6.0, "hp": 6.0, "chord_p": 0.10, "ln_p": 0.14, "density": 0.58},
    "Hard": {"step_div": 4, "od": 7.5, "hp": 7.0, "chord_p": 0.24, "ln_p": 0.18, "density": 0.72},
    "Expert": {"step_div": 4, "od": 8.5, "hp": 7.8, "chord_p": 0.36, "ln_p": 0.22, "density": 0.90},
}

DIFF_PRESETS_STD = {
    "Normal": {"step_div": 2, "ar": 7.5, "od": 6.5, "cs": 3.8, "hp": 5.5, "density": 0.62},
    "Hard": {"step_div": 4, "ar": 9.0, "od": 8.0, "cs": 4.2, "hp": 6.5, "density": 0.78},
    "Expert": {"step_div": 4, "ar": 9.5, "od": 8.8, "cs": 4.5, "hp": 7.2, "density": 0.92},
}


def _pick_lane(
    band: str,
    last_col_time: list[int],
    hand_counts: list[int],
    t_ms: int,
    min_jack_ms: int,
    step_idx: int,
) -> int:
    candidates = [0, 3] if band == "low" else [1, 2] if band == "mid" else [0, 1, 2, 3]
    valid = [c for c in candidates if t_ms - last_col_time[c] >= min_jack_ms]
    if not valid:
        valid = [c for c in range(4) if t_ms - last_col_time[c] >= min_jack_ms]
    if not valid:
        return -1

    def score(col: int) -> tuple[int, int, int]:
        hand = 0 if col < 2 else 1
        return (hand_counts[hand], last_col_time[col], (col + step_idx) % 4)

    return min(valid, key=score)


def generate_mania_dsp(
    audio_path: Path,
    title: str,
    artist: str,
    diff_name: str = "Normal",
    timing: TimingAnalysis | None = None,
    style: str = "balanced",
) -> GeneratedMap:
    """Generate a playable, balanced 4K Mania .osu chart using sub-band DSP."""
    t_info = timing or analyze_timing(audio_path)
    cfg = DIFF_PRESETS_MANIA.get(diff_name, DIFF_PRESETS_MANIA["Normal"])
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    hop = 512
    low_e, mid_e, high_e = band_envelopes(y, sr, hop=hop)
    fps = sr / hop
    duration_ms = t_info.duration_ms

    beat_len_ms = 60000.0 / max(40.0, t_info.bpm)
    step_ms = beat_len_ms / cfg["step_div"]
    min_jack_ms = int(max(135, beat_len_ms * (0.45 if diff_name == "Normal" else 0.36)))
    if style == "chordjack":
        chord_boost, ln_scale = 0.22, 0.45
    elif style == "tech":
        chord_boost, ln_scale = -0.05, 1.65
    elif style == "rice":
        chord_boost, ln_scale = 0.05, 0.0
    else:
        chord_boost, ln_scale = 0.0, 1.0

    lines = osu_header(
        mode_int=3, title=title, artist=artist, version=f"4K {diff_name}",
        preview_ms=t_info.preview_time_ms, bpm=t_info.bpm, offset_ms=t_info.offset_ms,
        hp=cfg["hp"], cs=4.0, od=cfg["od"], ar=5.0,
    )

    last_col_time = [-10_000] * 4
    hand_counts = [0, 0]
    hit_objects: list[str] = []

    t = t_info.offset_ms + 500.0
    step_idx = 0
    while t < duration_ms - 600.0:
        f_idx = min(len(low_e) - 1, max(0, int(round((t / 1000.0) * fps))))
        lv, mv, hv = float(low_e[f_idx]), float(mid_e[f_idx]), float(high_e[f_idx])
        energy = 0.50 * lv + 0.32 * mv + 0.18 * hv
        on_beat = (step_idx % cfg["step_div"]) == 0
        on_half = (step_idx % max(1, cfg["step_div"] // 2)) == 0
        threshold = 0.26 - 0.14 * cfg["density"]
        if on_beat:
            threshold *= 0.65
        elif on_half:
            threshold *= 0.85

        t_ms = int(round(t))
        if energy >= threshold:
            band = "low" if lv >= mv and lv >= hv else "mid" if mv >= hv else "high"
            col = _pick_lane(band, last_col_time, hand_counts, t_ms, min_jack_ms, step_idx)
            if col >= 0:
                is_ln = (
                    ln_scale > 0.0
                    and energy > 0.42
                    and on_beat
                    and ((step_idx // cfg["step_div"]) % 5 == 0 or (style == "tech" and step_idx % 4 == 0))
                    and t_ms + int(beat_len_ms * 1.5) < duration_ms - 500
                )
                cols_here = [col]
                want_chord = (
                    on_beat
                    and energy > (0.55 - chord_boost)
                    and ((step_idx // cfg["step_div"]) % 3 == 0)
                )
                if want_chord and not is_ln:
                    second = _pick_lane(
                        "mid" if band == "low" else "low",
                        last_col_time, hand_counts, t_ms, min_jack_ms, step_idx + 1,
                    )
                    if second >= 0 and second != col:
                        cols_here.append(second)

                for c in cols_here:
                    x = MANIA_COLS[c]
                    if is_ln and len(cols_here) == 1:
                        ln_dur = int(round(beat_len_ms * (1.0 if energy < 0.72 else 1.5)))
                        end_ms = min(duration_ms - 400, t_ms + max(180, ln_dur))
                        hit_objects.append(f"{x},192,{t_ms},128,0,{end_ms}:0:0:0:0:")
                        last_col_time[c] = end_ms
                    else:
                        hit_objects.append(f"{x},192,{t_ms},1,0,0:0:0:0:")
                        last_col_time[c] = t_ms
                    hand_counts[0 if c < 2 else 1] += 1

        t += step_ms
        step_idx += 1

    lines.extend(hit_objects)
    return GeneratedMap(
        diff_name=f"4K {diff_name}",
        mode="mania",
        osu_text="\n".join(lines) + "\n",
        engine="musical-dsp",
        notes_count=len(hit_objects),
    )


def generate_std_dsp(
    audio_path: Path,
    title: str,
    artist: str,
    diff_name: str = "Normal",
    timing: TimingAnalysis | None = None,
) -> GeneratedMap:
    """Generate a playable osu! Standard .osu chart with flow-aim circles, sliders, spinners."""
    t_info = timing or analyze_timing(audio_path)
    cfg = DIFF_PRESETS_STD.get(diff_name, DIFF_PRESETS_STD["Normal"])
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    hop = 512
    low_e, mid_e, high_e = band_envelopes(y, sr, hop=hop)
    fps = sr / hop
    duration_ms = t_info.duration_ms
    beat_len_ms = 60000.0 / max(40.0, t_info.bpm)
    step_ms = beat_len_ms / max(1, cfg["step_div"] // 2 if diff_name == "Normal" else 2)

    lines = osu_header(
        mode_int=0, title=title, artist=artist, version=f"Std {diff_name}",
        preview_ms=t_info.preview_time_ms, bpm=t_info.bpm, offset_ms=t_info.offset_ms,
        hp=cfg["hp"], cs=cfg["cs"], od=cfg["od"], ar=cfg["ar"], sm=1.5,
    )

    hit_objects: list[str] = []
    angle = 0.0
    cx, cy = 256.0, 192.0
    t = t_info.offset_ms + 700.0
    step_idx = 0
    spinner_done = False

    def clamp_xy(x: float, y_val: float) -> tuple[int, int]:
        return (
            int(max(STD_MIN_X, min(STD_MAX_X, round(x)))),
            int(max(STD_MIN_Y, min(STD_MAX_Y, round(y_val)))),
        )

    while t < duration_ms - 900.0:
        f_idx = min(len(low_e) - 1, max(0, int(round((t / 1000.0) * fps))))
        energy = float(0.5 * low_e[f_idx] + 0.35 * mid_e[f_idx] + 0.15 * high_e[f_idx])
        t_ms = int(round(t))

        if not spinner_done and t > duration_ms * 0.72 and t + 2200 < duration_ms - 600:
            end_ms = int(t_ms + min(2200, beat_len_ms * 4))
            hit_objects.append(f"256,192,{t_ms},12,0,{end_ms},0:0:0:0:")
            spinner_done = True
            t = end_ms + beat_len_ms
            step_idx += 4
            continue

        if energy >= (0.30 - 0.14 * cfg["density"]) or (step_idx % 2 == 0):
            dist = 70.0 + (75.0 if diff_name != "Normal" else 40.0) * min(1.0, energy)
            angle += 0.68 if (step_idx % 8 < 4) else -0.62
            nx, ny = clamp_xy(cx + math.cos(angle) * dist, cy + math.sin(angle) * dist)
            if math.hypot(nx - cx, ny - cy) < 35:
                nx, ny = clamp_xy(256 + math.cos(angle) * 120, 192 + math.sin(angle) * 90)
            new_combo = 4 if (step_idx % 6 == 0) else 0

            if step_idx % 4 == 1 and energy > 0.35 and t + beat_len_ms * 1.2 < duration_ms - 800:
                tx, ty = clamp_xy(nx + math.cos(angle + 0.45) * 95, ny + math.sin(angle + 0.45) * 75)
                mx, my = clamp_xy(
                    (nx + tx) * 0.5 + math.sin(angle) * 32,
                    (ny + ty) * 0.5 - math.cos(angle) * 32,
                )
                length = max(60.0, min(180.0, math.hypot(tx - nx, ty - ny) * 1.1))
                hit_objects.append(
                    f"{nx},{ny},{t_ms},{2 | new_combo},0,B|{mx}:{my}|{tx}:{ty},1,{length:.1f}"
                )
                cx, cy = float(tx), float(ty)
                t += beat_len_ms
            else:
                hit_objects.append(f"{nx},{ny},{t_ms},{1 | new_combo},0,0:0:0:0:")
                cx, cy = float(nx), float(ny)
                t += step_ms
        else:
            t += step_ms
        step_idx += 1

    lines.extend(hit_objects)
    return GeneratedMap(
        diff_name=f"Std {diff_name}",
        mode="standard",
        osu_text="\n".join(lines) + "\n",
        engine="musical-dsp",
        notes_count=len(hit_objects),
    )
