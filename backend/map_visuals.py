"""Automatic per-song audio-reactive visuals and per-difficulty contrast-locked custom skins."""

from __future__ import annotations

import hashlib
from pathlib import Path

from .audio_ingest import slugify
from .library import save_song_meta
from .skin_forge import ensure_min_lightness, extract_palette, oklch_to_rgb, rgb_to_hex, rgb_to_oklch

VISUAL_THEMES = ("noir-grain", "horizon-pulse", "prism-shards", "vinyl-orbit")


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    if len(h) != 6:
        return (56, 189, 248)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _hue_shift_hex(hex_color: str, delta_deg: float, min_L: float = 0.74, chroma_scale: float = 1.0) -> str:
    L, C, h = rgb_to_oklch(_hex_to_rgb(hex_color))
    new_c = max(0.05, min(0.24, C * chroma_scale))
    new_l = max(min_L, min(0.95, L))
    return rgb_to_hex(oklch_to_rgb(new_l, new_c, (h + delta_deg) % 360.0))


def _pick_theme(chroma: float, energy_var: float, bpm: float, song_id: str) -> str:
    if chroma < 0.065:
        return "noir-grain"
    if bpm >= 145 or energy_var >= 0.032:
        return "prism-shards"
    if bpm <= 116:
        return "vinyl-orbit"
    digest = int(hashlib.blake2b(song_id.encode("utf-8"), digest_size=2).hexdigest(), 16)
    return "horizon-pulse" if digest % 3 != 0 else VISUAL_THEMES[digest % len(VISUAL_THEMES)]


def build_song_visuals(
    cover_path: Path | None,
    bpm: float,
    energy_curve: list[float] | None,
    song_id: str,
) -> dict:
    """Derive a per-song visualizer spec directly from the real album cover and dynamics."""
    palette = {
        "laneOuter": "#38BDF8",
        "laneInner": "#F4F2ED",
        "accent": "#FF3D2E",
        "bgTint": "#050507",
    }
    if cover_path is not None and cover_path.exists():
        try:
            extracted = extract_palette([cover_path.read_bytes()], k=5)
            palette.update(extracted)
        except Exception:
            pass

    p_rgb = ensure_min_lightness(_hex_to_rgb(palette["laneOuter"]), min_L=0.72)
    s_rgb = ensure_min_lightness(_hex_to_rgb(palette["laneInner"]), min_L=0.84)
    a_rgb = ensure_min_lightness(_hex_to_rgb(palette["accent"]), min_L=0.72)
    _, p_chroma, p_hue = rgb_to_oklch(p_rgb)

    vals = energy_curve or [0.5]
    mean_e = sum(vals) / max(1, len(vals))
    var_e = sum((v - mean_e) ** 2 for v in vals) / max(1, len(vals))
    theme = _pick_theme(p_chroma, var_e, bpm, song_id)

    bg_rgb = oklch_to_rgb(0.11, min(0.032, p_chroma * 0.28), p_hue)
    bloom = round(max(0.28, min(0.76, 0.34 + mean_e * 0.32 + p_chroma * 0.55)), 2)

    return {
        "theme": theme,
        "primary": rgb_to_hex(p_rgb),
        "secondary": rgb_to_hex(s_rgb),
        "accent": rgb_to_hex(a_rgb),
        "bgTint": rgb_to_hex(bg_rgb),
        "bloom": bloom,
        "bpm": round(float(bpm or 120.0), 1),
    }


def _tier_profile(diff_name: str, stars: float) -> tuple[str, str, str, float, float]:
    low = diff_name.lower()
    if "expert" in low or stars >= 4.4:
        return "Expert", "diamond", "crisp-click", 0.80, 18.0
    if "hard" in low or stars >= 3.1:
        return "Hard", "bar", "mech-switch", 0.68, 9.0
    return "Normal", "bar", "soft-thock", 0.56, 0.0


