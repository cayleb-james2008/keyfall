"""FastAPI AI backend for Keyfall (loopback 127.0.0.1:18740)."""

from __future__ import annotations

import asyncio

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel

from . import config
from .audio_ingest import IngestError, safe_song_dir, validate_song_id
from .chart_rater import rate_osu_chart
from .custom_charts import save_custom_chart
from .job_runner import run_generation_job
from .jobs import create_job, stream_job_events
from .library import export_osz_bytes, import_osz_bytes, list_library
from .skin_forge import generate_skin_from_references, import_osk_bundle, list_skins
from .upgrade_runner import run_upgrade_neural_job
from .edit_routes import edit_router
from .frontend_routes import mount_frontend
from .video_routes import video_router

config.ensure_dirs()
app = FastAPI(title="Keyfall AI Backend", version="0.1.0")
app.include_router(video_router)
app.include_router(edit_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(config.ALLOWED_ORIGINS),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.middleware("http")
async def validate_local_headers(request: Request, call_next):
    host = (request.headers.get("host") or "").strip().lower()
    if host and host not in config.ALLOWED_HOSTS:
        return JSONResponse({"detail": "Forbidden Host header"}, status_code=403)
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        origin = (request.headers.get("origin") or "").strip().lower()
        if origin and origin not in config.ALLOWED_ORIGINS:
            return JSONResponse({"detail": "Forbidden Origin header"}, status_code=403)
    return await call_next(request)


def _gpu_status() -> dict:
    try:
        import torch

        available = bool(torch.cuda.is_available())
        device_name = torch.cuda.get_device_name(0) if available else None
        return {
            "rocmAvailable": available,
            "device": device_name,
            "torchVersion": torch.__version__,
            "mapperatorinatorInstalled": (config.MAPPERATORINATOR_DIR / "inference.py").exists(),
        }
    except Exception:
        return {
            "rocmAvailable": False,
            "device": None,
            "torchVersion": None,
            "mapperatorinatorInstalled": (config.MAPPERATORINATOR_DIR / "inference.py").exists(),
        }


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": "keyfall-ai-backend",
        "host": config.HOST,
        "port": config.PORT,
        "gpu": _gpu_status(),
        "libraryCount": len(list_library()),
    }


@app.get("/api/library")
def api_library() -> dict:
    return {"songs": list_library()}


