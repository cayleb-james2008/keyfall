"""Automatic per-song cover-reactive visuals and unique v2 Diamond/Orb map skins."""

from __future__ import annotations

import hashlib
from pathlib import Path

from .audio_ingest import slugify
from .library import save_song_meta
from .skin_forge import ensure_min_lightness, extract_palette, oklch_to_rgb, rgb_to_hex, rgb_to_oklch

VISUAL_THEMES = ("cover-halo", "cover-mirror", "cover-pulse")
DIAMOND_STYLES = ("faceted-gem", "chevron-kite", "hollow-prism")
ORB_STYLES = ("glass-orb", "vinyl-disc", "neon-ring")
LAYOUT_STYLES = ("monolith-center", "arcade-cab", "minimal-glass", "split-deck", "cinema-widescreen")
LN_STYLES = ("beam", "rail", "braid")
COLOR_PATTERNS = ("symmetric", "split", "mirror-accent", "alternating")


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


def _digest_ints(seed: str, count: int = 8) -> list[int]:
    raw = hashlib.blake2b(seed.encode("utf-8"), digest_size=max(8, count * 2)).digest()
    return [int.from_bytes(raw[i * 2 : i * 2 + 2], "big") for i in range(count)]


def _pick_theme(chroma: float, energy_var: float, bpm: float, song_id: str) -> str:
    if chroma < 0.065:
        return "cover-mirror"
    if bpm >= 142 or energy_var >= 0.032:
        return "cover-pulse"
    if bpm <= 116:
        return "cover-halo"
    return VISUAL_THEMES[_digest_ints(song_id, 1)[0] % len(VISUAL_THEMES)]


def build_song_visuals(
    cover_path: Path | None,
    bpm: float,
    energy_curve: list[float] | None,
    song_id: str,
) -> dict:
    """Derive a per-song cover-centered visualizer spec from album art and dynamics."""
    palette = {
        "laneOuter": "#38BDF8",
        "laneInner": "#F4F2ED",
        "accent": "#FF3D2E",
        "bgTint": "#050507",
    }
    if cover_path is not None and cover_path.exists():
        try:
            palette.update(extract_palette([cover_path.read_bytes()], k=5))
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


def _tier_profile(diff_name: str, stars: float) -> tuple[str, str, float, float]:
    low = diff_name.lower()
    if "signature" in low or low.strip() == "4k":
        if stars >= 3.2:
            return "Apex", "crisp-click", 0.78, 14.0
        if stars >= 2.2:
            return "Groove", "mech-switch", 0.66, 7.0
        return "Signature", "soft-thock", 0.58, 0.0
    if "expert" in low or stars >= 3.6:
        return "Expert", "crisp-click", 0.80, 18.0
    if "hard" in low or stars >= 2.4:
        return "Hard", "mech-switch", 0.68, 9.0
    return "Normal", "soft-thock", 0.58, 0.0


def _build_lane_colors(
    pattern: str,
    outer: str,
    inner: str,
    acc_outer: str,
    acc_inner: str,
) -> list[str]:
    if pattern == "split":
        return [outer, inner, acc_inner, acc_outer]
    if pattern == "mirror-accent":
        return [acc_outer, inner, inner, acc_outer]
    if pattern == "alternating":
        return [outer, acc_inner, inner, acc_outer]
    return [outer, inner, inner, outer]