def build_difficulty_skin(
    title: str,
    diff_name: str,
    mode: str,
    stars: float,
    bpm: float,
    visuals: dict,
) -> dict:
    """Create a contrast-locked custom skin unique to this song + difficulty tier."""
    tier_label, shape, hitsound, glow, hue_shift = _tier_profile(diff_name, stars)
    if mode == "standard" and shape == "diamond":
        shape = "orb"

    primary = visuals.get("primary", "#38BDF8")
    secondary = visuals.get("secondary", "#F4F2ED")
    accent = visuals.get("accent", "#FF3D2E")
    bg_hex = visuals.get("bgTint", "#050507")

    outer = _hue_shift_hex(primary, hue_shift, min_L=0.74, chroma_scale=1.08 if tier_label == "Expert" else 0.96)
    inner = _hue_shift_hex(secondary, -hue_shift * 0.4, min_L=0.86, chroma_scale=0.55)
    acc = _hue_shift_hex(accent, hue_shift * 1.35, min_L=0.74, chroma_scale=1.12)

    outer_deep = _hue_shift_hex(outer, 0, min_L=0.52, chroma_scale=0.85)
    inner_deep = _hue_shift_hex(inner, 0, min_L=0.66, chroma_scale=0.6)
    border = _hue_shift_hex(outer, 0, min_L=0.28, chroma_scale=0.45)
    rim = _hue_shift_hex(outer, 0, min_L=0.62, chroma_scale=0.4)
    active = _hue_shift_hex(outer, 0, min_L=0.90, chroma_scale=0.65)
    track = _hue_shift_hex(bg_hex, 0, min_L=0.18, chroma_scale=0.45)

    short_title = (title.split(" - ", 1)[0].strip() or title)[:16]
    skin_name = f"{short_title} {tier_label}"
    skin_id = slugify(f"map-{title}-{diff_name}", fallback="map-skin")

    return {
        "id": skin_id,
        "name": skin_name,
        "shape": shape,
        "hitsoundPack": hitsound,
        "glowIntensity": round(min(0.92, glow + (0.06 if bpm >= 150 else 0.0)), 2),
        "colors": {
            "lanes": [outer, inner, inner, outer],
            "laneAccents": [outer_deep, inner_deep, inner_deep, outer_deep],
            "receptorRim": rim,
            "receptorActive": active,
            "stageBg": bg_hex,
            "stageBorder": border,
            "comboText": "#F4F2ED",
            "accent": acc,
            "cursor": "#F4F2ED",
            "cursorTrail": outer,
            "approachRing": acc,
            "sliderBorder": "#F4F2ED",
            "sliderTrack": track,
            "comboPalette": [outer, acc, inner, _hue_shift_hex(acc, 110.0, min_L=0.76, chroma_scale=0.95)],
        },
    }


def enrich_song_meta(song_dir: Path, meta: dict) -> dict:
    """Attach per-song visuals and per-difficulty mapSkins to meta and persist meta.json."""
    cover_path = song_dir / "cover.jpg"
    bpm = float(meta.get("bpm") or 120.0)
    energy = meta.get("energyCurve") if isinstance(meta.get("energyCurve"), list) else None
    song_id = str(meta.get("id") or song_dir.name)
    title = str(meta.get("title") or song_id)

    visuals = build_song_visuals(cover_path, bpm, energy, song_id)
    meta["visuals"] = visuals

    diffs = meta.get("difficulties") or []
    updated_diffs: list[dict] = []
    for d in diffs:
        entry = dict(d)
        entry["mapSkin"] = build_difficulty_skin(
            title=title,
            diff_name=str(entry.get("name") or entry.get("id") or "Normal"),
            mode=str(entry.get("mode") or "mania"),
            stars=float(entry.get("stars") or 2.0),
            bpm=bpm,
            visuals=visuals,
        )
        updated_diffs.append(entry)
    meta["difficulties"] = updated_diffs
    save_song_meta(song_dir, meta)
    return meta
