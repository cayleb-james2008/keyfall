"""Beat-sync, zero-flam, anti-jack, lane-balance, and max-LN quality gate auditing."""

from __future__ import annotations

import bisect
import math
from dataclasses import asdict, dataclass, field

MIN_FLAM_GAP_MS = 75
MIN_LANE_GAP_MS = 140
MIN_LN_MS = 220
MAX_BEAT_ERR_MS = 12.0
MAX_LANE_IMBALANCE = 2.2
MAX_CONCURRENT_LNS = 2
MAX_CHORD_SIZE = 3
MAX_TIGHT_JACK_RATIO = 0.04
MANIA_COL_X = (64, 192, 320, 448)


@dataclass
class ChartQualityMetrics:
    flam_count: int = 0
    beat_err_median_ms: float = 0.0
    beat_err_p90_ms: float = 0.0
    lane_imbalance: float = 1.0
    tight_jack_count: int = 0
    tight_jack_ratio: float = 0.0
    max_chord: int = 0
    max_concurrent_lns: int = 0
    gates_passed: bool = True
    gate_failures: list[str] = field(default_factory=list)
    repairs: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def split_osu(osu_text: str) -> tuple[list[tuple[str, list[str]]], int, int]:
    sections: list[tuple[str, list[str]]] = []
    cur_name, cur_lines, mode_int, key_count = "__header__", [], 0, 4
    for raw in osu_text.splitlines():
        s = raw.strip()
        if s.startswith("[") and s.endswith("]"):
            sections.append((cur_name, cur_lines))
            cur_name, cur_lines = s, []
            continue
        if cur_name == "[General]" and s.startswith("Mode:"):
            try:
                mode_int = int(s.split(":", 1)[1].strip())
            except ValueError:
                pass
        elif cur_name == "[Difficulty]" and s.startswith("CircleSize:"):
            try:
                key_count = int(round(float(s.split(":", 1)[1].strip())))
            except ValueError:
                pass
        cur_lines.append(raw)
    sections.append((cur_name, cur_lines))
    return sections, mode_int, max(1, key_count)


def first_uninherited_timing(tp_lines: list[str]) -> tuple[float, float]:
    for raw in tp_lines:
        parts = raw.strip().split(",")
        if len(parts) < 2:
            continue
        try:
            t0, bl = float(parts[0]), float(parts[1])
            uninh = parts[6].strip() == "1" if len(parts) >= 7 else True
        except ValueError:
            continue
        if uninh and math.isfinite(t0) and math.isfinite(bl) and bl > 0:
            return t0, bl
    return 0.0, 500.0


def parse_mania(lines: list[str]) -> list[tuple[int, int, int, int]]:
    objs: list[tuple[int, int, int, int]] = []
    for raw in lines:
        parts = raw.strip().split(",")
        if len(parts) < 5:
            continue
        try:
            x, t_ms, flags, hs = float(parts[0]), int(round(float(parts[2]))), int(parts[3]), int(parts[4])
        except ValueError:
            continue
        col = max(0, min(3, int(math.floor(x * 4.0 / 512.0))))
        end_ms = t_ms
        if (flags & 128) and len(parts) >= 6:
            try:
                end_ms = max(t_ms, int(round(float(parts[5].split(":", 1)[0]))))
            except ValueError:
                end_ms = t_ms
        objs.append((t_ms, col, end_ms, hs))
    objs.sort(key=lambda o: (o[0], o[1]))
    return objs


def build_quarter_grid(
    objs: list[tuple[int, int, int, int]],
    offset_ms: float,
    beat_len_ms: float,
    beat_times_ms: list[float] | None,
) -> list[float]:
    if not objs:
        return []
    max_t = max(o[2] for o in objs) + beat_len_ms * 2.0
    if beat_times_ms and len(beat_times_ms) >= 4:
        beats = sorted(float(b) for b in beat_times_ms if math.isfinite(b))
        nom = beat_len_ms if 180.0 <= beat_len_ms <= 2000.0 else 500.0
        while beats[0] - nom >= 0.0:
            beats.insert(0, beats[0] - nom)
        while beats[-1] < max_t:
            beats.append(beats[-1] + nom)
        grid: list[float] = []
        for i in range(len(beats)):
            b0 = beats[i]
            span = (beats[i + 1] - b0) if (i + 1 < len(beats)) else nom
            b_len = span if 0.55 * nom <= span <= 1.7 * nom else nom
            for s in range(4):
                grid.append(b0 + b_len * (s / 4.0))
        return grid
    step = beat_len_ms / 4.0
    k0 = math.floor((0.0 - offset_ms) / step) - 1
    k1 = math.ceil((max_t - offset_ms) / step) + 2
    return [offset_ms + k * step for k in range(k0, k1)]


