"""Upgrade an existing local library song in-place to a Signature 4-Stem 4K chart."""

from __future__ import annotations

import asyncio
import logging

from .audio_ingest import safe_song_dir
from .jobs import get_job, gpu_semaphore
from .library import load_song_meta
from .map_qa import validate_and_repair
from .map_visuals import enrich_song_meta
from .mapper_signature import generate_signature_4k_chart
from .timing_analyzer import analyze_chapter_timings, analyze_timing

logger = logging.getLogger(__name__)


async def run_upgrade_neural_job(job_id: str, song_id: str) -> None:
    """Re-map an existing library track to its single Signature 4K stem-mapped chart."""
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
        job.push(
            "Analyzing timing",
            0.12,
            f"Preparing {title} for 4-Stem HDemucs mapping...",
            status="running",
            song_id=song_id,
        )
        chapters = meta.get("chapters") or []
        timing = await asyncio.to_thread(
            analyze_chapter_timings, audio, chapters, True, True
        ) if len(chapters) > 1 else await asyncio.to_thread(analyze_timing, audio, True)
        beat_ms = [b * 1000.0 for b in timing.beat_times]

        async with gpu_semaphore:
            job.push(
                "Mapping Signature 4K",
                0.42,
                f"Mapping Signature 4K for {title} with Mapperatorinator v32...",
                song_id=song_id,
            )
            res = await asyncio.to_thread(
                generate_signature_4k_chart,
                audio,
                title,
                artist,
                timing,
                chapters or None,
                meta.get("subtitles"),
                meta.get("crescendos"),
                True,
            )
            qa = validate_and_repair(
                res.osu_text,
                auto_repair=True,
                beat_times_ms=(None if res.neural else beat_ms),
                enforce_gates=True,
                strict_gates=True,
                onset_peaks_ms=(None if res.neural else res.onset_peaks_ms),
            )
            if not qa.valid or qa.object_count == 0:
                raise RuntimeError(f"QA failed for Signature 4K: {', '.join(qa.issues)}")
            fname = "signature-4k.osu"
            (song_dir / fname).write_text(qa.osu_text, encoding="utf-8")
            entry = {
                "id": "signature-4k",
                "name": "4K",
                "mode": "mania",
                "stars": qa.stars,
                "objectCount": qa.object_count,
                "lnCount": qa.ln_count,
                "file": fname,
                "engine": res.engine,
                "stemMapped": True,
            }
            if qa.quality:
                entry["syncQuality"] = qa.quality.to_dict()

        meta["bpm"] = timing.bpm
        meta["offsetMs"] = timing.offset_ms
        meta["difficulties"] = [entry]
        meta["engine"] = res.engine
        meta["ergonomicV1"] = True
        meta["stemMapped"] = True
        job.push("Styling visuals", 0.92, "Crafting per-song visuals & custom skin...", song_id=song_id)
        await asyncio.to_thread(enrich_song_meta, song_dir, meta)
        job.push(
            "Complete",
            1.0,
            f"Upgraded {title} to {res.engine} (Signature 4K).",
            status="done",
            song_id=song_id,
            engine=res.engine,
        )
    except Exception as exc:
        logger.exception("Stem upgrade job %s failed for %s", job_id, song_id)
        job.push("Failed", 1.0, str(exc), status="error", error=str(exc))
