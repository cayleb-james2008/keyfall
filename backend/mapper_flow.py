"""Beat-locked, hand-alternating 4-finger flow allocator for 4-stem 4K Mania charts."""

from __future__ import annotations

import numpy as np

from .mapper_dsp_common import osu_header
from .mapper_grid import GridSlot, build_beat_grid, sample_stems_on_grid
from .timing_analyzer import TimingAnalysis

COL_X = (64, 192, 320, 448)


def _in_window(t_ms: int, windows: list[dict] | None, key: str | None = None, val: str | None = None) -> bool:
    for w in windows or []:
        if key and str(w.get(key, "")).lower() != str(val).lower():
            continue
        if int(w.get("startMs", 0)) <= t_ms <= int(w.get("endMs", 0)):
            return True
    return False


def _choose_lane(
    preferred: list[int],
    t_ms: int,
    prev_t: int,
    prev_col: int,
    last_hand: int,
    lane_last_end: list[int],
    col_counts: list[int],
    min_jack_ms: int,
    exclude: set[int] | None = None,
) -> int:
    excl = exclude or set()
    valid = [c for c in range(4) if c not in excl and (t_ms - lane_last_end[c]) >= 145]
    if not valid:
        return -1
    mean_cnt = sum(col_counts) / 4.0
    fast_run = (t_ms - prev_t) < 205

    def score(col: int) -> float:
        hand = 0 if col < 2 else 1
        s = 0.0
        if col in preferred:
            s -= 1.4 - preferred.index(col) * 0.25
        if col == prev_col:
            s += 4.2 if (t_ms - prev_t) < min_jack_ms else 1.15
        if fast_run and last_hand >= 0:
            s += -1.35 if hand != last_hand else 1.65
        elif last_hand >= 0 and hand == last_hand:
            s += 0.38
        s += (col_counts[col] - mean_cnt) * 0.14
        s -= min(0.9, (t_ms - lane_last_end[col]) / 700.0)
        return s

    return min(valid, key=score)


