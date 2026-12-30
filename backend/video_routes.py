"""FastAPI routes for per-song background video streaming and sourcing."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .audio_ingest import IngestError, safe_song_dir
from .library import load_song_meta
from .video_visuals import fetch_song_video

video_router = APIRouter()


class VideoSourceBody(BaseModel):
    url: str | None = None


@video_router.get("/api/library/{song_id}/video")
def api_song_video(song_id: str):
    try:
        song_dir = safe_song_dir(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    video = song_dir / "video.mp4"
    if not video.exists():
        raise HTTPException(status_code=404, detail="Video not found")
    return FileResponse(video, media_type="video/mp4")


@video_router.post("/api/library/{song_id}/video")
async def api_fetch_song_video(song_id: str, body: VideoSourceBody | None = None) -> dict:
    try:
        song_dir = safe_song_dir(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    meta = load_song_meta(song_dir)
    if not meta:
        raise HTTPException(status_code=404, detail="Song not found")
    custom_url = body.url.strip() if body and body.url else None
    result = await asyncio.to_thread(
        fetch_song_video,
        song_dir,
        str(meta.get("title") or song_id),
        str(meta.get("artist") or ""),
        meta.get("sourceUrl"),
        custom_url,
    )
    if not result:
        raise HTTPException(
            status_code=400,
            detail="Could not source a playable background video for this song.",
        )
    return result
