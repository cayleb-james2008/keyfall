"""Reference-driven Skin Forge: k-means palette extraction, OKLCH contrast guard, PNG sprites & .osk import."""

from __future__ import annotations

import io
import json
import math
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from . import config
from .audio_ingest import slugify


def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _linear_to_srgb(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * (c ** (1.0 / 2.4)) - 0.055)


def rgb_to_oklch(rgb: tuple[int, int, int]) -> tuple[float, float, float]:
    """Convert 8-bit sRGB to OKLCH (L in 0..1, C >= 0, h in degrees)."""
    r, g, b = _srgb_to_linear(np.asarray(rgb, dtype=np.float64) / 255.0)
    l_ = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m_ = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s_ = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_c, m_c, s_c = np.cbrt(l_), np.cbrt(m_), np.cbrt(s_)
    L = 0.2104542553 * l_c + 0.7936177850 * m_c - 0.0040720468 * s_c
    a = 1.9779984951 * l_c - 2.4285922050 * m_c + 0.4505937099 * s_c
    b_ = 0.0259040371 * l_c + 0.7827717662 * m_c - 0.8086757660 * s_c
    C = math.hypot(a, b_)
    h = math.degrees(math.atan2(b_, a)) % 360.0
    return float(L), float(C), float(h)


def oklch_to_rgb(L: float, C: float, h: float) -> tuple[int, int, int]:
    """Convert OKLCH back to clamped 8-bit sRGB."""
    hr = math.radians(h)
    a = C * math.cos(hr)
    b_ = C * math.sin(hr)
    l_c = L + 0.3963377774 * a + 0.2158037573 * b_
    m_c = L - 0.1055613458 * a - 0.0638541728 * b_
    s_c = L - 0.0894841775 * a - 1.2914855480 * b_
    l_, m_, s_ = l_c ** 3, m_c ** 3, s_c ** 3
    r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_
    g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_
    b = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_
    rgb = _linear_to_srgb(np.asarray([r, g, b], dtype=np.float64)) * 255.0
    return tuple(int(round(v)) for v in np.clip(rgb, 0, 255))


def ensure_min_lightness(rgb: tuple[int, int, int], min_L: float = 0.68) -> tuple[int, int, int]:
    """Boost note color luminance in OKLCH so notes always pop cleanly on dark stages."""
    L, C, h = rgb_to_oklch(rgb)
    if L >= min_L:
        return rgb
    return oklch_to_rgb(min_L, max(0.06, min(0.24, C)), h)


def rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02x}{rgb[1]:02x}{rgb[2]:02x}"


