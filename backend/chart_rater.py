"""Anti-cheese beatmap self-rater for Keyfall: Resonance Circuit custom charts."""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import asdict, dataclass

from .chart_gates import audit_mania_quality
from .map_qa import validate_and_repair

MIN_FULL_YIELD_MS = 25_000.0
MIN_JACK_GAP_MS = 110.0


@dataclass
class ChartRatingReport:
    valid: bool
    mode: str
    stars: float
    effectiveStars: float
    objectCount: int
    lnCount: int
    durationMs: int
    laneEntropy: float
    intervalDiversity: float
    chordBalance: float
    coverageRatio: float
    jackSpamRatio: float
    integrityScore: float
    baseYieldPerMin: float
    flags: list[str]
    issues: list[str]
    beatErrMs: float = 0.0
    flamCount: int = 0
    maxConcurrentLns: int = 0
    gatesPassed: bool = True

    def to_dict(self) -> dict:
        return asdict(self)


def _parse_mania_objects(osu_text: str) -> list[tuple[int, int, int]]:
    """Return list of (lane_0_3, time_ms, end_ms) for mania hit objects."""
    objs: list[tuple[int, int, int]] = []
    in_objs = False
    for raw in osu_text.splitlines():
        s = raw.strip()
        if s == "[HitObjects]":
            in_objs = True
            continue
        if in_objs and s.startswith("["):
            break
        if not in_objs or not s:
            continue
        parts = s.split(",")
        if len(parts) < 4:
            continue
        try:
            x = float(parts[0])
            t_ms = int(round(float(parts[2])))
            o_type = int(parts[3])
        except ValueError:
            continue
        lane = max(0, min(3, int(math.floor((x * 4.0) / 512.0))))
        end_ms = t_ms
        if (o_type & 128) and len(parts) >= 6:
            try:
                end_ms = max(t_ms, int(round(float(parts[5].split(":", 1)[0]))))
            except ValueError:
                end_ms = t_ms
        objs.append((lane, t_ms, end_ms))
    objs.sort(key=lambda o: (o[1], o[0]))
    return objs


def _normalized_entropy(counts: dict[int, int] | Counter, max_bins: int) -> float:
    total = sum(counts.values())
    if total <= 0 or max_bins <= 1:
        return 0.0
    ent = 0.0
    for c in counts.values():
        if c > 0:
            p = c / float(total)
            ent -= p * math.log2(p)
    return max(0.0, min(1.0, ent / math.log2(max_bins)))