def nearest_grid(t: float, grid: list[float]) -> float:
    idx = bisect.bisect_left(grid, t)
    if idx <= 0:
        return grid[0]
    if idx >= len(grid):
        return grid[-1]
    return grid[idx - 1] if (t - grid[idx - 1]) <= (grid[idx] - t) else grid[idx]


def percentile(vals: list[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    pos = max(0.0, min(1.0, p)) * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = min(len(s) - 1, lo + 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def audit_mania_quality(
    osu_text: str,
    beat_times_ms: list[float] | None = None,
    strict: bool = True,
) -> ChartQualityMetrics:
    sections, mode_int, key_count = split_osu(osu_text)
    if mode_int != 3 or key_count != 4:
        return ChartQualityMetrics()
    sec_map = {name: lines for name, lines in sections}
    offset_ms, beat_len_ms = first_uninherited_timing(sec_map.get("[TimingPoints]", []))
    objs = parse_mania(sec_map.get("[HitObjects]", []))
    if not objs:
        return ChartQualityMetrics(gates_passed=False, gate_failures=["No hit objects found"])

    grid = build_quarter_grid(objs, offset_ms, beat_len_ms, beat_times_ms)
    errs = [abs(t - nearest_grid(t, grid)) for t, _, _, _ in objs] if grid else [0.0]
    med_err = round(percentile(errs, 0.5), 2)
    p90_err = round(percentile(errs, 0.9), 2)

    uniq_ts = sorted({t for t, _, _, _ in objs})
    flam_count = sum(1 for i in range(1, len(uniq_ts)) if 0 < (uniq_ts[i] - uniq_ts[i - 1]) < MIN_FLAM_GAP_MS)

    col_counts = [0, 0, 0, 0]
    by_time: dict[int, int] = {}
    last_end = [-10_000] * 4
    tight_jacks = 0
    ln_spans: list[tuple[int, int]] = []
    for t, col, end_ms, _ in objs:
        col_counts[col] += 1
        by_time[t] = by_time.get(t, 0) + 1
        if t - last_end[col] < MIN_LANE_GAP_MS:
            tight_jacks += 1
        last_end[col] = end_ms if end_ms > t else t
        if end_ms > t:
            ln_spans.append((t, end_ms))

    imbal = round(max(col_counts) / max(1, min(col_counts)), 2) if len(objs) >= 32 else 1.0
    max_chord = max(by_time.values()) if by_time else 0
    max_lns = max((sum(1 for s, e in ln_spans if s <= t < e) for t, _ in ln_spans), default=0)
    jack_ratio = round(tight_jacks / max(1, len(objs)), 4)

    failures: list[str] = []
    if flam_count > 0:
        failures.append(f"Micro-flams detected (<75ms): {flam_count}")
    if med_err > MAX_BEAT_ERR_MS:
        failures.append(f"Off-beat grid drift: median {med_err:.1f}ms > {MAX_BEAT_ERR_MS:.0f}ms")
    if len(objs) >= 32 and imbal > MAX_LANE_IMBALANCE:
        failures.append(f"Lane imbalance {imbal:.2f}x > {MAX_LANE_IMBALANCE:.1f}x")
    if max_lns > MAX_CONCURRENT_LNS:
        failures.append(f"Excessive concurrent LNs: {max_lns} > {MAX_CONCURRENT_LNS}")
    if max_chord > MAX_CHORD_SIZE:
        failures.append(f"Quad wall detected: {max_chord}-key chord")
    if strict and len(objs) >= 16 and jack_ratio > MAX_TIGHT_JACK_RATIO:
        failures.append(f"Tight same-lane jack spam: {tight_jacks} ({jack_ratio:.1%})")

    return ChartQualityMetrics(
        flam_count=flam_count, beat_err_median_ms=med_err, beat_err_p90_ms=p90_err,
        lane_imbalance=imbal, tight_jack_count=tight_jacks, tight_jack_ratio=jack_ratio,
        max_chord=max_chord, max_concurrent_lns=max_lns,
        gates_passed=len(failures) == 0, gate_failures=failures,
    )


def enforce_mania_gates(
    osu_text: str,
    beat_times_ms: list[float] | None = None,
    auto_repair: bool = True,
    strict: bool = True,
) -> tuple[str, ChartQualityMetrics]:
    """Audit and optionally auto-repair a 4K Mania .osu chart against all sync/flow gates."""
    from .chart_gate_repair import repair_mania_osu

    if not auto_repair:
        return osu_text, audit_mania_quality(osu_text, beat_times_ms=beat_times_ms, strict=strict)
    return repair_mania_osu(osu_text, beat_times_ms=beat_times_ms, strict=strict)
