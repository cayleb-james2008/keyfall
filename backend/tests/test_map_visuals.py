"""Tests for v2 cover-reactive visuals and unique Diamond/Orb map skins."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from backend.map_visuals import (
    COLOR_PATTERNS,
    DIAMOND_STYLES,
    LAYOUT_STYLES,
    LN_STYLES,
    ORB_STYLES,
    VISUAL_THEMES,
    build_difficulty_skin,
    build_song_visuals,
    enrich_song_meta,
)
from backend.skin_forge import rgb_to_oklch


def _make_cover(path: Path, color: tuple[int, int, int]) -> Path:
    img = Image.new("RGB", (128, 128), color)
    img.save(path, format="JPEG")
    return path


def _hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def test_build_song_visuals_and_v2_diamond_orb_skins(tmp_path: Path):
    cover = _make_cover(tmp_path / "cover.jpg", (220, 60, 40))
    visuals = build_song_visuals(cover, bpm=154.0, energy_curve=[0.2, 0.9, 0.3, 0.85], song_id="test-track")
    assert visuals["theme"] in VISUAL_THEMES
    assert visuals["primary"].startswith("#")
    assert visuals["bpm"] == 154.0

    normal = build_difficulty_skin("Test Track", "4K Normal", "mania", 1.8, 154.0, visuals, song_id="test-track")
    expert = build_difficulty_skin("Test Track", "4K Expert", "mania", 3.9, 154.0, visuals, song_id="test-track")
    assert normal["id"] != expert["id"]
    assert normal["hitsoundPack"] == "soft-thock"
    assert expert["hitsoundPack"] == "crisp-click"

    for skin in (normal, expert):
        assert skin["version"] == 3
        assert skin["shape"] in {"diamond", "orb"}
        if skin["shape"] == "diamond":
            assert skin["keyStyle"] in DIAMOND_STYLES
        else:
            assert skin["keyStyle"] in ORB_STYLES
        assert skin["layoutStyle"] in LAYOUT_STYLES
        assert skin["lnStyle"] in LN_STYLES
        assert skin["colorPattern"] in COLOR_PATTERNS
        assert 102 <= skin["laneWidthPx"] <= 114
        assert 0.75 <= skin["receptorYRatio"] <= 0.80
        assert 0.76 <= skin["stageAlpha"] <= 0.92

        L_outer_l, _, _ = rgb_to_oklch(_hex_to_rgb(skin["colors"]["lanes"][0]))
        L_outer_r, _, _ = rgb_to_oklch(_hex_to_rgb(skin["colors"]["lanes"][3]))
        L_inner_l, _, _ = rgb_to_oklch(_hex_to_rgb(skin["colors"]["lanes"][1]))
        L_inner_r, _, _ = rgb_to_oklch(_hex_to_rgb(skin["colors"]["lanes"][2]))
        assert L_outer_l >= 0.73 and L_outer_r >= 0.73
        assert L_inner_l >= 0.83 and L_inner_r >= 0.83


def test_different_songs_get_unique_v2_skins(tmp_path: Path):
    cover = _make_cover(tmp_path / "cover.jpg", (40, 180, 220))
    signatures = set()
    for idx in range(20):
        sid = f"song-{idx}"
        vis = build_song_visuals(cover, bpm=120.0 + idx, energy_curve=[0.5], song_id=sid)
        skin = build_difficulty_skin(f"Song {idx}", "4K Hard", "mania", 2.8, 120.0, vis, song_id=sid)
        signatures.add((skin["shape"], skin["keyStyle"], skin["layoutStyle"], skin["lnStyle"], skin["colorPattern"]))
    assert len(signatures) >= 12


def test_enrich_song_meta_persists_v2_and_video_url(tmp_path: Path):
    _make_cover(tmp_path / "cover.jpg", (30, 140, 220))
    (tmp_path / "video.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
    meta = {
        "id": "blue-pulse",
        "title": "Blue Pulse",
        "bpm": 128.0,
        "energyCurve": [0.4, 0.6, 0.5, 0.7],
        "difficulties": [
            {"id": "mania-normal", "name": "4K Normal", "mode": "mania", "stars": 1.8},
            {"id": "mania-hard", "name": "4K Hard", "mode": "mania", "stars": 2.8},
        ],
    }
    enriched = enrich_song_meta(tmp_path, meta)
    assert enriched["visuals"]["theme"] in VISUAL_THEMES
    assert enriched["videoUrl"] == "/api/library/blue-pulse/video"
    disk = json.loads((tmp_path / "meta.json").read_text(encoding="utf-8"))
    assert disk["visuals"]["theme"] == enriched["visuals"]["theme"]
    assert disk["difficulties"][1]["mapSkin"]["version"] == 3
    assert disk["difficulties"][1]["mapSkin"]["hitsoundPack"] == "mech-switch"
    combos = [(d["mapSkin"]["keyStyle"], d["mapSkin"]["layoutStyle"]) for d in disk["difficulties"]]
    assert len(combos) == len(set(combos))


def test_list_library_auto_upgrades_legacy_visuals(tmp_path: Path):
    from backend.library import list_library

    song_dir = tmp_path / "new-sc-track"
    song_dir.mkdir(parents=True)
    (song_dir / "audio.ogg").write_bytes(b"OggS")
    _make_cover(song_dir / "cover.jpg", (180, 90, 210))
    meta = {
        "id": "new-sc-track",
        "title": "New SC Track",
        "bpm": 140.0,
        "visuals": {"theme": "noir-grain"},
        "difficulties": [
            {"id": "mania-normal", "name": "4K Normal", "mode": "mania", "stars": 2.0, "mapSkin": {"shape": "bar"}},
            {"id": "mania-expert", "name": "4K Expert", "mode": "mania", "stars": 3.9},
        ],
    }
    (song_dir / "meta.json").write_text(json.dumps(meta), encoding="utf-8")

    songs = list_library(tmp_path)
    assert len(songs) == 1
    song = songs[0]
    assert song["visuals"]["theme"] in VISUAL_THEMES
    assert all(d["mapSkin"]["version"] == 3 and d["mapSkin"]["shape"] in {"diamond", "orb"} for d in song["difficulties"])
    combos = [(d["mapSkin"]["keyStyle"], d["mapSkin"]["layoutStyle"]) for d in song["difficulties"]]
    assert len(combos) == len(set(combos))
