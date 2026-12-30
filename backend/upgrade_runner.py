"""Upgrade an existing local library song in-place with Mapperatorinator AI."""

from __future__ import annotations

import asyncio
import logging

from .audio_ingest import safe_song_dir
from .chart_ergonomics import polish_mania_chart
from .jobs import get_job, gpu_semaphore
from .library import load_song_meta, sort_and_relabel_difficulties
from .map_qa import validate_and_repair
from .map_visuals import enrich_song_meta
from .mapper_neural import generate_with_mapperatorinator
from .timing_analyzer import analyze_timing

logger = logging.getLogger(__name__)

UPGRADE_PLAN = [
    ("mania", "Normal", "4K Normal", "mania-normal", 1.8, 0.14),
    ("mania", "Hard", "4K Hard", "mania-hard", 2.8, 0.18),
    ("mania", "Expert", "4K Expert", "mania-expert", 3.9, 0.24),
    ("standard", "Normal", "Std Normal", "standard-normal", 2.4, None),
    ("standard", "Hard", "Std Hard", "standard-hard", 3.8, None),
]


async def run_upgrade_neural_job(job_id: str, song_id: str) -> None:
    """Re-map an existing library track using Mapperatorinator under the ROCm lock."""
    job = get_job(job_id)
    if job is None:
        return
    try:
        song_dir = safe_song_dir(song_id)
        audio = song_dir / "audio.ogg"
        meta = load_song_meta(song_dir)
        if not audio.exists() or not meta:
            raise FileNotFoundError(f"Library song not found: {song_id}")

        title = str(meta.get("title") or song_id)
        artist = str(meta.get("artist") or "Unknown Artist")
        job.push("Analyzing timing", 0.08, f"Preparing {title} for Mapperatorinator AI...", status="running", song_id=song_id)
        timing = await asyncio.to_thread(analyze_timing, audio, False)

        new_diffs: list[dict] = []
        used_engine = "Mapperatorinator-v32-mini"
        total = len(UPGRADE_PLAN)

        async with gpu_semaphore:
            for idx, (mode, _label, version, diff_id, star, ln_ratio) in enumerate(UPGRADE_PLAN):
                pct = 0.14 + 0.80 * (idx / total)
                job.push(f"Upgrading {version}", pct, f"Running Mapperatorinator on {version}...", song_id=song_id)
                res = await asyncio.to_thread(
                    generate_with_mapperatorinator,
                    audio,
                    mode,
                    star,
                    title,
                    artist,
                    version,
                    timing,
                    ln_ratio,
                )
                raw_osu = polish_mania_chart(res.osu_text, _label) if mode == "mania" else res.osu_text
                qa = validate_and_repair(raw_osu, auto_repair=True)
                if not qa.valid or qa.object_count == 0:
                    raise RuntimeError(f"QA failed for {version}: {', '.join(qa.issues)}")
                fname = f"{diff_id}.osu"
                (song_dir / fname).write_text(qa.osu_text, encoding="utf-8")
                new_diffs.append({
                    "id": diff_id,
                    "name": version,
                    "mode": mode,
                    "stars": qa.stars,
                    "objectCount": qa.object_count,
                    "lnCount": qa.ln_count,
                    "file": fname,
                    "engine": res.engine,
                })
                used_engine = res.engine

        ordered = sort_and_relabel_difficulties(song_dir, new_diffs)
        meta["difficulties"] = ordered
        meta["engine"] = used_engine
        meta["ergonomicV1"] = True
        job.push("Styling visuals", 0.95, "Crafting per-song visuals & custom skins...", song_id=song_id)
        meta = await asyncio.to_thread(enrich_song_meta, song_dir, meta)
        job.push(
            "Complete",
            1.0,
            f"Upgraded {title} to {used_engine} ({len(ordered)} charts).",
            status="done",
            song_id=song_id,
            engine=used_engine,
        )
    except Exception as exc:
        logger.exception("Neural upgrade job %s failed for %s", job_id, song_id)
        job.push("Failed", 1.0, str(exc), status="error", error=str(exc))