def allocate_fluid_4k_notes(
    slots: list[GridSlot],
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
) -> tuple[list[tuple[int, int, int, int]], dict[str, int]]:
    """Convert beat-locked stem slots into ergonomic, hand-alternating 4K Mania notes."""
    if not slots:
        return [], {"kick": 0, "snare": 0, "melody": 0, "hihat": 0, "bass": 0}
    nz = [s.energy for s in slots if s.energy > 0.04]
    med_e = float(np.median(nz)) if nz else 0.5
    lane_last_end = [-2000, -2000, -2000, -2000]
    col_counts = [0, 0, 0, 0]
    recent_t: list[int] = []
    counts = {"kick": 0, "snare": 0, "melody": 0, "hihat": 0, "bass": 0}
    notes: list[tuple[int, int, int, int]] = []
    prev_t, prev_col, last_hand, prev_cent, dir_sign = -2000, -1, -1, 0.0, 1

    for sl in slots:
        recent_t = [rt for rt in recent_t if sl.t_ms - rt <= 1000]
        e_ratio = sl.energy / max(0.05, med_e)
        is_whisper = _in_window(sl.t_ms, subtitles, "intensity", "whisper")
        is_cresc = _in_window(sl.t_ms, crescendos)
        if is_whisper:
            cap_nps, max_chord, max_lns, thr_scale = 3.2, 1, 1, 1.25
        elif is_cresc or e_ratio >= 1.32:
            cap_nps, max_chord, max_lns, thr_scale = 9.0, 2, 2, 0.88
        elif e_ratio < 0.62:
            cap_nps, max_chord, max_lns, thr_scale = 3.4, 1, 1, 1.18
        else:
            cap_nps, max_chord, max_lns, thr_scale = 6.2, 2 if sl.sub_idx == 0 else 1, 1, 1.0

        sub_boost = 1.28 if sl.sub_idx == 0 else (1.06 if sl.sub_idx == 2 else 0.84)
        k_sc, s_sc = sl.kick * 1.15 * sub_boost, sl.snare * 1.08 * sub_boost
        m_sc = sl.mel * 0.96 * sub_boost
        h_sc = sl.hat * 0.72 * (1.05 if sl.sub_idx in (2, 3) else 0.78)
        b_sc = sl.bass * 0.82 * (1.12 if sl.sub_idx == 0 else 0.65)

        active_lns = sum(1 for le in lane_last_end if le > sl.t_ms)
        min_thr = 0.28 * thr_scale
        picks: list[tuple[str, float, int]] = []
        if k_sc >= min_thr:
            picks.append(("kick", k_sc, 4))
        if s_sc >= min_thr:
            picks.append(("snare", s_sc, 8))
        if m_sc >= min_thr * 1.05:
            picks.append(("melody", m_sc, 0))
        if b_sc >= min_thr * 1.18 and sl.sub_idx == 0:
            picks.append(("bass", b_sc, 4))
        if not picks and h_sc >= min_thr * 1.08 and sl.sub_idx in (1, 2, 3) and len(recent_t) < cap_nps - 1.0:
            picks.append(("hihat", h_sc, 2))
        if not picks:
            continue

        picks.sort(key=lambda x: -x[1])
        primary_stem, primary_sc, primary_hs = picks[0]
        if len(recent_t) >= cap_nps and primary_sc < 0.92:
            continue
        if sl.beat_idx % 8 == 0 and sl.sub_idx == 0:
            dir_sign *= -1

        if primary_stem == "melody" and prev_cent > 0.0 and sl.centroid > 0.0:
            if sl.centroid > prev_cent * 1.06:
                preferred = [min(3, max(0, prev_col + 1)), 3, 2]
            elif sl.centroid < prev_cent * 0.94:
                preferred = [max(0, min(3, prev_col - 1)), 0, 1]
            else:
                preferred = [1, 2, 0, 3]
        elif primary_stem in ("kick", "bass"):
            preferred = [0, 3] if (sl.beat_idx % 2 == 0) else [3, 0]
        elif primary_stem == "snare":
            preferred = [2, 1] if last_hand == 0 else [1, 2]
        else:
            nxt = (prev_col + dir_sign) % 4 if prev_col >= 0 else 0
            preferred = [nxt, (nxt + 2) % 4, (nxt + 1) % 4]

        if sl.centroid > 0.0:
            prev_cent = sl.centroid
        min_jack_ms = max(185, int(round(sl.beat_ms * 0.44)))
        col = _choose_lane(preferred, sl.t_ms, prev_t, prev_col, last_hand, lane_last_end, col_counts, min_jack_ms)
        if col < 0:
            continue

        end_ms = sl.t_ms
        want_ln = (
            active_lns < max_lns
            and len(recent_t) < cap_nps * 0.78
            and ((primary_stem == "melody" and sl.mel_sustain_beats >= 1.15) or (primary_stem == "bass" and sl.bass_sustain_beats >= 1.35))
        )
        if want_ln:
            raw_beats = sl.mel_sustain_beats if primary_stem == "melody" else sl.bass_sustain_beats
            snap_beats = 2.0 if raw_beats >= 1.85 else (1.5 if raw_beats >= 1.4 else 1.0)
            end_ms = sl.t_ms + int(round(snap_beats * sl.beat_ms))

        notes.append((sl.t_ms, col, end_ms, primary_hs))
        lane_last_end[col] = end_ms
        col_counts[col] += 1
        recent_t.append(sl.t_ms)
        counts[primary_stem] += 1

        if (
            max_chord >= 2
            and end_ms == sl.t_ms
            and sl.sub_idx in (0, 2)
            and len(picks) >= 2
            and picks[1][1] >= min_thr * 1.12
            and (sl.is_downbeat or e_ratio >= 1.12)
        ):
            opp_pref = [2, 3] if col < 2 else [0, 1]
            col2 = _choose_lane(opp_pref, sl.t_ms, prev_t, prev_col, 0 if col < 2 else 1, lane_last_end, col_counts, min_jack_ms, exclude={col})
            if col2 >= 0:
                notes.append((sl.t_ms, col2, sl.t_ms, picks[1][2]))
                lane_last_end[col2] = sl.t_ms
                col_counts[col2] += 1
                recent_t.append(sl.t_ms)
                counts[picks[1][0]] += 1

        prev_t, prev_col, last_hand = sl.t_ms, col, (0 if col < 2 else 1)

    out: list[tuple[int, int, int, int]] = []
    for i, (t, col, end_ms, hs) in enumerate(notes):
        if end_ms > t:
            for nt, ncol, _, _ in notes[i + 1 :]:
                if ncol == col:
                    if nt - end_ms < 150:
                        end_ms = max(t, nt - 150)
                    break
            if end_ms - t < 240:
                end_ms = t
        out.append((t, col, end_ms, hs))
    return out, counts


def build_fluid_4k_osu(
    title: str,
    artist: str,
    timing: TimingAnalysis,
    stems: dict[str, np.ndarray],
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
) -> tuple[str, dict[str, int]]:
    """Generate the complete beat-locked, fluid 4-stem Signature 4K .osu text."""
    slots = build_beat_grid(timing)
    sample_stems_on_grid(slots, stems)
    notes, counts = allocate_fluid_4k_notes(slots, subtitles=subtitles, crescendos=crescendos)
    lines = osu_header(
        3, title, artist, "Signature 4K", timing.preview_time_ms,
        timing.bpm, timing.offset_ms, hp=4.5, cs=4.0, od=6.5, ar=5.0,
    )
    lines.extend(
        f"{COL_X[col]},192,{t},128,{hs},{end_ms}:0:0:0:0:" if end_ms > t else f"{COL_X[col]},192,{t},1,{hs},0:0:0:0:"
        for t, col, end_ms, hs in notes
    )
    return "\n".join(lines) + "\n", counts
