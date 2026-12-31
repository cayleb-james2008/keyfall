"""FastAPI routes for per-song background video streaming and sourcing."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from .audio_ingest import IngestError, safe_song_dir
from .library import load_song_meta
from .video_visuals import fetch_song_video

video_router = APIRouter()

MAX_OPEN_RANGE_CHUNK = 2 * 1024 * 1024
MAX_EXPLICIT_RANGE_CHUNK = 4 * 1024 * 1024


class VideoSourceBody(BaseModel):
    url: str | None = None


def _parse_byte_range(range_header: str, file_size: int) -> tuple[int, int] | None:
    """Parse an RFC-7233 single byte range and cap chunk size to avoid socket pinning."""
    if file_size <= 0:
        return None
    raw = range_header.strip()
    if not raw.lower().startswith("bytes="):
        return None
    spec = raw[6:].split(",", 1)[0].strip()
    if "-" not in spec:
        return None
    start_s, end_s = spec.split("-", 1)
    start_s, end_s = start_s.strip(), end_s.strip()
    try:
        if not start_s:
            if not end_s:
                return None
            suffix = int(end_s)
            if suffix <= 0:
                return None
            length = min(suffix, file_size, MAX_EXPLICIT_RANGE_CHUNK)
            return file_size - length, file_size - 1
        start = int(start_s)
        if start < 0 or start >= file_size:
            return None
        if not end_s:
            return start, min(file_size - 1, start + MAX_OPEN_RANGE_CHUNK - 1)
        end = int(end_s)
        if end < start:
            return None
        return start, min(end, file_size - 1, start + MAX_EXPLICIT_RANGE_CHUNK - 1)
    except ValueError:
        return None


@video_router.api_route("/api/library/{song_id}/video", methods=["GET", "HEAD"])
def api_song_video(song_id: str, request: Request):
    try:
        song_dir = safe_song_dir(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    video = song_dir / "video.mp4"
    if not video.exists():
        raise HTTPException(status_code=404, detail="Video not found")
    stat = video.stat()
    file_size = stat.st_size
    etag = f'"{stat.st_mtime_ns:x}-{file_size:x}"'
    base_headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
        "ETag": etag,
    }
    if request.method == "HEAD":
        return Response(
            status_code=200,
            media_type="video/mp4",
            headers={**base_headers, "Content-Length": str(file_size)},
        )
    range_hdr = request.headers.get("range")
    if range_hdr:
        parsed = _parse_byte_range(range_hdr, file_size)
        if parsed is None:
            return Response(
                status_code=416,
                headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"},
            )
        start, end = parsed
        with video.open("rb") as fh:
            fh.seek(start)
            data = fh.read(end - start + 1)
        return Response(
            content=data,
            status_code=206,
            media_type="video/mp4",
            headers={
                **base_headers,
                "Content-Range": f"bytes {start}-{start + len(data) - 1}/{file_size}",
                "Content-Length": str(len(data)),
            },
        )
    return FileResponse(video, media_type="video/mp4", headers=base_headers)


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
