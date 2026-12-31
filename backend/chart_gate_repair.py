"""Deterministic auto-repair passes for 4K Mania sync, micro-flam, LN, and balance gates."""

from __future__ import annotations

from .chart_gates import (
    MANIA_COL_X,
    MAX_BEAT_ERR_MS,
    MAX_CHORD_SIZE,
    MAX_CONCURRENT_LNS,
    MIN_FLAM_GAP_MS,
    MIN_LANE_GAP_MS,
    MIN_LN_MS,
    ChartQualityMetrics,
    all_uninherited_timings,
    audit_mania_quality,
    build_quarter_grid,
    nearest_grid,
    parse_mania,
    percentile,
    split_osu,
)


def _snap_objects(
    objs: list[tuple[int, int, int, int]],
    grid: list[float],
    snap_all: bool,
    repairs: list[str],
    max_snap_ms: float = 65.0,
) -> list[tuple[int, int, int, int]]:
    if not grid:
        return objs
    snapped = 0
    out: list[tuple[int, int, int, int]] = []
    for t, col, end_ms, hs in objs:
        nt = nearest_grid(t, grid)
        dist = abs(nt - t)
        do_snap = (dist <= max_snap_ms) if max_snap_ms < 65.0 else (snap_all or (12.0 < dist <= max_snap_ms))
        new_t = int(round(nt)) if do_snap else t
        if new_t != t:
            snapped += 1
        new_end = new_t
        if end_ms > t:
            ne = nearest_grid(end_ms, grid)
            cand_end = int(round(ne)) if (snap_all or abs(ne - end_ms) <= max_snap_ms) else end_ms
            new_end = cand_end if cand_end - new_t >= MIN_LN_MS else new_t
        out.append((max(0, new_t), col, max(new_t, new_end), hs))
    if snapped:
        repairs.append(f"Beat-snapped {snapped} note(s) to 1/4-beat grid")
    out.sort(key=lambda o: (o[0], o[1]))
    return out


def _dedupe_flams(objs: list[tuple[int, int, int, int]], repairs: list[str]) -> list[tuple[int, int, int, int]]:
    groups: list[tuple[int, list[tuple[int, int, int]]]] = []
    merged, dropped = 0, 0
    for t, col, end_ms, hs in objs:
        if groups and t == groups[-1][0]:
            if all(c != col for c, _, _ in groups[-1][1]) and len(groups[-1][1]) < MAX_CHORD_SIZE:
                groups[-1][1].append((col, end_ms, hs))
            continue
        if groups and 0 < (t - groups[-1][0]) < MIN_FLAM_GAP_MS:
            prev_t, prev_items = groups[-1]
            if len(prev_items) < 2 and all(c != col for c, _, _ in prev_items):
                prev_items.append((col, max(prev_t, end_ms) if end_ms > t else prev_t, hs))
                merged += 1
            else:
                dropped += 1
            continue
        groups.append((t, [(col, end_ms, hs)]))
    if merged or dropped:
        repairs.append(f"Resolved micro-flams: merged {merged}, dropped {dropped}")
    return [(t, c, e, hs) for t, items in groups for c, e, hs in sorted(items, key=lambda x: x[0])]


def _fix_lns_and_lanes(objs: list[tuple[int, int, int, int]], repairs: list[str]) -> list[tuple[int, int, int, int]]:
    active_ln_ends: list[int] = []
    lane_last_end = [-10_000] * 4
    col_counts = [0, 0, 0, 0]
    by_time_cols: dict[int, set[int]] = {}
    out: list[tuple[int, int, int, int]] = []
    trimmed_lns, moved, dropped = 0, 0, 0

    for t, col, end_ms, hs in objs:
        active_ln_ends = [e for e in active_ln_ends if e > t]
        used_now = by_time_cols.setdefault(t, set())
        chosen = col
        if col in used_now or (t - lane_last_end[col]) < MIN_LANE_GAP_MS:
            cands = [c for c in range(4) if c not in used_now and (t - lane_last_end[c]) >= MIN_LANE_GAP_MS]
            if not cands:
                dropped += 1
                continue
            chosen = min(cands, key=lambda c: (col_counts[c], lane_last_end[c]))
            moved += 1
        final_end = end_ms
        if final_end > t and len(active_ln_ends) >= MAX_CONCURRENT_LNS:
            final_end = t
            trimmed_lns += 1
        if final_end > t:
            active_ln_ends.append(final_end)
        used_now.add(chosen)
        lane_last_end[chosen] = final_end
        col_counts[chosen] += 1
        out.append((t, chosen, final_end, hs))

    for i, (t, col, end_ms, hs) in enumerate(out):
        if end_ms <= t:
            continue
        for nt, ncol, _, _ in out[i + 1 :]:
            if ncol == col:
                if nt - end_ms < 135:
                    end_ms = max(t, nt - 135)
                    end_ms = end_ms if end_ms - t >= MIN_LN_MS else t
                    out[i] = (t, col, end_ms, hs)
                    trimmed_lns += 1
                break

    if moved or dropped:
        repairs.append(f"Resolved tight jacks/overlaps: relocated {moved}, dropped {dropped}")
    if trimmed_lns:
        repairs.append(f"Trimmed/converted {trimmed_lns} excessive LN(s)")
    return out


