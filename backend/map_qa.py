"""Exact Star Rating (rosu-pp-py) and strict playability validator/auto-repair."""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import rosu_pp_py as rosu

from .chart_gates import ChartQualityMetrics, audit_mania_quality, enforce_mania_gates

MANIA_COL_X = (64, 192, 320, 448)
STD_MIN_X, STD_MAX_X, STD_MIN_Y, STD_MAX_Y = 0, 512, 0, 384


@dataclass
class QAReport:
    valid: bool
    repaired: bool
    mode: str
    stars: float
    object_count: int
    ln_count: int
    issues: list[str] = field(default_factory=list)
    repairs: list[str] = field(default_factory=list)
    osu_text: str = ""
    quality: ChartQualityMetrics | None = None


def _parse_sections(osu_text: str) -> tuple[list[tuple[str, list[str]]], int, int]:
    sections: list[tuple[str, list[str]]] = []
    cur_name = "__header__"
    cur_lines: list[str] = []
    mode_int = 0
    key_count = 4

    for raw in osu_text.splitlines():
        s = raw.strip()
        if s.startswith("[") and s.endswith("]"):
            sections.append((cur_name, cur_lines))
            cur_name = s
            cur_lines = []
            continue
        if cur_name == "[General]" and s.startswith("Mode:"):
            try:
                mode_int = int(s.split(":", 1)[1].strip())
            except ValueError:
                pass
        if cur_name == "[Difficulty]" and s.startswith("CircleSize:"):
            try:
                key_count = int(round(float(s.split(":", 1)[1].strip())))
            except ValueError:
                pass
        cur_lines.append(raw)
    sections.append((cur_name, cur_lines))
    return sections, mode_int, max(1, key_count)


def _repair_timing_points(lines: list[str], repairs: list[str]) -> list[str]:
    valid: list[tuple[float, str]] = []
    has_uninherited = False
    for line in lines:
        s = line.strip()
        if not s:
            continue
        parts = s.split(",")
        if len(parts) < 2:
            repairs.append(f"Removed malformed timing point: {s[:40]}")
            continue
        try:
            t_ms, beat_len = float(parts[0]), float(parts[1])
        except ValueError:
            repairs.append(f"Removed non-numeric timing point: {s[:40]}")
            continue
        if not (math.isfinite(t_ms) and math.isfinite(beat_len)):
            repairs.append("Removed NaN/Inf timing point")
            continue
        if t_ms < 0:
            t_ms, parts[0] = 0.0, "0"
            repairs.append("Clamped negative timing point time to 0ms")
        uninherited = parts[6].strip() == "1" if len(parts) >= 7 else True
        if uninherited:
            if beat_len <= 0:
                beat_len, parts[1] = 500.0, "500"
                repairs.append("Replaced non-positive BPM beat length with 500ms (120 BPM)")
            has_uninherited = True
        elif beat_len == 0:
            parts[1] = "-100"
            repairs.append("Replaced zero inherited SV with -100 (1.0x)")
        valid.append((t_ms, ",".join(parts)))
    if not has_uninherited:
        valid.insert(0, (0.0, "0,500,4,2,0,80,1,0"))
        repairs.append("Inserted default 120 BPM uninherited timing point")
    valid.sort(key=lambda item: item[0])
    return [item[1] for item in valid] + [""]


def _mania_col_index(x: float, key_count: int) -> int:
    col = int(math.floor(x * key_count / 512.0))
    return max(0, min(key_count - 1, col))


def _mania_col_center(col: int, key_count: int) -> int:
    return int(round((col + 0.5) * 512.0 / key_count))


