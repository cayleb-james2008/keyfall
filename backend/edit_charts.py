"""Speech-breath chart polish for stitched themed edit journeys."""

from __future__ import annotations

from .chart_ergonomics import _format_notes, _parse_mania_notes, polish_mania_chart
from .map_qa import _parse_sections


def _overlaps(start_ms: int, end_ms: int, windows: list[tuple[int, int]]) -> bool:
    return any(start_ms < w_end and end_ms > w_start for w_start, w_end in windows)


def _in_window(t_ms: int, windows: list[tuple[int, int]]) -> bool:
    return any(w_start <= t_ms <= w_end for w_start, w_end in windows)


def _build_whisper_windows(
    subtitles: list[dict], crescendos: list[dict],
) -> list[tuple[int, int]]:
    climax_windows = [
        (int(c["startMs"]), int(c["endMs"]))
        for c in crescendos
        if "startMs" in c and "endMs" in c
    ]
    whisper_windows: list[tuple[int, int]] = []
    for sub in subtitles:
        if str(sub.get("intensity") or "").lower() != "whisper":
            continue
        s_ms = int(sub.get("startMs") or 0)
        e_ms = int(sub.get("endMs") or 0)
        if e_ms <= s_ms:
            continue
        if not _overlaps(s_ms, e_ms, climax_windows):
            whisper_windows.append((s_ms, e_ms))
    return whisper_windows


def polish_edit_chart(
    osu_text: str,
    diff_name: str,
    subtitles: list[dict],
    crescendos: list[dict],
) -> str:
    """Apply ergonomic polish, then thin >4 NPS taps during non-climax whisper windows."""
    polished = polish_mania_chart(osu_text, diff_name)
    whisper_windows = _build_whisper_windows(subtitles, crescendos)
    if not whisper_windows:
        return polished

    climax_windows = [
        (int(c["startMs"]), int(c["endMs"]))
        for c in crescendos
        if "startMs" in c and "endMs" in c
    ]
    sections, mode_int, key_count = _parse_sections(polished)
    if mode_int != 3 or key_count < 2:
        return polished

    out_lines: list[str] = []
    for name, lines in sections:
        if name == "__header__":
            out_lines.extend(lines)
            continue
        out_lines.append(name)
        if name != "[HitObjects]":
            out_lines.extend(lines)
            continue
        notes = _parse_mania_notes(lines, key_count)
        kept = []
        last_kept_ms = -100_000
        for note in notes:
            in_whisper = _in_window(note.t_ms, whisper_windows) and not _in_window(
                note.t_ms, climax_windows
            )
            if in_whisper and not note.is_ln and (note.t_ms - last_kept_ms) < 250:
                continue
            kept.append(note)
            last_kept_ms = max(last_kept_ms, note.t_ms)
        out_lines.extend(_format_notes(kept, key_count))
    return "\n".join(out_lines).rstrip() + "\n"