@app.get("/api/library/{song_id}/audio")
def api_song_audio(song_id: str):
    try:
        song_dir = safe_song_dir(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    audio = song_dir / "audio.ogg"
    if not audio.exists():
        raise HTTPException(status_code=404, detail="Audio not found")
    return FileResponse(audio, media_type="audio/ogg")


@app.get("/api/library/{song_id}/cover")
def api_song_cover(song_id: str):
    try:
        song_dir = safe_song_dir(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    cover = song_dir / "cover.jpg"
    if not cover.exists():
        raise HTTPException(status_code=404, detail="Cover not found")
    return FileResponse(cover, media_type="image/jpeg")


@app.get("/api/library/{song_id}/beatmap/{diff_id}")
def api_song_beatmap(song_id: str, diff_id: str):
    try:
        song_dir = safe_song_dir(song_id)
        validate_song_id(diff_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    osu_file = (song_dir / f"{diff_id}.osu").resolve()
    if song_dir != osu_file.parent or not osu_file.exists():
        raise HTTPException(status_code=404, detail="Beatmap not found")
    return Response(
        content=osu_file.read_text(encoding="utf-8"),
        media_type="text/plain; charset=utf-8",
    )


@app.get("/api/library/{song_id}/export.osz")
def api_export_osz(song_id: str):
    try:
        fname, data = export_osz_bytes(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


def _parse_modes(raw_modes: str) -> list[str]:
    tokens = [t.strip().lower() for t in raw_modes.replace(";", ",").split(",") if t.strip()]
    out: list[str] = []
    for tok in tokens:
        if tok in {"both", "all"}:
            for m in ("mania", "standard"):
                if m not in out:
                    out.append(m)
        elif tok in {"mania", "4k", "4k-mania", "4k mania"}:
            if "mania" not in out:
                out.append("mania")
        elif tok in {"standard", "std", "osu", "osu!"}:
            if "standard" not in out:
                out.append("standard")
    return out or ["mania"]


class RateChartBody(BaseModel):
    osuText: str
    durationMs: int | None = None


class SaveCustomChartBody(BaseModel):
    songId: str
    version: str = "Custom 4K"
    osuText: str


@app.post("/api/charts/rate")
def api_rate_chart(body: RateChartBody) -> dict:
    return rate_osu_chart(body.osuText, duration_ms=body.durationMs).to_dict()


@app.post("/api/charts/save-custom")
def api_save_custom_chart(body: SaveCustomChartBody) -> dict:
    try:
        return save_custom_chart(body.songId, body.version, body.osuText)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/library/{song_id}/upgrade-neural")
async def api_upgrade_neural(song_id: str) -> dict:
    try:
        song_dir = safe_song_dir(song_id)
    except IngestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not (song_dir / "audio.ogg").exists():
        raise HTTPException(status_code=404, detail="Song audio not found")
    job = create_job()
    job.push("Queued", 0.02, "Queued for Mapperatorinator AI upgrade.", song_id=song_id)
    asyncio.create_task(run_upgrade_neural_job(job.job_id, song_id))
    return {"job_id": job.job_id, "status": "queued", "song_id": song_id}


@app.post("/api/maps/generate")
async def api_generate_map(
    url: str | None = Form(default=None),
    title: str | None = Form(default=None),
    artist: str | None = Form(default=None),
    modes: str | None = Form(default=None),
    mode: str | None = Form(default=None),
    difficulties: str = Form(default="Signature"),
    engine: str = Form(default="stems"),
    style: str = Form(default="balanced"),
    video_url: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
) -> dict:
    raw_modes = modes if modes is not None and modes.strip() else (mode or "mania")
    mode_list = _parse_modes(raw_modes)
    diff_list = [
        d.strip().title()
        for d in difficulties.split(",")
        if d.strip().title() in {"Signature", "Normal", "Hard", "Expert"}
    ] or ["Signature"]
    eng_raw = engine.strip().lower()
    engine_choice = "dsp" if eng_raw in {"dsp", "musical-dsp", "fast"} else ("neural" if eng_raw in {"neural", "mapperatorinator"} else "stems")

    upload_bytes = None
    upload_name = None
    if file is not None:
        upload_bytes = await file.read()
        upload_name = file.filename
    elif not url:
        raise HTTPException(
            status_code=400, detail="Provide a SoundCloud/YouTube URL or upload an audio file."
        )

    job = create_job()
    job.push("Queued", 0.02, "Job queued.")
    asyncio.create_task(
        run_generation_job(
            job.job_id, url, upload_name, upload_bytes, title, artist,
            mode_list, diff_list, engine_choice, style.strip().lower(), video_url,
        )
    )
    return {"job_id": job.job_id, "status": "queued"}


@app.get("/api/jobs/{job_id}/events")
async def api_job_events(job_id: str):
    return StreamingResponse(
        stream_job_events(job_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/maps/import-osz")
async def api_import_osz(file: UploadFile = File(...)) -> dict:
    payload = await file.read()
    try:
        meta = await asyncio.to_thread(import_osz_bytes, payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"song": meta}


@app.get("/api/skins")
def api_list_skins() -> dict:
    return {"skins": list_skins()}


@app.post("/api/skins/generate")
async def api_generate_skin(
    name: str = Form(default="Custom Skin"),
    shape: str = Form(default="bar"),
    hitsound_pack: str = Form(default="soft-thock"),
    images: list[UploadFile] = File(...),
) -> dict:
    raw_list = [await img.read() for img in images[:4]]
    try:
        meta = await asyncio.to_thread(
            generate_skin_from_references, name, raw_list, shape, hitsound_pack
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"skin": meta}


@app.post("/api/skins/import-osk")
async def api_import_osk(file: UploadFile = File(...)) -> dict:
    payload = await file.read()
    try:
        meta = await asyncio.to_thread(import_osk_bundle, payload, file.filename or "Imported Skin")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"skin": meta}


mount_frontend(app)