def _rebalance_lanes(objs: list[tuple[int, int, int, int]], repairs: list[str]) -> list[tuple[int, int, int, int]]:
    if len(objs) < 32:
        return objs
    counts = [0, 0, 0, 0]
    for _, c, _, _ in objs:
        counts[c] += 1
    if max(counts) / max(1, min(counts)) <= 2.15:
        return objs
    swaps = 0
    arr = list(objs)
    for _ in range(len(arr)):
        hi, lo = max(range(4), key=lambda c: counts[c]), min(range(4), key=lambda c: counts[c])
        if counts[hi] / max(1, counts[lo]) <= 2.05:
            break
        moved = False
        for i, (t, c, e, hs) in enumerate(arr):
            if c != hi or e > t:
                continue
            if any(ot == t and oc == lo for ot, oc, _, _ in arr):
                continue
            ok = all((t - oe >= 150) if ot <= t else (ot - t >= 150) for ot, oc, oe, _ in arr if oc == lo)
            if ok:
                arr[i] = (t, lo, e, hs)
                counts[hi] -= 1
                counts[lo] += 1
                swaps += 1
                moved = True
                break
        if not moved:
            break
    if swaps:
        repairs.append(f"Rebalanced {swaps} note(s) across lanes")
    arr.sort(key=lambda o: (o[0], o[1]))
    return arr


def repair_mania_osu(
    osu_text: str,
    beat_times_ms: list[float] | None = None,
    strict: bool = True,
    onset_peaks_ms: list[float] | None = None,
) -> tuple[str, ChartQualityMetrics]:
    """Run all deterministic repair passes and return repaired .osu + final audit metrics."""
    sections, mode_int, key_count = split_osu(osu_text)
    if mode_int != 3 or key_count != 4:
        return osu_text, ChartQualityMetrics()

    sec_map = {name: lines for name, lines in sections}
    tps = all_uninherited_timings(sec_map.get("[TimingPoints]", []))
    offset_ms, beat_len_ms = tps[0] if tps else (0.0, 500.0)
    objs = parse_mania(sec_map.get("[HitObjects]", []))
    repairs: list[str] = []
    if objs:
        grid = build_quarter_grid(objs, offset_ms, beat_len_ms, beat_times_ms, timing_points=tps)
        if onset_peaks_ms:
            # Onset-truth-first: preserve real swung/rubato transients; only micro-snap <=15ms.
            objs = _snap_objects(objs, grid, snap_all=False, repairs=repairs, max_snap_ms=15.0)
        else:
            pre_errs = [abs(t - nearest_grid(t, grid)) for t, _, _, _ in objs] if grid else [0.0]
            snap_all = percentile(pre_errs, 0.5) > MAX_BEAT_ERR_MS
            if snap_all or beat_times_ms:
                objs = _snap_objects(objs, grid, snap_all=snap_all, repairs=repairs)
        objs = _dedupe_flams(objs, repairs)
        objs = _fix_lns_and_lanes(objs, repairs)
        objs = _rebalance_lanes(objs, repairs)

    out_lines: list[str] = []
    for name, lines in sections:
        if name == "__header__":
            out_lines.extend(lines)
            continue
        out_lines.append(name)
        if name == "[HitObjects]":
            for t, col, end_ms, hs in objs:
                x = MANIA_COL_X[col]
                out_lines.append(f"{x},192,{t},128,{hs},{end_ms}:0:0:0:0:" if end_ms > t else f"{x},192,{t},1,{hs},0:0:0:0:")
        else:
            out_lines.extend(lines)
    repaired_text = "\n".join(out_lines).rstrip() + "\n"
    metrics = audit_mania_quality(repaired_text, beat_times_ms=beat_times_ms, strict=strict, onset_peaks_ms=onset_peaks_ms)
    metrics.repairs = repairs
    return repaired_text, metrics
