"""Unit tests for hard beat-sync, zero-flam, lane-balance, and max-LN quality gates."""

from __future__ import annotations

from backend.chart_gates import audit_mania_quality, enforce_mania_gates
from backend.map_qa import validate_and_repair


def _build_osu(hit_lines: list[str], bpm: float = 120.0, offset_ms: float = 0.0) -> str:
    bl = 60000.0 / bpm
    return "\n".join([
        "osu file format v14", "",
        "[General]", "AudioFilename: audio.ogg", "Mode: 3", "",
        "[Metadata]", "Title:Gate Test", "Artist:QA", "Version:Signature 4K", "",
        "[Difficulty]", "HPDrainRate:4.5", "CircleSize:4", "OverallDifficulty:6.5", "ApproachRate:5", "",
        "[TimingPoints]", f"{offset_ms:.3f},{bl:.6f},4,2,0,80,1,0", "",
        "[HitObjects]", *hit_lines, "",
    ])


def test_chart_gates_detect_and_repair_bad_chart() -> None:
    # 120 BPM = 500ms beat, 125ms 1/4-beat grid.
    # Inject: +28ms drift, 35ms micro-flam, 3 concurrent LNs, heavy lane 0 skew.
    xs = (64, 192, 320, 448)
    lines: list[str] = []
    # 3 overlapping LNs at start (slightly off beat by +28ms)
    lines.append(f"{xs[0]},192,528,128,0,2528:0:0:0:0:")
    lines.append(f"{xs[1]},192,528,128,0,2528:0:0:0:0:")
    lines.append(f"{xs[2]},192,528,128,0,2528:0:0:0:0:")
    # 40 skewed notes mostly on lane 0 with +28ms drift and several 35ms micro-flams
    for i in range(40):
        t = 3000 + i * 250 + 28
        col = 0 if i % 5 != 0 else (1 if i % 10 == 0 else 2)
        lines.append(f"{xs[col]},192,{t},1,0,0:0:0:0:")
        if i % 8 == 0:
            lines.append(f"{xs[3]},192,{t + 35},1,0,0:0:0:0:")

    osu = _build_osu(lines, bpm=120.0, offset_ms=0.0)
    pre = audit_mania_quality(osu, strict=True)
    assert not pre.gates_passed
    assert pre.flam_count > 0
    assert pre.beat_err_median_ms > 12.0
    assert pre.max_concurrent_lns == 3
    assert pre.lane_imbalance > 2.2

    repaired, post = enforce_mania_gates(osu, auto_repair=True, strict=True)
    assert post.gates_passed, f"Expected pass after repair, got {post.gate_failures}"
    assert post.flam_count == 0
    assert post.beat_err_median_ms <= 5.0
    assert post.max_concurrent_lns <= 2
    assert post.lane_imbalance <= 2.2

    qa = validate_and_repair(osu, auto_repair=True, enforce_gates=True, strict_gates=True)
    assert qa.valid, f"QA failed: {qa.issues}"
    assert qa.quality is not None and qa.quality.gates_passed
    assert repaired.strip() == qa.osu_text.strip()


def test_strict_gates_block_unrepaired_flam_chart() -> None:
    lines = [
        "64,192,500,1,0,0:0:0:0:",
        "192,192,535,1,0,0:0:0:0:",
        "320,192,1000,1,0,0:0:0:0:",
        "448,192,1500,1,0,0:0:0:0:",
    ]
    osu = _build_osu(lines, bpm=120.0, offset_ms=0.0)
    qa = validate_and_repair(osu, auto_repair=False, enforce_gates=True, strict_gates=True)
    assert not qa.valid
    assert any("flam" in msg.lower() for msg in qa.issues)


def test_onset_truth_gate_blocks_ghosts_and_preserves_real_onsets() -> None:
    # Real swung/rubato notes 40ms off a rigid 120 BPM grid.
    onsets = [540.0, 1040.0, 1540.0, 2040.0]
    lines = [
        "64,192,540,1,0,0:0:0:0:",
        "192,192,1040,1,0,0:0:0:0:",
        "320,192,1540,1,0,0:0:0:0:",
        "448,192,2040,1,0,0:0:0:0:",
    ]
    osu = _build_osu(lines, bpm=120.0, offset_ms=0.0)
    repaired, metrics = enforce_mania_gates(osu, auto_repair=True, strict=True, onset_peaks_ms=onsets)
    assert metrics.gates_passed, f"Expected onset-grounded chart to pass: {metrics.gate_failures}"
    assert metrics.onset_err_median_ms <= 2.0
    assert ",540," in repaired and ",1040," in repaired, "Real swung onset must not be dragged 40ms onto grid"

    ghost_onsets = [250.0, 750.0, 1250.0, 1750.0]
    bad = audit_mania_quality(osu, strict=True, onset_peaks_ms=ghost_onsets)
    assert not bad.gates_passed
    assert bad.ghost_ratio > 0.5
