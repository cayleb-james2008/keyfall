"""FastAPI routes for stitching themed video edits into playable journeys."""

from __future__ import annotations

import asyncio
import json
import logging
import subprocess
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import config
from .audio_ingest import IngestError, safe_song_dir, slugify, validate_media_url
from .edit_stitcher import CLIPS_DIR, stitch_clips_to_journey, transcribe_clip_whisperx
from .jobs import create_job, get_job, gpu_semaphore
from .map_qa import validate_and_repair
from .map_visuals import enrich_song_meta
from .mapper_signature import generate_signature_4k_chart
from .timing_analyzer import analyze_chapter_timings

logger = logging.getLogger(__name__)
edit_router = APIRouter()
_DL_FMT = "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best"


class StitchEditBody(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    themeTag: str = Field(default="edit-mix", max_length=48)
    urls: list[str]
    engine: str = "stems"


def _download_clip(url: str) -> dict:
    meta_proc = subprocess.run(
        ["yt-dlp", "--no-playlist", "--no-warnings", "--dump-single-json",
         "--skip-download", "--socket-timeout", "20", url],
        capture_output=True, text=True, timeout=config.YTDLP_TIMEOUT_S, check=False,
    )
    if meta_proc.returncode != 0:
        raise IngestError(f"Could not read clip metadata: {meta_proc.stderr.strip()[-200:]}")
    info = json.loads(meta_proc.stdout)
    cid = slugify(f"{info.get('extractor') or 'clip'}-{info.get('id') or info.get('title') or 'item'}")
    CLIPS_DIR.mkdir(parents=True, exist_ok=True)
    clip_path = CLIPS_DIR / f"{cid}.mp4"
    if not (clip_path.exists() and clip_path.stat().st_size > 4096):
        proc = subprocess.run(
            ["yt-dlp", "--no-playlist", "--no-warnings", "-f", _DL_FMT,
             "--merge-output-format", "mp4", "--socket-timeout", "25", "-o", str(clip_path), url],
            capture_output=True, text=True, timeout=config.YTDLP_TIMEOUT_S, check=False,
        )
        if proc.returncode != 0 or not clip_path.exists():
            raise IngestError(f"Clip download failed: {proc.stderr.strip()[-200:]}")
    return {"id": cid, "path": str(clip_path),
            "title": str(info.get("title") or cid).strip()[:120],
            "creator": str(info.get("uploader") or info.get("channel") or "Unknown").strip()[:80]}


async def _run_stitch_job(job_id: str, title: str, theme_tag: str, urls: list[str], engine: str) -> None:
    job = get_job(job_id)
    if job is None:
        return
    try:
        song_id = slugify(f"{title}-{theme_tag}-mix")
        song_dir = safe_song_dir(song_id)
        clips: list[dict] = []
        for idx, url in enumerate(urls):
            job.push("Downloading clips", 0.05 + 0.25 * (idx / len(urls)),
                     f"Fetching clip {idx + 1}/{len(urls)}...", status="running", song_id=song_id)
            clip = await asyncio.to_thread(_download_clip, url)
            clip["segments"] = await asyncio.to_thread(transcribe_clip_whisperx, Path(clip["path"]))
            clips.append(clip)

        job.push("Stitching journey", 0.36, f"Crossfading {len(clips)} clips into 720p journey...")
        journey = await asyncio.to_thread(stitch_clips_to_journey, clips, song_dir)
        audio_path = song_dir / "audio.ogg"
        use_gpu = engine not in {"dsp", "musical-dsp", "fast"}
        timing = await asyncio.to_thread(analyze_chapter_timings, audio_path, journey["chapters"], True, use_gpu)
        beat_ms = [b * 1000.0 for b in timing.beat_times]

        async with gpu_semaphore:
            job.push("Mapping Signature 4K", 0.58, "Mapping per-chapter musical Signature 4K chart...")
            res = await asyncio.to_thread(
                generate_signature_4k_chart,
                audio_path, title, theme_tag, timing,
                journey["chapters"], journey["subtitles"], journey["crescendos"], use_gpu,
            )
            qa = validate_and_repair(
                res.osu_text, auto_repair=True,
                beat_times_ms=(None if res.neural else beat_ms),
                enforce_gates=True, strict_gates=True,
                onset_peaks_ms=(None if res.neural else res.onset_peaks_ms),
            )
            if not qa.valid:
                raise RuntimeError(f"Map failed QA for Signature 4K: {', '.join(qa.issues)}")
            fname = "signature-4k.osu"
            (song_dir / fname).write_text(qa.osu_text, encoding="utf-8")
            entry = {
                "id": "signature-4k", "name": "4K", "mode": "mania",
                "stars": qa.stars, "objectCount": qa.object_count,
                "lnCount": qa.ln_count, "file": fname,
                "engine": res.engine, "stemMapped": True,
            }
            if qa.quality:
                entry["syncQuality"] = qa.quality.to_dict()
            diffs = [entry]
            used_engine = res.engine

        meta = {
            "id": song_id, "title": title, "artist": theme_tag or "Edit Mix",
            "category": "edit-mix", "themeTag": theme_tag, "bpm": timing.bpm,
            "offsetMs": timing.offset_ms, "durationMs": journey["durationMs"],
            "previewTimeMs": timing.preview_time_ms, "energyCurve": timing.energy_curve,
            "source": "edit-mix", "engine": used_engine, "ergonomicV1": True, "stemMapped": True,
            "audioUrl": f"/api/library/{song_id}/audio", "coverUrl": f"/api/library/{song_id}/cover",
            "videoUrl": f"/api/library/{song_id}/video", "videoSynced": True, "videoOffsetMs": 0,
            "chapters": journey["chapters"], "subtitles": journey["subtitles"],
            "crescendos": journey["crescendos"], "difficulties": diffs,
        }
        await asyncio.to_thread(enrich_song_meta, song_dir, meta)
        job.push("Complete", 1.0, f"Stitched {len(clips)} edits!", status="done", song_id=song_id, engine=used_engine)
    except Exception as exc:
        logger.exception("Edit stitch job %s failed", job_id)
        job.push("Failed", 1.0, str(exc), status="error", error=str(exc))


@edit_router.post("/api/edits/stitch")
async def api_stitch_edits(body: StitchEditBody) -> dict:
    if not (1 <= len(body.urls) <= 16):
        raise HTTPException(status_code=400, detail="Provide between 1 and 16 clip URLs.")
    try:
        clean_urls = [validate_media_url(u) for u in body.urls]
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    eng = "dsp" if body.engine.strip().lower() in {"dsp", "musical-dsp", "fast"} else "stems"
    job = create_job()
    job.push("Queued", 0.02, f"Queued edit stitch ({len(clean_urls)} clips).")
    asyncio.create_task(_run_stitch_job(job.job_id, body.title.strip(), body.themeTag.strip(), clean_urls, eng))
    return {"job_id": job.job_id, "status": "queued"}
