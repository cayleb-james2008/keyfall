"""Save player-authored custom 4K charts onto existing local library songs."""

from __future__ import annotations

import time
from pathlib import Path

from . import config
from .audio_ingest import IngestError, safe_song_dir, slugify
from .chart_rater import rate_osu_chart
from .library import load_song_meta, save_song_meta
from .map_qa import validate_and_repair


def save_custom_chart(
    song_id: str,
    version: str,
    osu_text: str,
    base_dir: Path | None = None,
) -> dict:
    """Validate, anti-cheese rate, and persist a custom .osu diff on a library song."""
    root = (base_dir or config.DATA_DIR).resolve()
    song_dir = safe_song_dir(song_id, root)
    meta = load_song_meta(song_dir)
    if not meta or not (song_dir / "audio.ogg").exists():
        raise FileNotFoundError(f"Library song not found: {song_id}")

    duration_ms = int(meta.get("durationMs") or 0) or None
    clean_version = (version or "Custom 4K").strip()[:48] or "Custom 4K"

    qa = validate_and_repair(osu_text, auto_repair=True, enforce_gates=True, strict_gates=False)
    if not qa.valid or qa.object_count < 4:
        raise IngestError("Custom chart must contain at least 4 valid notes.")

    rating = rate_osu_chart(qa.osu_text, duration_ms=duration_ms)
    diff_id = slugify(f"custom-{clean_version}-{int(time.time()) % 100000}", fallback="custom-4k")
    fname = f"{diff_id}.osu"

    # Stamp clean Version header so difficulty selector displays the author's name.
    lines = [
        f"Version:{clean_version}" if l.startswith("Version:") else l
        for l in qa.osu_text.splitlines()
    ]
    stamped_osu = "\n".join(lines) + "\n"
    (song_dir / fname).write_text(stamped_osu, encoding="utf-8")

    entry = {
        "id": diff_id,
        "name": clean_version,
        "mode": qa.mode,
        "stars": qa.stars,
        "effectiveStars": rating.effectiveStars,
        "integrityScore": rating.integrityScore,
        "objectCount": qa.object_count,
        "lnCount": qa.ln_count,
        "file": fname,
        "engine": "Custom Builder",
        "custom": True,
        "verified": False,
    }
    if qa.quality:
        entry["syncQuality"] = qa.quality.to_dict()
    diffs = [d for d in meta.get("difficulties", []) if d.get("id") != diff_id]
    diffs.append(entry)
    meta["difficulties"] = diffs
    save_song_meta(song_dir, meta)

    return {
        "songId": song_id,
        "diffId": diff_id,
        "difficulty": entry,
        "rating": rating.to_dict(),
        "meta": meta,
    }