def extract_palette(image_bytes_list: list[bytes], k: int = 5) -> dict[str, str]:
    """Deterministic numpy k-means palette extraction across 1+ reference images."""
    samples: list[np.ndarray] = []
    for raw in image_bytes_list:
        with Image.open(io.BytesIO(raw)) as img:
            small = img.convert("RGB").resize((96, 96), Image.Resampling.BILINEAR)
            arr = np.asarray(small, dtype=np.float32).reshape(-1, 3)
            samples.append(arr)
    if not samples:
        raise ValueError("At least one reference image is required.")
    pixels = np.vstack(samples)
    rng = np.random.default_rng(42)
    if len(pixels) > 4000:
        idx = rng.choice(len(pixels), size=4000, replace=False)
        pixels = pixels[idx]

    centers = pixels[np.linspace(0, len(pixels) - 1, k, dtype=int)].copy()
    for _ in range(10):
        dists = np.linalg.norm(pixels[:, None, :] - centers[None, :, :], axis=2)
        labels = np.argmin(dists, axis=1)
        for i in range(k):
            mask = labels == i
            if np.any(mask):
                centers[i] = pixels[mask].mean(axis=0)

    # Sort by chroma*luminance score so accents pick vibrant colors.
    scored = []
    for c in centers:
        rgb = (int(round(c[0])), int(round(c[1])), int(round(c[2])))
        L, C, h = rgb_to_oklch(rgb)
        scored.append((C * (0.4 + L), L, rgb))
    scored.sort(key=lambda item: item[0], reverse=True)

    outer_rgb = ensure_min_lightness(scored[0][2], min_L=0.72)
    inner_base = scored[1][2] if len(scored) > 1 else (238, 242, 246)
    inner_rgb = ensure_min_lightness(inner_base, min_L=0.84)
    accent_base = scored[2][2] if len(scored) > 2 else outer_rgb
    accent_rgb = ensure_min_lightness(accent_base, min_L=0.72)

    return {
        "laneOuter": rgb_to_hex(outer_rgb),
        "laneInner": rgb_to_hex(inner_rgb),
        "accent": rgb_to_hex(accent_rgb),
        "receptor": "#e5e7eb",
        "cursor": rgb_to_hex(outer_rgb),
        "bgTint": "#0b0d12",
    }


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _render_note_sprite(dst: Path, hex_color: str, shape: str = "bar") -> None:
    size = (128, 128) if shape != "bar" else (128, 48)
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    r, g, b = _hex_to_rgb(hex_color)
    w, h = size
    if shape == "bar":
        draw.rounded_rectangle((4, 4, w - 5, h - 5), radius=10, fill=(r, g, b, 255))
        draw.rounded_rectangle((10, 7, w - 11, h // 2), radius=6, fill=(255, 255, 255, 95))
    elif shape == "orb":
        draw.ellipse((8, 8, w - 9, h - 9), fill=(r, g, b, 255), outline=(255, 255, 255, 220), width=5)
        draw.ellipse((28, 22, w - 42, h - 52), fill=(255, 255, 255, 110))
    elif shape == "diamond":
        pts = [(w // 2, 8), (w - 8, h // 2), (w // 2, h - 8), (8, h // 2)]
        draw.polygon(pts, fill=(r, g, b, 255), outline=(255, 255, 255, 220))
    else:  # arrow
        pts = [(w // 2, 10), (w - 14, h // 2), (w - 40, h // 2), (w - 40, h - 12), (40, h - 12), (40, h // 2), (14, h // 2)]
        draw.polygon(pts, fill=(r, g, b, 255), outline=(255, 255, 255, 220))
    img.save(dst, format="PNG")


def _render_cursor_sprite(dst: Path, hex_color: str) -> None:
    img = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    r, g, b = _hex_to_rgb(hex_color)
    draw.ellipse((14, 14, 82, 82), fill=(r, g, b, 70), outline=(r, g, b, 235), width=6)
    draw.ellipse((34, 34, 62, 62), fill=(255, 255, 255, 255))
    img.save(dst, format="PNG")


def generate_skin_from_references(
    name: str,
    image_bytes_list: list[bytes],
    shape: str = "bar",
    hitsound_pack: str = "soft-thock",
    skins_dir: Path | None = None,
) -> dict:
    """Create a complete high-DPI skin bundle from reference images."""
    root = (skins_dir or config.SKINS_DATA_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)
    skin_id = slugify(name, fallback="custom-skin")
    skin_dir = (root / skin_id).resolve()
    if root != skin_dir.parent:
        raise ValueError("Invalid skin path")
    skin_dir.mkdir(parents=True, exist_ok=True)

    palette = extract_palette(image_bytes_list)
    _render_note_sprite(skin_dir / "note-outer.png", palette["laneOuter"], shape)
    _render_note_sprite(skin_dir / "note-inner.png", palette["laneInner"], shape)
    _render_cursor_sprite(skin_dir / "cursor.png", palette["cursor"])

    meta = {
        "id": skin_id,
        "name": name.strip()[:60] or "Custom Skin",
        "shape": shape if shape in {"bar", "orb", "arrow", "diamond"} else "bar",
        "hitsoundPack": hitsound_pack,
        "colors": palette,
        "source": "reference-forge",
    }
    (skin_dir / "skin.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def import_osk_bundle(payload: bytes, name_hint: str = "Imported Skin", skins_dir: Path | None = None) -> dict:
    """Import an osu! .osk ZIP skin archive safely (PNG sprites + colors)."""
    if not payload or len(payload) > config.MAX_OSK_BYTES:
        raise ValueError("Invalid .osk file size.")
    root = (skins_dir or config.SKINS_DATA_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)
    skin_id = slugify(name_hint, fallback="imported-osk")
    skin_dir = (root / skin_id).resolve()
    skin_dir.mkdir(parents=True, exist_ok=True)

    image_samples: list[bytes] = []
    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        for info in zf.infolist():
            if info.is_dir() or ".." in info.filename or info.filename.startswith("/"):
                continue
            fname = Path(info.filename).name.lower()
            if fname.endswith(".png") and info.file_size <= 5 * 1024 * 1024:
                data = zf.read(info)
                if len(image_samples) < 4 and ("note" in fname or "hitcircle" in fname or "cursor" in fname):
                    image_samples.append(data)
                if fname in {"cursor.png", "hitcircle.png", "hitcircleoverlay.png", "mania-note1.png", "mania-note2.png"}:
                    (skin_dir / fname).write_bytes(data)

    palette = extract_palette(image_samples) if image_samples else {
        "laneOuter": "#38bdf8",
        "laneInner": "#f8fafc",
        "accent": "#f59e0b",
        "receptor": "#e5e7eb",
        "cursor": "#38bdf8",
        "bgTint": "#0b0d12",
    }
    meta = {
        "id": skin_id,
        "name": Path(name_hint).stem[:60] or "Imported Skin",
        "shape": "bar",
        "hitsoundPack": "crisp-click",
        "colors": palette,
        "source": "osk-import",
    }
    (skin_dir / "skin.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def list_skins(skins_dir: Path | None = None) -> list[dict]:
    root = (skins_dir or config.SKINS_DATA_DIR).resolve()
    if not root.exists():
        return []
    out: list[dict] = []
    for p in sorted(root.iterdir()):
        meta_file = p / "skin.json"
        if p.is_dir() and meta_file.exists():
            try:
                out.append(json.loads(meta_file.read_text(encoding="utf-8")))
            except (OSError, json.JSONDecodeError):
                continue
    return out