def _repair_mania_objects(lines: list[str], key_count: int, repairs: list[str]) -> tuple[list[str], int]:
    parsed: list[tuple[int, int, int, int, str]] = []
    # (time_ms, col, end_ms_or_0, type_flags, raw_rest)
    for line in lines:
        s = line.strip()
        if not s:
            continue
        parts = s.split(",")
        if len(parts) < 5:
            repairs.append("Removed malformed mania hit object")
            continue
        try:
            x = float(parts[0])
            t_ms = float(parts[2])
            t_flags = int(parts[3])
            hit_sound = parts[4]
        except ValueError:
            repairs.append("Removed non-numeric mania hit object")
            continue
        if not (math.isfinite(x) and math.isfinite(t_ms)):
            repairs.append("Removed NaN/Inf mania hit object")
            continue
        if t_ms < 0:
            t_ms = 0.0
            repairs.append("Clamped negative mania note time to 0ms")
        col = _mania_col_index(x, key_count)
        is_ln = bool(t_flags & 128)
        end_ms = 0
        extras = parts[5] if len(parts) >= 6 else "0:0:0:0:"
        if is_ln:
            end_str = extras.split(":", 1)[0]
            try:
                end_ms = int(round(float(end_str)))
            except ValueError:
                end_ms = int(round(t_ms))
            if end_ms <= int(round(t_ms)):
                is_ln = False
                end_ms = 0
                t_flags = (t_flags & ~128) | 1
                extras = "0:0:0:0:"
                repairs.append("Converted inverted/zero-length LN to tap note")
        parsed.append((int(round(t_ms)), col, end_ms, t_flags, f"{hit_sound}|{extras}"))

    parsed.sort(key=lambda item: (item[0], item[1]))

    last_end = [-10_000] * key_count
    repaired_lines: list[str] = []
    ln_count = 0
    for t_ms, col, end_ms, t_flags, meta in parsed:
        hit_sound, extras = meta.split("|", 1)
        if t_ms <= last_end[col]:
            repairs.append(f"Dropped overlapping mania note in lane {col} at {t_ms}ms")
            continue
        x_clean = _mania_col_center(col, key_count)
        if t_flags & 128 and end_ms > t_ms:
            ln_count += 1
            tail_parts = extras.split(":")
            tail_parts[0] = str(end_ms)
            if len(tail_parts) < 5:
                tail_parts = [str(end_ms), "0", "0", "0", "0", ""]
            extras_clean = ":".join(tail_parts)
            repaired_lines.append(f"{x_clean},192,{t_ms},{t_flags},{hit_sound},{extras_clean}")
            last_end[col] = end_ms + 10
        else:
            repaired_lines.append(f"{x_clean},192,{t_ms},1,{hit_sound},0:0:0:0:")
            last_end[col] = t_ms + 25
    return repaired_lines, ln_count


def _repair_std_objects(lines: list[str], repairs: list[str]) -> list[str]:
    parsed: list[tuple[int, str]] = []
    for line in lines:
        s = line.strip()
        if not s:
            continue
        parts = s.split(",")
        if len(parts) < 5:
            repairs.append("Removed malformed standard hit object")
            continue
        try:
            x = float(parts[0])
            y = float(parts[1])
            t_ms = float(parts[2])
            t_flags = int(parts[3])
        except ValueError:
            repairs.append("Removed non-numeric standard hit object")
            continue
        if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(t_ms)):
            repairs.append("Removed NaN/Inf standard hit object")
            continue
        cx = int(max(STD_MIN_X, min(STD_MAX_X, round(x))))
        cy = int(max(STD_MIN_Y, min(STD_MAX_Y, round(y))))
        if cx != int(round(x)) or cy != int(round(y)):
            repairs.append("Clamped out-of-bounds standard object to [0..512, 0..384]")
        if t_ms < 0:
            t_ms = 0.0
            repairs.append("Clamped negative standard object time to 0ms")
        parts[0] = str(cx)
        parts[1] = str(cy)
        parts[2] = str(int(round(t_ms)))
        if t_flags & 8 and len(parts) >= 6:
            try:
                end_ms = int(round(float(parts[5])))
                if end_ms <= int(round(t_ms)):
                    parts[5] = str(int(round(t_ms)) + 1000)
                    repairs.append("Extended inverted spinner end time")
            except ValueError:
                parts[5] = str(int(round(t_ms)) + 1000)
        parsed.append((int(round(t_ms)), ",".join(parts)))
    parsed.sort(key=lambda item: item[0])
    return [item[1] for item in parsed]


