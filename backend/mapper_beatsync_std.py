"""BeatSync v2 flow-aim osu! Standard mapper with HPSS sliders, streams, and phrase resets."""

from __future__ import annotations

import math
from pathlib import Path

import librosa
import numpy as np

from .mapper_dsp_common import AudioFeatures, GeneratedMap, compute_audio_features, osu_header
from .timing_analyzer import TimingAnalysis, analyze_timing

STD_MIN_X, STD_MAX_X = 48, 464
STD_MIN_Y, STD_MAX_Y = 48, 336

DIFF_PRESETS_STD = {
    "Normal": {"step_div": 2, "ar": 7.5, "od": 6.5, "cs": 3.8, "hp": 5.5, "density": 0.62, "sm": 1.35},
    "Hard": {"step_div": 4, "ar": 9.0, "od": 8.0, "cs": 4.2, "hp": 6.5, "density": 0.78, "sm": 1.65},
    "Expert": {"step_div": 4, "ar": 9.5, "od": 8.8, "cs": 4.5, "hp": 7.2, "density": 0.92, "sm": 1.90},
}


def _clamp_xy(x: float, y: float) -> tuple[int, int]:
    return (
        int(max(STD_MIN_X, min(STD_MAX_X, round(x)))),
        int(max(STD_MIN_Y, min(STD_MAX_Y, round(y)))),
    )


def _phrase_energy(t_ms: int, duration_ms: int, curve: list[float]) -> float:
    if not curve or duration_ms <= 0:
        return 0.55
    pos = max(0.0, min(1.0, t_ms / float(duration_ms))) * (len(curve) - 1)
    idx = int(pos)
    nxt = min(len(curve) - 1, idx + 1)
    frac = pos - idx
    return float(curve[idx] * (1.0 - frac) + curve[nxt] * frac)


def _build_flow_step(
    cx: float,
    cy: float,
    angle: float,
    dist: float,
    turn: float,
) -> tuple[int, int, float]:
    next_angle = angle + turn
    # Gently steer inward when approaching playfield edges so jumps never slam walls.
    dx_center = 256.0 - cx
    dy_center = 192.0 - cy
    edge_dist = math.hypot(dx_center, dy_center)
    if edge_dist > 155.0:
        target_angle = math.atan2(dy_center, dx_center)
        diff = ((target_angle - next_angle + math.pi) % (math.pi * 2)) - math.pi
        next_angle += diff * 0.58
    nx, ny = _clamp_xy(cx + math.cos(next_angle) * dist, cy + math.sin(next_angle) * dist)
    return nx, ny, next_angle


