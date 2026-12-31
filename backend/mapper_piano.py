"""CQT pitch-contour and motif-aware piano 4K Mania pattern generator."""

from __future__ import annotations

import librosa
import numpy as np

from .mapper_onsets import OnsetEvent

SR = 22050
HOP = 128
FPS = SR / float(HOP)


def _in_window(t_ms: int, windows: list[dict] | None, key: str | None = None, val: str | None = None) -> bool:
    for w in windows or []:
        if key and str(w.get(key, "")).lower() != str(val).lower():
            continue
        if int(w.get("startMs", 0)) <= t_ms <= int(w.get("endMs", 0)):
            return True
    return False


def extract_melody_pitch_and_chroma(
    mel: np.ndarray,
    sr: int = SR,
    hop: int = HOP,
) -> tuple[np.ndarray, np.ndarray]:
    """Return (dominant_pitch_bin [T], chroma_12 [12, T]) using a 4-octave CQT."""
    if mel.size < 1024 or float(np.max(np.abs(mel))) < 1e-4:
        return np.full(1, -1.0, dtype=np.float32), np.zeros((12, 1), dtype=np.float32)
    try:
        cqt = np.abs(
            librosa.cqt(
                y=mel.astype(np.float32),
                sr=sr,
                hop_length=hop,
                fmin=librosa.note_to_hz("C2"),
                n_bins=48,
                bins_per_octave=12,
            )
        ).astype(np.float32)
    except Exception:
        return np.full(1, -1.0, dtype=np.float32), np.zeros((12, 1), dtype=np.float32)

    n_frames = cqt.shape[1]
    peaks = np.argmax(cqt, axis=0).astype(np.float32)
    peak_vals = np.max(cqt, axis=0)
    nz = peak_vals[peak_vals > 1e-5]
    floor = float(np.percentile(nz, 18)) * 0.65 if nz.size else 1e-4
    pitch_track = np.where(peak_vals >= floor, peaks, -1.0).astype(np.float32)

    chroma = cqt.reshape(4, 12, n_frames).sum(axis=0)
    norms = np.linalg.norm(chroma, axis=0, keepdims=True)
    chroma = (chroma / np.maximum(norms, 1e-6)).astype(np.float32)
    return pitch_track, chroma


def _choose_piano_lane(
    preferred: list[int],
    t_ms: int,
    prev_t: int,
    prev_col: int,
    last_hand: int,
    lane_last_end: list[int],
    col_counts: list[int],
    allow_repeat: bool,
    repeat_streak: int,
    exclude: set[int] | None = None,
) -> int:
    excl = exclude or set()
    valid = [c for c in range(4) if c not in excl and (t_ms - lane_last_end[c]) >= 145]
    if not valid:
        return -1
    mean_cnt = sum(col_counts) / 4.0
    fast_run = (t_ms - prev_t) < 165

    def score(col: int) -> float:
        hand = 0 if col < 2 else 1
        s = 0.0
        if col in preferred:
            s -= 2.2 - preferred.index(col) * 0.42
        if col == prev_col:
            if allow_repeat and repeat_streak < 2 and (t_ms - prev_t) >= 165:
                s -= 0.35
            else:
                s += 3.8 if fast_run else 1.25
        if fast_run and last_hand >= 0:
            s += -0.65 if hand != last_hand else 0.95
        s += (col_counts[col] - mean_cnt) * 0.28
        s -= min(0.55, (t_ms - lane_last_end[col]) / 900.0)
        return s

    return min(valid, key=score)


def _match_motif_lane(
    bar_idx: int,
    sub_idx: int,
    cur_chroma: np.ndarray,
    motif_bank: list[tuple[np.ndarray, dict[int, int]]],
) -> int | None:
    if sub_idx < 0 or not motif_bank or float(np.linalg.norm(cur_chroma)) < 1e-4:
        return None
    best_sim, best_col = 0.88, None
    for ref_chroma, ref_map in motif_bank[-12:]:
        if sub_idx not in ref_map:
            continue
        sim = float(np.dot(cur_chroma, ref_chroma))
        if sim >= best_sim:
            best_sim = sim
            best_col = ref_map[sub_idx]
    return best_col


