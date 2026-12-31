"""Background generation pipeline coordinating ingest, timing, mapping, and QA."""

from __future__ import annotations

import asyncio
import logging

from .audio_ingest import IngestError, ingest_upload, ingest_url, slugify
from .chart_ergonomics import polish_mania_chart
from .jobs import get_job, gpu_semaphore
from .library import sort_and_relabel_difficulties
from .map_qa import validate_and_repair
from .map_visuals import enrich_song_meta
from .mapper_musical import generate_mania_dsp, generate_std_dsp
from .mapper_neural import NeuralMapperError, generate_with_mapperatorinator
from .mapper_signature import generate_signature_4k_chart
from .timing_analyzer import analyze_timing
from .video_visuals import fetch_song_video

logger = logging.getLogger(__name__)

TARGET_STARS = {
    ("mania", "Normal"): 1.8,
    ("mania", "Hard"): 2.8,
    ("mania", "Expert"): 3.9,
    ("standard", "Normal"): 2.4,
    ("standard", "Hard"): 3.8,
    ("standard", "Expert"): 4.9,
}


async def run_generation_job(
    job_id: str,
    url: str | None,
    upload_name: str | None,
    upload_bytes: bytes | None,
    title: str | None,
    artist: str | None,
    modes: list[str],
    difficulties: list[str],
    engine_choice: str,
    style: str,
    video_url: str | None = None,
) -> None:
    """Execute a full beatmap generation job with SSE status updates."""
    job = get_job(job_id)
    if job is None:
        return
    try:
        job.push(
            "Ingesting audio",
            0.08,
            "Fetching and normalizing audio to Ogg Vorbis...",
            status="running",
        )
        if url:
            ingested = await asyncio.to_thread(ingest_url, url)
        elif upload_bytes is not None:
            ingested = await asyncio.to_thread(
                ingest_upload, upload_name or "upload.wav", upload_bytes, title, artist
            )
        else:
            raise IngestError("Provide either a song URL or an uploaded audio file.")

        job.push(
            "Analyzing timing",
            0.22,
            f"Detecting BPM, downbeats, and chorus for {ingested.title}...",
        )
        timing = await asyncio.to_thread(analyze_timing, ingested.audio_path, True)
        beat_ms = [b * 1000.0 for b in timing.beat_times]

        diff_entries: list[dict] = []
        used_engine = engine_choice
        stem_mapped = False
        use_single_signature = engine_choice in {"stems", "neural"} and "standard" not in modes and (
            len(difficulties) == 1 and difficulties[0] == "Signature"
        )

        async with gpu_semaphore:
            if use_single_signature:
                job.push("Mapping Signature 4K", 0.35, "Building musical Signature 4K chart...", song_id=ingested.song_id)
                res = await asyncio.to_thread(
                    generate_signature_4k_chart, ingested.audio_path, ingested.title, ingested.artist, timing
                )
                qa = validate_and_repair(
                    res.osu_text, auto_repair=True,
                    beat_times_ms=(None if res.neural else beat_ms),
                    enforce_gates=True, strict_gates=True,
                    onset_peaks_ms=(None if res.neural else res.onset_peaks_ms),
                )
                if not qa.valid:
                    raise RuntimeError(f"Generated map failed QA for Signature 4K: {', '.join(qa.issues)}")
                (ingested.song_dir / "signature-4k.osu").write_text(qa.osu_text, encoding="utf-8")
                entry = {
                    "id": "signature-4k", "name": "4K", "mode": "mania", "stars": qa.stars,
                    "objectCount": qa.object_count, "lnCount": qa.ln_count,
                    "file": "signature-4k.osu", "engine": res.engine, "stemMapped": True,
                }
                if qa.quality:
                    entry["syncQuality"] = qa.quality.to_dict()
                diff_entries.append(entry)
                used_engine, stem_mapped = res.engine, True
            else:
                total_tasks, done_tasks = max(1, len(modes) * len(difficulties)), 0
                for mode in modes:
                    for diff_name in difficulties:
                        pct = 0.30 + 0.62 * (done_tasks / total_tasks)
                        version = f"{'4K' if mode == 'mania' else 'Std'} {diff_name}"
                        job.push(f"Mapping {version}", pct, f"Generating {version} with {engine_choice}...", song_id=ingested.song_id)
                        osu_raw, actual_engine = "", "musical-dsp"
                        if engine_choice == "neural":
                            star = TARGET_STARS.get((mode, diff_name), 3.8)
                            try:
                                res = await asyncio.to_thread(
                                    generate_with_mapperatorinator, ingested.audio_path, mode, star,
                                    ingested.title, ingested.artist, version, timing,
                                )
                                osu_raw, actual_engine = res.osu_text, res.engine
                            except NeuralMapperError as exc:
                                logger.warning("Neural mapper failed (%s), falling back to DSP", exc)
                                job.push(f"Fallback {version}", pct, "Neural AI unavailable; using Fast Musical DSP fallback.")
                        if not osu_raw:
                            gen = (
                                await asyncio.to_thread(generate_mania_dsp, ingested.audio_path, ingested.title, ingested.artist, diff_name, timing, style)
                                if mode == "mania"
                                else await asyncio.to_thread(generate_std_dsp, ingested.audio_path, ingested.title, ingested.artist, diff_name, timing)
                            )
                            osu_raw, actual_engine = gen.osu_text, gen.engine
                        if mode == "mania":
                            osu_raw = polish_mania_chart(osu_raw, diff_name)
                        qa = validate_and_repair(
                            osu_raw, auto_repair=True, beat_times_ms=beat_ms,
                            enforce_gates=(mode == "mania"), strict_gates=(mode == "mania"),
                        )
                        if not qa.valid:
                            raise RuntimeError(f"Generated map failed QA for {version}: {', '.join(qa.issues)}")
                        diff_id = slugify(f"{mode}-{diff_name}", fallback=f"diff-{done_tasks}")
                        fname = f"{diff_id}.osu"
                        (ingested.song_dir / fname).write_text(qa.osu_text, encoding="utf-8")
                        entry = {
                            "id": diff_id, "name": version, "mode": mode, "stars": qa.stars,
                            "objectCount": qa.object_count, "lnCount": qa.ln_count, "file": fname, "engine": actual_engine,
                        }
                        if qa.quality:
                            entry["syncQuality"] = qa.quality.to_dict()
                        diff_entries.append(entry)
                        used_engine = actual_engine
                        done_tasks += 1

        if not stem_mapped:
            diff_entries = sort_and_relabel_difficulties(ingested.song_dir, diff_entries)
        meta = {
            "id": ingested.song_id,
            "title": ingested.title,
            "artist": ingested.artist,
            "bpm": timing.bpm,
            "offsetMs": timing.offset_ms,
            "durationMs": ingested.duration_ms,
            "previewTimeMs": timing.preview_time_ms,
            "energyCurve": timing.energy_curve,
            "source": ingested.source,
            "sourceUrl": ingested.source_url,
            "engine": used_engine,
            "ergonomicV1": True,
            "stemMapped": stem_mapped,
            "audioUrl": f"/api/library/{ingested.song_id}/audio",
            "coverUrl": f"/api/library/{ingested.song_id}/cover",
            "difficulties": diff_entries,
        }
        job.push(
            "Styling visuals",
            0.94,
            "Crafting per-song visuals & custom skins per difficulty...",
            song_id=ingested.song_id,
        )
        if ingested.video_synced:
            meta.update({
                "videoUrl": f"/api/library/{ingested.song_id}/video",
                "videoTitle": ingested.title,
                "videoSourceUrl": ingested.source_url,
                "videoOffsetMs": 0,
                "videoSynced": True,
            })
        meta = await asyncio.to_thread(enrich_song_meta, ingested.song_dir, meta)
        if not ingested.video_synced:
            try:
                await asyncio.to_thread(
                    fetch_song_video,
                    ingested.song_dir,
                    ingested.title,
                    ingested.artist,
                    ingested.source_url,
                    video_url,
                    600,
                )
            except Exception as exc:
                logger.warning("Non-fatal video fetch failed for %s: %s", ingested.song_id, exc)
        job.push(
            "Complete",
            1.0,
            f"Ready! Generated {len(diff_entries)} verified difficulties.",
            status="done",
            song_id=ingested.song_id,
            engine=used_engine,
        )
    except Exception as exc:
        logger.exception("Generation job %s failed", job_id)
        job.push("Failed", 1.0, str(exc), status="error", error=str(exc))