def generate_std_beatsync(
    audio_path: Path,
    title: str,
    artist: str,
    diff_name: str = "Normal",
    timing: TimingAnalysis | None = None,
    features: AudioFeatures | None = None,
) -> GeneratedMap:
    """Generate a flow-aim osu! Standard .osu chart using HPSS harmonic sliders & percussive hits."""
    t_info = timing or analyze_timing(audio_path)
    cfg = DIFF_PRESETS_STD.get(diff_name, DIFF_PRESETS_STD["Normal"])
    feat = features or compute_audio_features(audio_path)
    fps = feat.fps
    p_env, h_env = feat.p_env, feat.h_env
    low_e, mid_e, high_e = feat.low_e, feat.mid_e, feat.high_e
    n_frames = feat.n_frames
    duration_ms = t_info.duration_ms
    beat_len_ms = 60000.0 / max(40.0, t_info.bpm)
    step_ms = beat_len_ms / (1.0 if diff_name == "Normal" else 2.0)

    lines = osu_header(
        mode_int=0, title=title, artist=artist, version=f"Std {diff_name}",
        preview_ms=t_info.preview_time_ms, bpm=t_info.bpm, offset_ms=t_info.offset_ms,
        hp=cfg["hp"], cs=cfg["cs"], od=cfg["od"], ar=cfg["ar"], sm=cfg["sm"],
    )

    hit_objects: list[str] = []
    angle = -0.35
    cx, cy = 256.0, 192.0
    t = max(450.0, t_info.offset_ms + 600.0)
    beat_idx = 0
    spinner_done = False

    while t < duration_ms - 950.0:
        f_idx = min(max(0, n_frames - 1), max(0, int(round((t / 1000.0) * fps))))
        pv, hv = float(p_env[f_idx]), float(h_env[f_idx])
        energy = float(0.42 * pv + 0.24 * hv + 0.20 * low_e[f_idx] + 0.14 * mid_e[f_idx])
        phrase_e = _phrase_energy(int(t), duration_ms, t_info.energy_curve)
        t_ms = int(round(t))

        # Centered climax spinner at ~72% track duration.
        if not spinner_done and t > duration_ms * 0.72 and t + 2200.0 < duration_ms - 650.0:
            end_ms = int(t_ms + min(2400.0, beat_len_ms * 4.0))
            hit_objects.append(f"256,192,{t_ms},12,0,{end_ms},0:0:0:0:")
            spinner_done = True
            t = end_ms + beat_len_ms
            beat_idx += 4
            cx, cy = 256.0, 192.0
            continue

        is_phrase_start = (beat_idx % (8 if diff_name == "Normal" else 6)) == 0
        new_combo = 4 if is_phrase_start else 0

        # Smooth flowing spacing scaled by song phrase energy.
        base_dist = (62.0 if diff_name == "Normal" else 82.0 if diff_name == "Hard" else 98.0)
        dist = base_dist + (46.0 if phrase_e > 0.68 else 24.0) * min(1.0, energy)
        turn_sign = 1.0 if (beat_idx % 12 < 6) else -1.0
        turn = turn_sign * (0.48 + 0.28 * (beat_idx % 3))
        nx, ny, angle = _build_flow_step(cx, cy, angle, dist, turn)

        # Short rhythmic 1/4 stream burst on intense drops in Hard/Expert.
        if (
            diff_name != "Normal"
            and phrase_e > 0.74
            and pv > 0.56
            and (beat_idx % 8 == 4)
            and t + beat_len_ms * 1.1 < duration_ms - 950.0
        ):
            stream_len = 3 if diff_name == "Hard" else 4
            sx, sy = float(nx), float(ny)
            s_ang = angle
            for k in range(stream_len):
                st_ms = int(round(t + k * (beat_len_ms / 4.0)))
                hit_objects.append(f"{int(round(sx))},{int(round(sy))},{st_ms},{1 | (4 if k == 0 else 0)},0,0:0:0:0:")
                sx, sy, s_ang = _build_flow_step(sx, sy, s_ang, 34.0, turn_sign * 0.26)
            cx, cy = sx, sy
            angle = s_ang
            t += beat_len_ms * (stream_len / 4.0) + step_ms * 0.5
            beat_idx += 2
            continue

        # Harmonic sustain -> smooth curved Bezier slider with readable arc.
        want_slider = (
            (hv >= pv * 0.85 or (beat_idx % 4 == 1))
            and energy >= (0.28 - 0.12 * cfg["density"])
            and t + beat_len_ms * 1.3 < duration_ms - 900.0
        )
        if want_slider:
            slide_dist = 82.0 + 36.0 * min(1.0, phrase_e)
            tx, ty, s_ang = _build_flow_step(nx, ny, angle, slide_dist, turn_sign * 0.35)
            mx, my = _clamp_xy(
                (nx + tx) * 0.5 - math.sin(s_ang) * (28.0 * turn_sign),
                (ny + ty) * 0.5 + math.cos(s_ang) * (28.0 * turn_sign),
            )
            length = max(72.0, min(195.0, math.hypot(tx - nx, ty - ny) * 1.12))
            hit_objects.append(
                f"{nx},{ny},{t_ms},{2 | new_combo},0,B|{mx}:{my}|{tx}:{ty},1,{length:.1f}"
            )
            cx, cy = float(tx), float(ty)
            angle = s_ang
            t += beat_len_ms
            beat_idx += 2
        elif energy >= (0.26 - 0.14 * cfg["density"]) or (beat_idx % 2 == 0):
            hit_objects.append(f"{nx},{ny},{t_ms},{1 | new_combo},0,0:0:0:0:")
            cx, cy = float(nx), float(ny)
            t += step_ms
            beat_idx += 1
        else:
            t += step_ms
            beat_idx += 1

    lines.extend(hit_objects)
    engine_label = "Keyfall BeatSync v2 (beat_this)" if t_info.engine == "beat_this" else "Keyfall BeatSync v2"
    return GeneratedMap(
        diff_name=f"Std {diff_name}",
        mode="standard",
        osu_text="\n".join(lines) + "\n",
        engine=engine_label,
        notes_count=len(hit_objects),
    )
