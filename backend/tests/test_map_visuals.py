"""Tests for per-song audio-reactive visuals and per-difficulty contrast-locked custom skins."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from backend.map_visuals import build_difficulty_skin, build_song_visuals, enrich_song_meta
from backend.skin_forge import rgb_to_oklch


def _make_cover(path: Path, color: tuple[int, int, int]) -> Path:
    img = Image.new("RGB", (128, 128), color)
    img.save(path, format="JPEG")
    return path


def _hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def test_build_song_visuals_and_contrast_locked_skins(tmp_path: Path):
    cover = _make_cover(tmp_path / "cover.jpg", (220, 60, 40))
    visuals = build_song_visuals(cover, bpm=154.0, energy_curve=[0.2, 0.9, 0.3, 0.85], song_id="test-track")
    assert visuals["theme"] in {"noir-grain", "horizon-pulse", "prism-shards", "vinyl-orbit"}
    assert visuals["primary"].startswith("#")
    assert visuals["bpm"] == 154.0

    normal = build_difficulty_skin("Test Track", "4K Normal", "mania", 2.2, 154.0, visuals)
    expert = build_difficulty_skin("Test Track", "4K Expert", "mania", 5.1, 154.0, visuals)
    assert normal["id"] != expert["id"]
    assert normal["hitsoundPack"] == "soft-thock"
    assert expert["hitsoundPack"] == "crisp-click"

    # Both difficulties enforce dark-stage note readability floors in OKLCH.
    for skin in (normal, expert):
        L_outer, _, _ = rgb_to_oklch(_hex_to_rgb(skin["colors"]["lanes"][0]))
        L_inner, _, _ = rgb_to_oklch(_hex_to_rgb(skin["colors"]["lanes"][1]))
        assert L_outer >= 0.72
        assert L_inner >= 0.84


def test_enrich_song_meta_persists_visuals_and_map_skins(tmp_path: Path):
    cover = _make_cover(tmp_path / "cover.jpg", (30, 140, 220))
    meta = {
        "id": "blue-pulse",
        "title": "Blue Pulse",
        "bpm": 128.0,
        "energyCurve": [0.4, 0.6, 0.5, 0.7],
        "difficulties": [
            {"id": "mania-normal", "name": "4K Normal", "mode": "mania", "stars": 2.4},
            {"id": "mania-hard", "name": "4K Hard", "mode": "mania", "stars": 3.8},
        ],
    }
    enriched = enrich_song_meta(tmp_path, meta)
    assert "visuals" in enriched
    assert all("mapSkin" in d for d in enriched["difficulties"])
    disk = json.loads((tmp_path / "meta.json").read_text(encoding="utf-8"))
    assert disk["visuals"]["theme"] == enriched["visuals"]["theme"]
    assert disk["difficulties"][1]["mapSkin"]["hitsoundPack"] == "mech-switch"


def test_list_library_auto_enriches_new_tracks(tmp_path: Path):
    from backend.library import list_library

    song_dir = tmp_path / "new-sc-track"
    song_dir.mkdir(parents=True)
    (song_dir / "audio.ogg").write_bytes(b"OggS")
    _make_cover(song_dir / "cover.jpg", (180, 90, 210))
    meta = {
        "id": "new-sc-track",
        "title": "New SC Track",
        "bpm": 140.0,
        "difficulties": [
            {"id": "mania-normal", "name": "4K Normal", "mode": "mania", "stars": 2.6},
            {"id": "mania-expert", "name": "4K Expert", "mode": "mania", "stars": 4.9},
        ],
    }
    (song_dir / "meta.json").write_text(json.dumps(meta), encoding="utf-8")

    songs = list_library(tmp_path)
    assert len(songs) == 1
    song = songs[0]
    assert song["visuals"]["theme"] in {"noir-grain", "horizon-pulse", "prism-shards", "vinyl-orbit"}
    assert all(d.get("mapSkin", {}).get("id") for d in song["difficulties"])

    disk = json.loads((song_dir / "meta.json").read_text(encoding="utf-8"))
    assert disk["visuals"]["theme"] == song["visuals"]["theme"]
    assert all(d.get("mapSkin", {}).get("id") for d in disk["difficulties"])
