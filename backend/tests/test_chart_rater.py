"""Unit tests for Keyfall anti-cheese chart rater and custom chart endpoints."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend import app as backend_app
from backend import config
from backend.chart_rater import rate_osu_chart
from backend.library import save_song_meta


def _wrap_osu(objects: list[str], version: str = "Test") -> str:
    header = [
        "osu file format v14",
        "",
        "[General]",
        "AudioFilename: audio.ogg",
        "Mode: 3",
        "",
        "[Metadata]",
        "Title:Test",
        "Artist:QA",
        f"Version:{version}",
        "",
        "[Difficulty]",
        "HPDrainRate:6",
        "CircleSize:4",
        "OverallDifficulty:7",
        "ApproachRate:5",
        "",
        "[TimingPoints]",
        "0,468.75,4,2,0,80,1,0",
        "",
        "[HitObjects]",
    ]
    return "\n".join(header + objects) + "\n"


def test_anti_cheese_crushes_exploit_charts():
    cols = [64, 192, 320, 448]

    # Exploit 1: Rapid sub-90ms jack spam wall on 1 lane.
    spam_jacks = _wrap_osu([f"{cols[0]},192,{1000 + i * 70},1,0,0:0:0:0:" for i in range(180)])
    r_jacks = rate_osu_chart(spam_jacks, duration_ms=90_000)

    # Exploit 2: 3-second quad wall burst.
    short_burst = _wrap_osu([f"{c},192,{1000 + i * 120},1,0,0:0:0:0:" for i in range(25) for c in cols])
    r_short = rate_osu_chart(short_burst, duration_ms=90_000)

    # Exploit 3: Empty middle (notes only at start and end).
    empty_mid = _wrap_osu(
        [f"{cols[i % 4]},192,{1000 + i * 250},1,0,0:0:0:0:" for i in range(12)]
        + [f"{cols[i % 4]},192,{82000 + i * 250},1,0,0:0:0:0:" for i in range(12)]
    )
    r_empty = rate_osu_chart(empty_mid, duration_ms=90_000)

    # Honest 2-star-ish balanced chart spanning 85s with varied intervals & lanes.
    honest_objs: list[str] = []
    t = 1000
    step = 0
    while t < 86_000:
        lane = [0, 2, 1, 3, 2, 0, 3, 1][step % 8]
        honest_objs.append(f"{cols[lane]},192,{t},1,0,0:0:0:0:")
        if step % 9 == 0:
            honest_objs.append(f"{cols[(lane + 2) % 4]},192,{t},1,0,0:0:0:0:")
        t += [469, 469, 234, 235, 703, 469, 352][step % 7]
        step += 1
    r_honest = rate_osu_chart(_wrap_osu(honest_objs), duration_ms=90_000)

    for exploit in (r_jacks, r_short, r_empty):
        assert exploit.integrityScore < 0.35
        assert exploit.baseYieldPerMin < r_honest.baseYieldPerMin
        assert len(exploit.flags) >= 1

    assert r_honest.integrityScore >= 0.65
    assert r_honest.baseYieldPerMin > r_jacks.baseYieldPerMin * 2.0


def test_chart_rate_and_save_endpoints(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "lib")
    config.ensure_dirs()
    song_dir = tmp_path / "lib" / "demo-track"
    song_dir.mkdir(parents=True)
    (song_dir / "audio.ogg").write_bytes(b"OggS")
    save_song_meta(
        song_dir,
        {
            "id": "demo-track",
            "title": "Demo Track",
            "artist": "QA",
            "bpm": 128.0,
            "durationMs": 60_000,
            "difficulties": [],
        },
    )

    client = TestClient(backend_app.app)
    cols = [64, 192, 320, 448]
    osu = _wrap_osu([f"{cols[i % 4]},192,{1000 + i * 350},1,0,0:0:0:0:" for i in range(60)])

    r_rate = client.post("/api/charts/rate", json={"osuText": osu, "durationMs": 60_000})
    assert r_rate.status_code == 200
    assert r_rate.json()["valid"] is True
    assert r_rate.json()["baseYieldPerMin"] > 0

    r_save = client.post(
        "/api/charts/save-custom",
        json={"songId": "demo-track", "version": "QA Custom", "osuText": osu},
    )
    assert r_save.status_code == 200
    body = r_save.json()
    assert body["difficulty"]["custom"] is True
    assert body["difficulty"]["verified"] is False
    assert (song_dir / body["difficulty"]["file"]).exists()
