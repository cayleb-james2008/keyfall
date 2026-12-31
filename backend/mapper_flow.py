"""Onset-truth-first, hand-alternating 4-finger flow allocator for 4-stem 4K Mania charts."""

from __future__ import annotations

import numpy as np

from .mapper_dsp_common import osu_header
from .mapper_onsets import OnsetEvent, detect_stem_onsets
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
    events: list[OnsetEvent],
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
) -> tuple[list[tuple[int, int, int, int]], dict[str, int]]:
    """Convert real SuperFlux stem onsets into ergonomic, hand-alternating 4K Mania notes."""
    counts = {"kick": 0, "snare": 0, "melody": 0, "hihat": 0, "bass": 0}
    if not events:
        return [], counts
    nz = [ev.energy for ev in events if ev.energy > 0.03]
    med_e = float(np.median(nz)) if nz else 0.5
    lane_last_end = [-2000, -2000, -2000, -2000]
    col_counts = [0, 0, 0, 0]
    recent_t: list[int] = []
    notes: list[tuple[int, int, int, int]] = []
    prev_t, prev_col, last_hand, prev_cent, dir_sign = -2000, -1, -1, 0.0, 1

    for ev in events:
        recent_t = [rt for rt in recent_t if ev.t_ms - rt <= 1000]
        e_ratio = ev.energy / max(0.05, med_e)
        is_whisper = _in_window(ev.t_ms, subtitles, "intensity", "whisper")
        is_cresc = _in_window(ev.t_ms, crescendos)

        if is_cresc or e_ratio >= 1.28:
            cap_nps, max_chord, max_lns, min_thr = 9.0, 2, 2, 0.26
        elif is_whisper:
            cap_nps, max_chord, max_lns, min_thr = 4.2, 1, 1, 0.34
        else:
            cap_nps, max_chord, max_lns, min_thr = 6.8, 2, 1, 0.30

        beat_w = 1.12 if ev.sub_idx == 0 else (1.05 if ev.sub_idx == 2 else 1.0)
        k_sc = ev.kick * 1.24 * beat_w
        s_sc = ev.snare * 1.18 * beat_w
        m_sc = ev.mel * 1.08 * beat_w
        b_sc = ev.bass * 0.94 * (1.1 if ev.sub_idx == 0 else 0.9)
        h_sc = ev.hat * 0.70

        active_lns = sum(1 for le in lane_last_end if le > ev.t_ms)
        gap_ms = ev.t_ms - prev_t
        eff_thr = min(min_thr, 0.24) if gap_ms >= 1200 else min_thr

        picks: list[tuple[str, float, int]] = []
        if k_sc >= eff_thr:
            picks.append(("kick", k_sc, 4))
        if s_sc >= eff_thr:
            picks.append(("snare", s_sc, 8))
        if m_sc >= eff_thr:
            picks.append(("melody", m_sc, 0))
        if b_sc >= eff_thr * 1.05:
            picks.append(("bass", b_sc, 4))
        if not picks and h_sc >= eff_thr * 1.08 and len(recent_t) < cap_nps - 1.0:
            picks.append(("hihat", h_sc, 2))
        if not picks:
            continue

        picks.sort(key=lambda x: -x[1])
        primary_stem, primary_sc, primary_hs = picks[0]
        if len(recent_t) >= cap_nps and not (primary_sc >= 0.65 and len(recent_t) < 10):
            continue
        if ev.beat_idx % 8 == 0 and ev.sub_idx == 0:
            dir_sign *= -1

        if primary_stem == "melody" and prev_cent > 0.0 and ev.centroid > 0.0:
            if ev.centroid > prev_cent * 1.06:
                preferred = [min(3, max(0, prev_col + 1)), 3, 2]
            elif ev.centroid < prev_cent * 0.94:
                preferred = [max(0, min(3, prev_col - 1)), 0, 1]
            else:
                preferred = [1, 2, 0, 3]
        elif primary_stem in ("kick", "bass"):
            preferred = [0, 3] if (ev.beat_idx % 2 == 0) else [3, 0]
        elif primary_stem == "snare":
            preferred = [2, 1] if last_hand == 0 else [1, 2]
        else:
            nxt = (prev_col + dir_sign) % 4 if prev_col >= 0 else 0
            preferred = [nxt, (nxt + 2) % 4, (nxt + 1) % 4]

        if ev.centroid > 0.0:
            prev_cent = ev.centroid
        min_jack_ms = max(185, int(round(ev.beat_ms * 0.44)))
        col = _choose_lane(preferred, ev.t_ms, prev_t, prev_col, last_hand, lane_last_end, col_counts, min_jack_ms)
        if col < 0:
            continue

        end_ms = ev.t_ms
        want_ln = (
            active_lns < max_lns
            and len(recent_t) < cap_nps * 0.78
            and ((primary_stem == "melody" and ev.mel_sustain_beats >= 1.15) or (primary_stem == "bass" and ev.bass_sustain_beats >= 1.35))
        )
        if want_ln:
            raw_beats = ev.mel_sustain_beats if primary_stem == "melody" else ev.bass_sustain_beats
            snap_beats = 2.0 if raw_beats >= 1.85 else (1.5 if raw_beats >= 1.4 else 1.0)
            end_ms = ev.t_ms + int(round(snap_beats * ev.beat_ms))

        notes.append((ev.t_ms, col, end_ms, primary_hs))
        lane_last_end[col] = end_ms
        col_counts[col] += 1
        recent_t.append(ev.t_ms)
        counts[primary_stem] += 1

        if (
            max_chord >= 2
            and end_ms == ev.t_ms
            and len(picks) >= 2
            and picks[1][1] >= max(0.40, min_thr * 1.25)
            and (ev.is_downbeat or ev.sub_idx in (0, 2) or is_cresc)
        ):
            opp_pref = [2, 3] if col < 2 else [0, 1]
            col2 = _choose_lane(opp_pref, ev.t_ms, prev_t, prev_col, 0 if col < 2 else 1, lane_last_end, col_counts, min_jack_ms, exclude={col})
            if col2 >= 0:
                notes.append((ev.t_ms, col2, ev.t_ms, picks[1][2]))
                lane_last_end[col2] = ev.t_ms
                col_counts[col2] += 1
                recent_t.append(ev.t_ms)
                counts[picks[1][0]] += 1

        prev_t, prev_col, last_hand = ev.t_ms, col, (0 if col < 2 else 1)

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
) -> tuple[str, dict[str, int], list[float]]:
    """Generate the complete pitch-contour piano Signature 4K .osu text."""
    from .mapper_piano import allocate_piano_4k_notes, extract_melody_pitch_and_chroma

    events, onset_peaks_ms = detect_stem_onsets(stems, timing)
    mel = stems["vocals"] + stems["other"]
    pitch_track, chroma = extract_melody_pitch_and_chroma(mel)
    notes, counts = allocate_piano_4k_notes(
        events, pitch_track, chroma, subtitles=subtitles, crescendos=crescendos,
    )
    lines = osu_header(
        3, title, artist, "Signature 4K", timing.preview_time_ms,
        timing.bpm, timing.offset_ms, hp=4.5, cs=4.0, od=6.5, ar=5.0,
        section_timings=timing.section_timings or None,
    )
    lines.extend(
        f"{COL_X[col]},192,{t},128,{hs},{end_ms}:0:0:0:0:" if end_ms > t else f"{COL_X[col]},192,{t},1,{hs},0:0:0:0:"
        for t, col, end_ms, hs in notes
    )
    return "\n".join(lines) + "\n", counts, onset_peaks_ms
