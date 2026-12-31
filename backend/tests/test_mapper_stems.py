"""Unit tests for the 4-stem instrument-locked 4K Mania mapper."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from backend.map_qa import validate_and_repair
from backend.mapper_stems import generate_stem_4k_chart
from backend.timing_analyzer import analyze_chapter_timings, analyze_timing


def _make_four_instrument_wav(path: Path, sr: int = 22050, duration_s: float = 8.0) -> Path:
    rng = np.random.default_rng(42)
    n = int(sr * duration_s)
    sig = np.zeros(n, dtype=np.float32)

    def add_burst(t_s: float, dur_s: float, wave_fn) -> None:
        i0 = int(t_s * sr)
        span = min(int(dur_s * sr), n - i0)
        if span <= 0 or i0 < 0:
            return
        t = np.arange(span, dtype=np.float32) / sr
        sig[i0 : i0 + span] += wave_fn(t, span).astype(np.float32)

    # 80 Hz Kick bursts on beats 0.5, 1.5, 2.5, ...
    for k in np.arange(0.5, duration_s - 0.3, 1.0):
        add_burst(float(k), 0.14, lambda t, _s: 0.9 * np.sin(2 * np.pi * 80 * t) * np.exp(-t / 0.04))

    # 800 Hz Snare noise cracks on offbeats 1.0, 2.0, 3.0, ...
    for s in np.arange(1.0, duration_s - 0.3, 1.0):
        def _snare(t, span):
            noise = rng.standard_normal(span).astype(np.float32) * 0.25
            tone = np.sin(2 * np.pi * 800 * t) * 0.65
            return (tone + noise) * np.exp(-t / 0.03)
        add_burst(float(s), 0.10, _snare)

    # 6500 Hz Hi-Hat ticks at 0.25, 0.75, 1.25, ...
    for h in np.arange(0.25, duration_s - 0.2, 0.5):
        add_burst(float(h), 0.045, lambda t, _s: 0.7 * np.sin(2 * np.pi * 6500 * t) * np.exp(-t / 0.012))

    # Sustained 440 Hz -> 660 Hz Lead melody notes (clear harmonic separation)
    for m_idx, m in enumerate(np.arange(0.75, duration_s - 0.8, 1.5)):
        freq = 440.0 if m_idx % 2 == 0 else 660.0
        def _lead(t, span, f=freq):
            env = np.ones(span, dtype=np.float32)
            atk = max(1, int(0.02 * sr))
            rel = max(1, int(0.05 * sr))
            env[:atk] = np.linspace(0.0, 1.0, atk)
            env[-rel:] = np.linspace(1.0, 0.0, rel)
            return 0.55 * np.sin(2 * np.pi * f * t) * env
        add_burst(float(m), 0.65, _lead)

    peak = float(np.max(np.abs(sig))) or 1.0
    sf.write(str(path), sig / peak * 0.9, sr, subtype="PCM_16")
    return path


def _parse_hit_objects(osu_text: str) -> list[tuple[int, int, int, int]]:
    rows: list[tuple[int, int, int, int]] = []
    in_ho = False
    for line in osu_text.splitlines():
        s = line.strip()
        if s == "[HitObjects]":
            in_ho = True
            continue
        if in_ho and s:
            parts = s.split(",")
            col = int(round(int(parts[0]) * 4 / 512.0 - 0.5))
            t_ms = int(parts[2])
            flags = int(parts[3])
            hs = int(parts[4])
            end_ms = int(parts[5].split(":", 1)[0]) if (flags & 128) else t_ms
            rows.append((t_ms, col, end_ms, hs))
    return rows


def test_generate_stem_4k_chart_dsp_invariants(tmp_path: Path) -> None:
    wav = _make_four_instrument_wav(tmp_path / "four_inst.wav")
    timing = analyze_timing(wav, use_beat_this=False)
    res = generate_stem_4k_chart(wav, "Four Inst", "QA", timing, use_gpu=False)

    assert res.engine == "Keyfall 4-Stem DSP"
    assert "Version:Signature 4K" in res.osu_text
    assert "OverallDifficulty:6.5" in res.osu_text
    assert "HPDrainRate:4.5" in res.osu_text
    assert "CircleSize:4" in res.osu_text
    assert "Mode: 3" in res.osu_text

    qa = validate_and_repair(res.osu_text, auto_repair=True)
    assert qa.valid, f"QA failed: {qa.issues}"
    assert qa.object_count >= 8

    objs = _parse_hit_objects(res.osu_text)
    cols = {c for _, c, _, _ in objs}
    assert len(cols) >= 3, f"Expected balanced multi-lane flow, got {cols}"

    ts = sorted({t for t, _, _, _ in objs})
    assert all(ts[i] - ts[i - 1] >= 75 for i in range(1, len(ts))), "Found accidental <75ms micro-flam"

    col_counts = [sum(1 for _, c, _, _ in objs if c == k) for k in range(4)]
    assert max(col_counts) / max(1, min(col_counts)) <= 2.4, f"Lane imbalance too high: {col_counts}"

    by_time: dict[int, list[int]] = {}
    last_end = [-10_000] * 4
    ln_spans = [(t, e) for t, _, e, _ in objs if e > t]
    for t_ms, col, end_ms, _hs in sorted(objs, key=lambda r: (r[0], r[1])):
        by_time.setdefault(t_ms, []).append(col)
        assert t_ms - last_end[col] >= 145, f"Tight same-lane gap in col {col}: {t_ms - last_end[col]}ms"
        last_end[col] = end_ms if end_ms > t_ms else t_ms
    assert max(len(v) for v in by_time.values()) <= 2
    for t, _ in ln_spans:
        assert sum(1 for s, e in ln_spans if s <= t < e) <= 2


def test_analyze_timing_125_bpm_click_track(tmp_path: Path) -> None:
    sr = 22050
    dur = 16.0
    n = int(sr * dur)
    sig = np.zeros(n, dtype=np.float32)
    step = 60.0 / 125.0  # 0.48s exactly
    t_s = 0.24
    while t_s < dur - 0.1:
        i0 = int(t_s * sr)
        span = min(int(0.08 * sr), n - i0)
        tt = np.arange(span, dtype=np.float32) / sr
        sig[i0 : i0 + span] += 0.9 * np.sin(2 * np.pi * 95 * tt) * np.exp(-tt / 0.025)
        t_s += step
    wav = tmp_path / "click_125.wav"
    sf.write(str(wav), sig, sr, subtype="PCM_16")
    timing = analyze_timing(wav, use_beat_this=False)
    assert abs(timing.bpm - 125.0) <= 0.6, f"Expected ~125.0 BPM, got {timing.bpm}"


def test_onset_truth_alignment_and_local_loudness(tmp_path: Path) -> None:
    sr = 22050
    dur = 16.5
    n = int(sr * dur)
    sig = np.zeros(n, dtype=np.float32)
    true_onsets_ms: list[float] = []

    def add_kick(t_s: float, amp: float) -> None:
        i0 = int(t_s * sr)
        span = min(int(0.09 * sr), n - i0)
        tt = np.arange(span, dtype=np.float32) / sr
        sig[i0 : i0 + span] += amp * np.sin(2 * np.pi * 90 * tt) * np.exp(-tt / 0.025)
        true_onsets_ms.append(t_s * 1000.0)

    # Ch1 (0..6s): quiet 0.25x amplitude at 100 BPM (0.6s)
    for t_s in np.arange(0.6, 5.8, 0.6):
        add_kick(float(t_s), 0.25)
    # 6.0..8.5s: 2.5s complete dead silence
    # Ch2 (8.5..16s): loud 1.0x amplitude at 150 BPM (0.4s) + syncopated hit
    for t_s in np.arange(8.8, 15.8, 0.4):
        add_kick(float(t_s), 1.0)
    add_kick(11.06, 0.95)  # intentionally off-grid syncopation

    wav = tmp_path / "two_chapters.wav"
    sf.write(str(wav), sig / max(1.0, float(np.max(np.abs(sig)))) * 0.9, sr, subtype="PCM_16")
    chapters = [{"startMs": 0, "endMs": 6000}, {"startMs": 8500, "endMs": 16500}]
    timing = analyze_chapter_timings(wav, chapters, use_beat_this=False, use_gpu=False)
    res = generate_stem_4k_chart(wav, "Two Chapters", "QA", timing, use_gpu=False)
    objs = _parse_hit_objects(res.osu_text)
    uniq_t = sorted({t for t, _, _, _ in objs})

    assert any(500 <= t <= 5900 for t in uniq_t), "Quiet Chapter 1 must still receive notes"
    assert not any(6200 <= t <= 8400 for t in uniq_t), "Dead silence gap must have zero notes"
    errs = [min(abs(t - o) for o in true_onsets_ms) for t in uniq_t]
    assert float(np.median(errs)) <= 15.0, f"Expected <=15ms median onset err, got {np.median(errs):.1f}ms"


def test_analyze_chapter_timings_emits_multi_bpm(tmp_path: Path) -> None:
    sr = 22050
    dur = 18.0
    n = int(sr * dur)
    sig = np.zeros(n, dtype=np.float32)
    for t_s in np.arange(0.3, 8.8, 0.6):  # 100 BPM
        i0 = int(t_s * sr)
        tt = np.arange(min(int(0.08 * sr), n - i0), dtype=np.float32) / sr
        sig[i0 : i0 + tt.size] += 0.9 * np.sin(2 * np.pi * 95 * tt) * np.exp(-tt / 0.025)
    for t_s in np.arange(9.2, 17.8, 0.4):  # 150 BPM
        i0 = int(t_s * sr)
        tt = np.arange(min(int(0.08 * sr), n - i0), dtype=np.float32) / sr
        sig[i0 : i0 + tt.size] += 0.9 * np.sin(2 * np.pi * 95 * tt) * np.exp(-tt / 0.025)
    wav = tmp_path / "multi_bpm.wav"
    sf.write(str(wav), sig, sr, subtype="PCM_16")
    chapters = [{"startMs": 0, "endMs": 9000}, {"startMs": 9000, "endMs": 18000}]
    timing = analyze_chapter_timings(wav, chapters, use_beat_this=False, use_gpu=False)
    assert len(timing.section_timings) == 2
    res = generate_stem_4k_chart(wav, "Multi BPM", "QA", timing, use_gpu=False)
    tp_section = res.osu_text.split("[TimingPoints]")[1].split("[HitObjects]")[0]
    tp_lines = [l.strip() for l in tp_section.splitlines() if l.strip()]
    assert len(tp_lines) == 2, f"Expected 2 TimingPoints lines, got {tp_lines}"