def build_difficulty_skin(
    title: str,
    diff_name: str,
    mode: str,
    stars: float,
    bpm: float,
    visuals: dict,
    song_id: str | None = None,
    used_combos: set[tuple[str, str]] | None = None,
) -> dict:
    """Create a unique v3 Diamond/Orb skin locked to OKLCH contrast floors."""
    tier_label, hitsound, glow, hue_shift = _tier_profile(diff_name, stars)
    seed_key = f"{song_id or slugify(title)}:{diff_name}:{mode}"
    d = _digest_ints(seed_key, 8)

    shape = "orb" if mode == "standard" else ("diamond" if d[0] % 2 == 0 else "orb")
    styles = DIAMOND_STYLES if shape == "diamond" else ORB_STYLES
    style_idx = d[1] % len(styles)
    layout_idx = d[2] % len(LAYOUT_STYLES)
    key_style = styles[style_idx]
    layout_style = LAYOUT_STYLES[layout_idx]
    if used_combos is not None and (key_style, layout_style) in used_combos:
        for step in range(1, len(styles) * len(LAYOUT_STYLES)):
            cand_s = styles[(style_idx + step // len(LAYOUT_STYLES)) % len(styles)]
            cand_l = LAYOUT_STYLES[(layout_idx + step) % len(LAYOUT_STYLES)]
            if (cand_s, cand_l) not in used_combos:
                key_style, layout_style = cand_s, cand_l
                break
    if used_combos is not None:
        used_combos.add((key_style, layout_style))
    ln_style = LN_STYLES[d[3] % len(LN_STYLES)]
    color_pattern = COLOR_PATTERNS[d[4] % len(COLOR_PATTERNS)]
    lane_width_px = 102 + (d[5] % 13)  # 102..114 inclusive
    receptor_y_ratio = round(0.75 + (d[6] % 6) * 0.01, 2)  # 0.75..0.80
    stage_alpha = round(0.76 + (d[7] % 17) * 0.01, 2)  # 0.76..0.92

    primary = visuals.get("primary", "#38BDF8")
    secondary = visuals.get("secondary", "#F4F2ED")
    accent = visuals.get("accent", "#FF3D2E")
    bg_hex = visuals.get("bgTint", "#050507")

    outer = _hue_shift_hex(primary, hue_shift, min_L=0.76, chroma_scale=1.08 if tier_label == "Expert" else 0.96)
    inner = _hue_shift_hex(secondary, -hue_shift * 0.4, min_L=0.86, chroma_scale=0.55)
    acc = _hue_shift_hex(accent, hue_shift * 1.35, min_L=0.76, chroma_scale=1.12)
    acc_inner = _hue_shift_hex(accent, hue_shift * 0.6, min_L=0.86, chroma_scale=0.72)

    lanes = _build_lane_colors(color_pattern, outer, inner, acc, acc_inner)
    lane_accents = [_hue_shift_hex(c, 0, min_L=0.52 if i in (0, 3) else 0.66, chroma_scale=0.78) for i, c in enumerate(lanes)]
    border = _hue_shift_hex(outer, 0, min_L=0.28, chroma_scale=0.45)
    rim = _hue_shift_hex(outer, 0, min_L=0.62, chroma_scale=0.4)
    active = _hue_shift_hex(outer, 0, min_L=0.90, chroma_scale=0.65)
    track = _hue_shift_hex(bg_hex, 0, min_L=0.18, chroma_scale=0.45)

    short_title = (title.split(" - ", 1)[0].strip() or title)[:16]
    skin_name = f"{short_title} {tier_label}"
    skin_id = slugify(f"map-{title}-{diff_name}", fallback="map-skin")

    return {
        "version": 3,
        "id": skin_id,
        "name": skin_name,
        "shape": shape,
        "keyStyle": key_style,
        "layoutStyle": layout_style,
        "lnStyle": ln_style,
        "colorPattern": color_pattern,
        "laneWidthPx": lane_width_px,
        "receptorYRatio": receptor_y_ratio,
        "stageAlpha": stage_alpha,
        "hitsoundPack": hitsound,
        "glowIntensity": round(min(0.92, glow + (0.06 if bpm >= 150 else 0.0)), 2),
        "colors": {
            "lanes": lanes,
            "laneAccents": lane_accents,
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
    """Attach v2 cover-reactive visuals, unique mapSkins, and videoUrl if present."""
    cover_path = song_dir / "cover.jpg"
    bpm = float(meta.get("bpm") or 120.0)
    energy = meta.get("energyCurve") if isinstance(meta.get("energyCurve"), list) else None
    song_id = str(meta.get("id") or song_dir.name)
    title = str(meta.get("title") or song_id)

    visuals = build_song_visuals(cover_path, bpm, energy, song_id)
    meta["visuals"] = visuals
    if (song_dir / "video.mp4").exists():
        meta["videoUrl"] = f"/api/library/{song_id}/video"

    used_combos: set[tuple[str, str]] = set()
    updated_diffs: list[dict] = []
    for d in meta.get("difficulties") or []:
        entry = dict(d)
        entry["mapSkin"] = build_difficulty_skin(
            title=title,
            diff_name=str(entry.get("name") or entry.get("id") or "Normal"),
            mode=str(entry.get("mode") or "mania"),
            stars=float(entry.get("stars") or 2.0),
            bpm=bpm,
            visuals=visuals,
            song_id=song_id,
            used_combos=used_combos,
        )
        updated_diffs.append(entry)
    meta["difficulties"] = updated_diffs
    save_song_meta(song_dir, meta)
    return meta