def rate_osu_chart(osu_text: str, duration_ms: int | None = None) -> ChartRatingReport:
    """Rate an .osu chart with rosu-pp-py stars plus anti-cheese integrity scoring."""
    qa = validate_and_repair(osu_text, auto_repair=True)
    if not qa.valid or qa.object_count < 4:
        return ChartRatingReport(
            valid=False,
            mode=qa.mode,
            stars=0.0,
            effectiveStars=0.0,
            objectCount=qa.object_count,
            lnCount=qa.ln_count,
            durationMs=int(duration_ms or 0),
            laneEntropy=0.0,
            intervalDiversity=0.0,
            chordBalance=0.0,
            coverageRatio=0.0,
            jackSpamRatio=1.0,
            integrityScore=0.05,
            baseYieldPerMin=0.0,
            flags=["Chart needs at least 4 valid notes."],
            issues=list(qa.issues),
        )

    objs = _parse_mania_objects(qa.osu_text)
    if len(objs) < 4:
        # Standard chart fallback — trust rosu-pp-py stars with neutral diversity.
        eff = round(min(qa.stars, 9.5), 2)
        return ChartRatingReport(
            valid=True,
            mode=qa.mode,
            stars=qa.stars,
            effectiveStars=eff,
            objectCount=qa.object_count,
            lnCount=qa.ln_count,
            durationMs=int(duration_ms or 60_000),
            laneEntropy=0.9,
            intervalDiversity=0.85,
            chordBalance=0.9,
            coverageRatio=0.85,
            jackSpamRatio=0.0,
            integrityScore=0.9,
            baseYieldPerMin=round(18.0 * (1.0 + eff ** 1.65) * 0.9, 2),
            flags=[],
            issues=[],
        )

    first_t = objs[0][1]
    last_t = max(o[2] for o in objs)
    active_span_ms = max(1, last_t - first_t)
    total_dur_ms = int(duration_ms if duration_ms and duration_ms > 0 else max(active_span_ms, 10_000))

    # 1. Lane entropy across 4 lanes (1.0 = balanced across DFJK).
    lane_counts = Counter(o[0] for o in objs)
    lane_entropy = _normalized_entropy(lane_counts, 4)

    # 2. Sub-110ms same-lane jack spam ratio.
    last_lane_t: dict[int, int] = {}
    jack_hits = 0
    for lane, t_ms, _ in objs:
        prev = last_lane_t.get(lane)
        if prev is not None and (t_ms - prev) < MIN_JACK_GAP_MS:
            jack_hits += 1
        last_lane_t[lane] = t_ms
    jack_spam_ratio = jack_hits / float(max(1, len(objs) - 1))

    # 3. Chord balance (penalize uniform 4K wall spam or >70% simultaneous hits).
    by_time = Counter(o[1] for o in objs)
    quad_count = sum(1 for c in by_time.values() if c >= 4)
    chord_count = sum(1 for c in by_time.values() if c >= 2)
    n_timestamps = max(1, len(by_time))
    quad_frac = quad_count / float(n_timestamps)
    chord_frac = chord_count / float(n_timestamps)
    chord_balance = 1.0
    if quad_frac > 0.25:
        chord_balance -= min(0.75, (quad_frac - 0.25) * 1.1)
    if chord_frac > 0.65:
        chord_balance -= min(0.55, (chord_frac - 0.65) * 1.4)
    chord_balance = max(0.1, chord_balance)

    # 4. Inter-onset interval diversity (bucketed to 25ms bins).
    times_sorted = sorted(by_time.keys())
    if len(times_sorted) >= 3:
        iois = [max(1, times_sorted[i] - times_sorted[i - 1]) for i in range(1, len(times_sorted))]
        bins = Counter(min(40, int(round(dt / 25.0))) for dt in iois)
        ioi_div = _normalized_entropy(bins, 6)
        # Mild floor for steady musical rhythms (e.g. house/tech-house beatmaps) without jack spam.
        interval_diversity = max(0.0, min(1.0, ioi_div * 1.15))
        max_gap_ms = max(iois)
    else:
        interval_diversity = 0.0
        max_gap_ms = active_span_ms

    # 5. Coverage ratio across song + empty-middle check + duration ramp.
    raw_cov = min(1.0, active_span_ms / float(max(1, total_dur_ms * 0.78)))
    dur_ramp = min(1.0, active_span_ms / MIN_FULL_YIELD_MS)
    gap_penalty = 1.0
    if max_gap_ms > max(12_000.0, total_dur_ms * 0.35):
        gap_penalty = max(0.22, 1.0 - (max_gap_ms / float(max(1, total_dur_ms))))
    coverage_ratio = max(0.0, min(1.0, raw_cov * dur_ramp * gap_penalty))

    flags: list[str] = []
    if lane_entropy < 0.55:
        flags.append("Low lane variety (use all 4 lanes DFJK)")
    if jack_spam_ratio > 0.18:
        flags.append("Uniform jack spam detected (<110ms repeats)")
    if quad_frac > 0.25 or chord_frac > 0.65:
        flags.append("Excessive chord/wall density detected")
    if active_span_ms < MIN_FULL_YIELD_MS:
        flags.append("Chart too short for full yield (<25s)")
    if max_gap_ms > max(12_000.0, total_dur_ms * 0.35):
        flags.append("Large empty gap in chart middle")
    if interval_diversity < 0.25:
        flags.append("Monotonous uniform note spacing")

    gate = audit_mania_quality(qa.osu_text, strict=True)
    if gate.flam_count > 0:
        flags.append(f"Micro-flams detected (<75ms): {gate.flam_count}")
    if gate.beat_err_median_ms > 14.0:
        flags.append(f"Off-beat grid drift: {gate.beat_err_median_ms:.1f}ms median")
    if gate.max_concurrent_lns > 2:
        flags.append(f"Too many concurrent LNs ({gate.max_concurrent_lns} > 2)")

    # Multiplicative anti-cheese integrity gate.
    integrity = (
        (0.22 + 0.78 * lane_entropy)
        * (0.20 + 0.80 * chord_balance)
        * (0.25 + 0.75 * coverage_ratio)
        * (0.35 + 0.65 * interval_diversity)
        * max(0.08, 1.0 - jack_spam_ratio * 1.45)
    )
    if gate.beat_err_median_ms > 14.0:
        integrity *= 0.86
    if gate.flam_count > 0:
        integrity *= 0.88
    # Apply sharp ceiling when severe spam flags fire simultaneously.
    if jack_spam_ratio > 0.30 or (active_span_ms < 10_000 and chord_frac > 0.5):
        integrity = min(integrity, 0.22)
    elif quad_frac > 0.50:
        integrity = min(integrity, 0.24)
    integrity = round(max(0.05, min(1.0, integrity)), 3)

    capped_stars = min(float(qa.stars), 9.5)
    eff_stars = round(capped_stars * integrity, 2)
    yield_per_min = round(18.0 * (1.0 + (eff_stars ** 1.65)) * integrity, 2)

    return ChartRatingReport(
        valid=True,
        mode=qa.mode,
        stars=round(float(qa.stars), 2),
        effectiveStars=eff_stars,
        objectCount=qa.object_count,
        lnCount=qa.ln_count,
        durationMs=total_dur_ms,
        laneEntropy=round(lane_entropy, 3),
        intervalDiversity=round(interval_diversity, 3),
        chordBalance=round(chord_balance, 3),
        coverageRatio=round(coverage_ratio, 3),
        jackSpamRatio=round(jack_spam_ratio, 3),
        integrityScore=integrity,
        baseYieldPerMin=yield_per_min,
        flags=flags,
        issues=list(qa.issues),
        beatErrMs=gate.beat_err_median_ms,
        flamCount=gate.flam_count,
        maxConcurrentLns=gate.max_concurrent_lns,
        gatesPassed=gate.gates_passed,
    )