def compute_star_rating(osu_text: str) -> float:
    """Calculate exact star rating using rosu-pp-py."""
    beatmap = rosu.Beatmap(content=osu_text)
    attrs = rosu.Difficulty().calculate(beatmap)
    stars = float(attrs.stars)
    return round(stars, 2) if math.isfinite(stars) else 0.0


def validate_and_repair(
    osu_text: str,
    auto_repair: bool = True,
    beat_times_ms: list[float] | None = None,
    enforce_gates: bool = False,
    strict_gates: bool = False,
    onset_peaks_ms: list[float] | None = None,
) -> QAReport:
    """Validate and optionally repair a .osu chart, returning exact rosu-pp-py stars."""
    sections, mode_int, key_count = _parse_sections(osu_text)
    mode_name = "mania" if mode_int == 3 else "standard"
    issues: list[str] = []
    repairs: list[str] = []
    section_map = {name: lines for name, lines in sections}
    for sec in ("[TimingPoints]", "[HitObjects]"):
        if sec not in section_map:
            issues.append(f"Missing {sec} section")
            if auto_repair:
                sections.append((sec, []))
    out_lines: list[str] = []
    obj_count, ln_count = 0, 0
    for name, lines in sections:
        if name == "__header__":
            out_lines.extend(lines)
            continue
        out_lines.append(name)
        if name == "[TimingPoints]" and auto_repair:
            out_lines.extend(_repair_timing_points(lines, repairs))
        elif name == "[HitObjects]":
            if auto_repair:
                cleaned, ln_count = (_repair_mania_objects(lines, key_count, repairs) if mode_int == 3 else (_repair_std_objects(lines, repairs), 0))
                obj_count = len(cleaned)
                out_lines.extend(cleaned)
            else:
                non_empty = [l for l in lines if l.strip()]
                obj_count = len(non_empty)
                out_lines.extend(non_empty)
        else:
            out_lines.extend(lines)
    repaired_text = "\n".join(out_lines).rstrip() + "\n"
    quality: ChartQualityMetrics | None = None
    if mode_int == 3 and key_count == 4 and obj_count > 0:
        if enforce_gates:
            repaired_text, quality = enforce_mania_gates(
                repaired_text, beat_times_ms=beat_times_ms, auto_repair=auto_repair,
                strict=True, onset_peaks_ms=onset_peaks_ms,
            )
            repairs.extend(quality.repairs)
            s_post, _, _ = _parse_sections(repaired_text)
            ho = next((l for n, l in s_post if n == "[HitObjects]"), [])
            non_empty = [r for r in ho if r.strip()]
            obj_count = len(non_empty)
            ln_count = sum(1 for r in non_empty if (int(r.split(",")[3]) & 128))
        else:
            quality = audit_mania_quality(repaired_text, beat_times_ms=beat_times_ms, strict=False, onset_peaks_ms=onset_peaks_ms)
        if strict_gates and not quality.gates_passed:
            issues.extend(quality.gate_failures)
    if obj_count == 0:
        issues.append("Beatmap has zero hit objects")
    stars = 0.0
    if obj_count > 0:
        try:
            stars = compute_star_rating(repaired_text)
        except Exception as exc:
            issues.append(f"rosu-pp-py calculation failed: {exc}")
    valid = len(issues) == 0 and obj_count > 0 and stars >= 0.0
    return QAReport(valid, len(repairs) > 0, mode_name, stars, obj_count, ln_count, issues, repairs, repaired_text, quality)