def allocate_piano_4k_notes(
    events: list[OnsetEvent],
    pitch_track: np.ndarray,
    chroma: np.ndarray,
    fps: float = FPS,
    subtitles: list[dict] | None = None,
    crescendos: list[dict] | None = None,
) -> tuple[list[tuple[int, int, int, int]], dict[str, int]]:
    """Convert stem onsets + CQT pitch contour into musical, piano-like 4K Mania notes."""
    counts = {"kick": 0, "snare": 0, "melody": 0, "hihat": 0, "bass": 0}
    if not events:
        return [], counts

    nz = [ev.energy for ev in events if ev.energy > 0.03]
    med_e = float(np.median(nz)) if nz else 0.5
    lane_last_end = [-2000, -2000, -2000, -2000]
    col_counts = [0, 0, 0, 0]
    recent_t: list[int] = []
    notes: list[tuple[int, int, int, int]] = []

    prev_t, prev_col, last_hand = -2000, 1, -1
    prev_pitch = -1.0
    repeat_streak = 0
    chord_rows = 0
    total_rows = 0

    cur_bar = -1
    bar_chroma_sum = np.zeros(12, dtype=np.float32)
    bar_chroma_n = 0
    bar_motif: dict[int, int] = {}
    motif_bank: list[tuple[np.ndarray, dict[int, int]]] = []

    for ev in events:
        recent_t = [rt for rt in recent_t if ev.t_ms - rt <= 1000]
        e_ratio = ev.energy / max(0.05, med_e)
        is_whisper = _in_window(ev.t_ms, subtitles, "intensity", "whisper")
        is_cresc = _in_window(ev.t_ms, crescendos)

        if is_cresc or e_ratio >= 1.28:
            cap_nps, max_chord, max_lns, min_thr = 7.0, 2, 2, 0.28
        elif is_whisper:
            cap_nps, max_chord, max_lns, min_thr = 3.4, 1, 1, 0.36
        else:
            cap_nps, max_chord, max_lns, min_thr = 5.8, 2, 2, 0.31

        bar_idx = ev.beat_idx // 4
        if bar_idx != cur_bar:
            if bar_chroma_n >= 2 and bar_motif:
                vec = bar_chroma_sum / max(1e-6, float(np.linalg.norm(bar_chroma_sum)))
                motif_bank.append((vec, dict(bar_motif)))
            cur_bar = bar_idx
            bar_chroma_sum = np.zeros(12, dtype=np.float32)
            bar_chroma_n = 0
            bar_motif = {}

        fi = max(0, min(chroma.shape[1] - 1, int(round((ev.t_ms / 1000.0) * fps))))
        p_idx = max(0, min(pitch_track.size - 1, int(round((ev.t_ms / 1000.0) * fps))))
        cur_pitch = float(pitch_track[p_idx]) if pitch_track.size else -1.0
        cur_chroma = chroma[:, fi] if chroma.shape[1] else np.zeros(12, dtype=np.float32)
        if float(np.linalg.norm(cur_chroma)) > 1e-4:
            bar_chroma_sum += cur_chroma
            bar_chroma_n += 1

        beat_w = 1.14 if ev.sub_idx == 0 else (1.06 if ev.sub_idx == 2 else 0.96)
        k_sc = ev.kick * 1.20 * beat_w
        s_sc = ev.snare * 1.16 * beat_w
        m_sc = ev.mel * 1.14 * beat_w
        b_sc = ev.bass * 0.92 * (1.1 if ev.sub_idx == 0 else 0.88)
        h_sc = ev.hat * 0.58

        gap_ms = ev.t_ms - prev_t
        eff_thr = min(min_thr, 0.23) if gap_ms >= 1100 else min_thr

        picks: list[tuple[str, float, int]] = []
        if m_sc >= eff_thr:
            picks.append(("melody", m_sc, 0))
        if k_sc >= eff_thr:
            picks.append(("kick", k_sc, 4))
        if s_sc >= eff_thr:
            picks.append(("snare", s_sc, 8))
        if b_sc >= eff_thr * 1.06:
            picks.append(("bass", b_sc, 4))
        if not picks and h_sc >= eff_thr * 1.12 and len(recent_t) < cap_nps - 1.5:
            picks.append(("hihat", h_sc, 2))
        if not picks:
            continue

        picks.sort(key=lambda x: -x[1])
        primary_stem, primary_sc, primary_hs = picks[0]
        if len(recent_t) >= cap_nps and not (primary_sc >= 0.72 and len(recent_t) < cap_nps + 1.0):
            continue

        allow_repeat = False
        if primary_stem == "melody" and cur_pitch >= 0.0 and prev_pitch >= 0.0:
            dp = cur_pitch - prev_pitch
            if dp >= 1.0:
                preferred = [min(3, prev_col + 1), min(3, prev_col + 2), 3, 2]
            elif dp <= -1.0:
                preferred = [max(0, prev_col - 1), max(0, prev_col - 2), 0, 1]
            else:
                allow_repeat = gap_ms >= 165 and repeat_streak < 2
                preferred = [prev_col, prev_col ^ 1, 1 if prev_col >= 2 else 2] if allow_repeat else [prev_col ^ 1, prev_col, 2 if prev_col < 2 else 1]
        elif primary_stem in ("kick", "bass"):
            preferred = [0, 1] if (ev.beat_idx % 4 in (0, 2)) else [0, 3]
        elif primary_stem == "snare":
            preferred = [2, 3] if (ev.beat_idx % 2 == 0) else [3, 2]
        else:
            nxt = (prev_col + 1) % 4
            preferred = [nxt, (prev_col - 1) % 4, (nxt + 1) % 4]

        motif_col = _match_motif_lane(bar_idx, ev.sub_idx, cur_chroma, motif_bank)
        if motif_col is not None and primary_stem == "melody" and gap_ms >= 160:
            preferred = [motif_col] + [c for c in preferred if c != motif_col]

        col = _choose_piano_lane(
            preferred, ev.t_ms, prev_t, prev_col, last_hand,
            lane_last_end, col_counts, allow_repeat, repeat_streak,
        )
        if col < 0:
            continue

        repeat_streak = repeat_streak + 1 if col == prev_col else 0
        if cur_pitch >= 0.0 and primary_stem == "melody":
            prev_pitch = cur_pitch
        if ev.sub_idx >= 0:
            bar_motif[ev.sub_idx] = col

        active_lns = sum(1 for le in lane_last_end if le > ev.t_ms)
        end_ms = ev.t_ms
        want_ln = (
            active_lns < max_lns
            and len(recent_t) < cap_nps * 0.72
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
        total_rows += 1

        chord_cap_ok = total_rows < 6 or (chord_rows / float(max(1, total_rows))) < 0.25
        if (
            max_chord >= 2
            and chord_cap_ok
            and end_ms == ev.t_ms
            and len(picks) >= 2
            and picks[1][1] >= max(0.44, min_thr * 1.35)
            and (ev.is_downbeat or ev.sub_idx == 0 or (is_cresc and ev.sub_idx == 2))
        ):
            opp = [2, 3] if col < 2 else [0, 1]
            col2 = _choose_piano_lane(opp, ev.t_ms, prev_t, prev_col, 0 if col < 2 else 1, lane_last_end, col_counts, False, 0, exclude={col})
            if col2 >= 0:
                notes.append((ev.t_ms, col2, ev.t_ms, picks[1][2]))
                lane_last_end[col2] = ev.t_ms
                col_counts[col2] += 1
                recent_t.append(ev.t_ms)
                counts[picks[1][0]] += 1
                chord_rows += 1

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
