"""Unit tests for v19 global BPM/phase lock, Pitch-Contour Piano 4K, triplets, and Signature fallback."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from backend.chart_gates import audit_mania_quality
from backend.map_qa import validate_and_repair
from backend.mapper_onsets import OnsetEvent
from backend.mapper_piano import allocate_piano_4k_notes
from backend.mapper_signature import generate_signature_4k_chart
from backend.timing_analyzer import _estimate_bpm_and_offset, analyze_timing


def test_global_bpm_and_circular_phase_lock() -> None:
    rng = np.random.default_rng(7)
    true_bpm = 150.0
    beat_s = 60.0 / true_bpm  # 0.4s
    true_offset_s = 0.12
    beats = [true_offset_s + i * beat_s + float(rng.uniform(-0.018, 0.018)) for i in range(180)]
    # Inject a noisy +35ms outlier on beat 0.
    beats[0] += 0.035

    bpm, offset_ms = _estimate_bpm_and_offset(beats)
    assert abs(bpm - true_bpm) <= 0.1, f"Expected 150.0 BPM, got {bpm}"
    assert abs(offset_ms - (true_offset_s * 1000.0)) <= 8.0, f"Expected ~120ms offset, got {offset_ms}ms"


def test_pitch_contour_piano_ascending_and_descending_stairs() -> None:
    # Build 8 melodic onsets rising C4->D4->E4->F4 then falling E4->D4->C4->B3
    pitches = np.array([24, 26, 28, 29, 28, 26, 24, 23], dtype=np.float32)
    chroma = np.zeros((12, len(pitches)), dtype=np.float32)
    for i, p in enumerate(pitches):
        chroma[int(p) % 12, i] = 1.0

    events = [
        OnsetEvent(
            t_ms=500 + i * 250,
            raw_peak_ms=500 + i * 250,
            beat_idx=i // 2,
            sub_idx=(i % 2) * 2,
            is_downbeat=(i % 4 == 0),
            beat_ms=500.0,
            mel=0.85,
            energy=0.75,
        )
        for i in range(len(pitches))
    ]
    # fps=4.0 aligns event times 500 + i*250 ms with frame index i+2 -> offset track by 2 frames.
    p_pad = np.concatenate([np.full(2, -1.0, dtype=np.float32), pitches])
    c_pad = np.concatenate([np.zeros((12, 2), dtype=np.float32), chroma], axis=1)

    notes, counts = allocate_piano_4k_notes(events, p_pad, c_pad, fps=4.0)
    assert counts["melody"] == len(events)
    cols = [col for _, col, _, _ in notes]
    # Rising segment trends upward; falling segment trends downward.
    assert cols[3] > cols[0], f"Expected rising stair from cols[0] to cols[3], got {cols}"
    assert cols[7] < cols[3], f"Expected falling stair from cols[3] to cols[7], got {cols}"


def test_triplet_grid_passes_strict_gates() -> None:
    # 120 BPM = 500ms beat. Place 1/3-beat triplet rolls against [TimingPoints].
    xs = (64, 192, 320, 448)
    lines: list[str] = []
    for bar in range(4):
        base = 500 + bar * 1000
        for k in range(3):
            t = int(round(base + k * (500.0 / 3.0)))
            col = (bar + k) % 4
            lines.append(f"{xs[col]},192,{t},1,0,0:0:0:0:")
        lines.append(f"{xs[bar % 4]},192,{base + 500},1,0,0:0:0:0:")
    osu = "\n".join([
        "osu file format v14", "",
        "[General]", "AudioFilename: audio.ogg", "Mode: 3", "",
        "[Metadata]", "Title:Triplet Test", "Artist:QA", "Version:Signature 4K", "",
        "[Difficulty]", "HPDrainRate:4.5", "CircleSize:4", "OverallDifficulty:6.5", "ApproachRate:5", "",
        "[TimingPoints]", "0,500.0,4,2,0,80,1,0", "",
        "[HitObjects]", *lines, "",
    ])
    metrics = audit_mania_quality(osu, strict=True)
    assert metrics.beat_err_median_ms <= 2.0, f"Triplet drift too high: {metrics.beat_err_median_ms}ms"
    assert metrics.gates_passed, f"Expected triplet chart to pass gates: {metrics.gate_failures}"


def test_signature_4k_cpu_fallback_valid(tmp_path: Path) -> None:
    sr = 22050
    dur = 8.0
    n = int(sr * dur)
    sig = np.zeros(n, dtype=np.float32)
    for i, t_s in enumerate(np.arange(0.5, dur - 0.3, 0.5)):
        i0 = int(t_s * sr)
        tt = np.arange(min(int(0.18 * sr), n - i0), dtype=np.float32) / sr
        freq = 261.63 * (2 ** ((i % 5) * 2 / 12.0))
        sig[i0 : i0 + tt.size] += 0.65 * np.sin(2 * np.pi * freq * tt) * np.exp(-tt / 0.08)
        if i % 2 == 0:
            sig[i0 : i0 + tt.size] += 0.45 * np.sin(2 * np.pi * 80.0 * tt) * np.exp(-tt / 0.04)
    wav = tmp_path / "sig_fb.wav"
    sf.write(str(wav), sig / max(1.0, float(np.max(np.abs(sig)))) * 0.9, sr, subtype="PCM_16")

    timing = analyze_timing(wav, use_beat_this=False, use_gpu=False)
    res = generate_signature_4k_chart(wav, "Sig Fallback", "QA", timing, use_gpu=False)
    assert not res.neural
    assert "Version:Signature 4K" in res.osu_text
    assert "OverallDifficulty:6.5" in res.osu_text
    assert "HPDrainRate:4.5" in res.osu_text

    qa = validate_and_repair(
        res.osu_text,
        auto_repair=True,
        beat_times_ms=[b * 1000.0 for b in timing.beat_times],
        enforce_gates=True,
        strict_gates=True,
        onset_peaks_ms=res.onset_peaks_ms,
    )
    assert qa.valid, f"QA failed: {qa.issues}"
    assert qa.quality is not None and qa.quality.gates_passed
    assert qa.quality.flam_count == 0
    assert qa.quality.lane_imbalance <= 2.2
