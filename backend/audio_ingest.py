"""Safe audio & video ingestion from YouTube/SoundCloud/IG/TikTok or uploads."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image, ImageDraw

from . import config
from .video_sync import has_video_stream, probe_duration_ms as _probe_duration_ms, transcode_synced_video

SLUG_RE = re.compile(r"[^a-z0-9]+")
SAFE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,79}$")
ALLOWED_URL_HOSTS = frozenset({
    "soundcloud.com", "www.soundcloud.com", "m.soundcloud.com", "on.soundcloud.com",
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be",
    "instagram.com", "www.instagram.com", "instagr.am",
    "tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
})
_VIDEO_UPLOAD_EXTS = frozenset({".mp4", ".webm", ".mov"})
_COMBINED_FMT = "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[height<=720]/best"


class IngestError(ValueError):
    """Raised when an audio URL, upload, or conversion fails validation."""


@dataclass
class IngestedSong:
    song_id: str
    title: str
    artist: str
    source: str
    source_url: str | None
    duration_ms: int
    song_dir: Path
    audio_path: Path
    cover_path: Path
    video_path: Path | None = None
    video_synced: bool = False


def slugify(value: str, fallback: str = "track") -> str:
    return SLUG_RE.sub("-", value.lower()).strip("-")[:56] or fallback


def validate_song_id(song_id: str) -> str:
    if not SAFE_ID_RE.match(song_id):
        raise IngestError(f"Invalid song ID: {song_id!r}")
    return song_id


def safe_song_dir(song_id: str, base_dir: Path | None = None) -> Path:
    validate_song_id(song_id)
    root = (base_dir or config.DATA_DIR).resolve()
    candidate = (root / song_id).resolve()
    if root != candidate.parent or not str(candidate).startswith(str(root) + "/"):
        raise IngestError("Resolved song path escapes library root")
    return candidate


def _source_from_host(host: str) -> str:
    h = host.lower().split("@")[-1].split(":")[0]
    if "soundcloud" in h:
        return "soundcloud"
    if "instagram" in h or h == "instagr.am":
        return "instagram"
    return "tiktok" if "tiktok" in h else "youtube"


def validate_media_url(url: str) -> str:
    """Allow only HTTP(S) SoundCloud, YouTube, Instagram, and TikTok URLs."""
    trimmed = url.strip()
    parsed = urlparse(trimmed)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise IngestError("URL must start with http:// or https://")
    host = parsed.netloc.lower().split("@")[-1].split(":")[0]
    if host not in ALLOWED_URL_HOSTS:
        raise IngestError(
            f"Unsupported host '{host}'. Supported: SoundCloud, YouTube, Instagram, TikTok."
        )
    return trimmed


def _transcode_to_ogg(src: Path, dst: Path) -> None:
    proc = subprocess.run(
        ["ffmpeg", "-nostdin", "-y", "-i", str(src), "-vn", "-map_metadata", "-1",
         "-c:a", "libvorbis", "-b:a", "192k", "-ar", "44100", "-ac", "2", str(dst)],
        capture_output=True, text=True, timeout=config.FFMPEG_TIMEOUT_S, check=False,
    )
    if proc.returncode != 0 or not dst.exists() or dst.stat().st_size == 0:
        raise IngestError("Could not decode audio file — please upload a valid MP3, WAV, OGG, FLAC, or M4A.")


def _extract_cover_frame(video_path: Path, dst: Path, duration_ms: int) -> bool:
    seek_s = max(0.0, (duration_ms / 1000.0) * 0.2) if duration_ms > 0 else 1.0
    proc = subprocess.run(
        ["ffmpeg", "-nostdin", "-y", "-ss", f"{seek_s:.2f}",
         "-i", str(video_path), "-frames:v", "1", "-q:v", "3", str(dst)],
        capture_output=True, text=True, timeout=20, check=False,
    )
    return proc.returncode == 0 and dst.exists() and dst.stat().st_size > 1024


def _write_fallback_cover(dst: Path, title: str, artist: str) -> None:
    img = Image.new("RGB", (640, 640), (14, 18, 28))
    draw = ImageDraw.Draw(img)
    seed = sum(ord(c) for c in (title + artist))
    accent_a = (40 + (seed * 17) % 140, 140 + (seed * 13) % 100, 220 + (seed * 7) % 35)
    accent_b = (210 + (seed * 11) % 45, 90 + (seed * 23) % 110, 40 + (seed * 29) % 80)
    for y in range(640):
        t = y / 639.0
        draw.line([(0, y), (640, y)], fill=(
            int(12 * (1 - t) + accent_a[0] * 0.25 * t),
            int(15 * (1 - t) + accent_a[1] * 0.25 * t),
            int(24 * (1 - t) + accent_a[2] * 0.35 * t),
        ))
    draw.ellipse((110, 110, 530, 530), outline=accent_a, width=4)
    draw.ellipse((175, 175, 465, 465), outline=accent_b, width=3)
    draw.rectangle((64, 520, 576, 526), fill=accent_a)
    img.save(dst, format="JPEG", quality=90)


def _normalize_cover(raw_candidates: list[Path], dst: Path, title: str, artist: str) -> bool:
    for cand in raw_candidates:
        if cand.exists() and cand.stat().st_size > 0:
            try:
                with Image.open(cand) as img:
                    rgb = img.convert("RGB")
                    w, h = rgb.size
                    side = min(w, h)
                    left, top = (w - side) // 2, (h - side) // 2
                    rgb.crop((left, top, left + side, top + side)).resize(
                        (640, 640), Image.Resampling.LANCZOS
                    ).save(dst, format="JPEG", quality=90)
                return True
            except OSError:
                continue
    _write_fallback_cover(dst, title, artist)
    return False


def ingest_url(
    url: str, base_dir: Path | None = None, source_label: str | None = None,
) -> IngestedSong:
    """Download a SoundCloud/YouTube/Instagram/TikTok URL into the local library."""
    clean_url = validate_media_url(url)
    root = (base_dir or config.DATA_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)
    source = source_label or _source_from_host(urlparse(clean_url).netloc)
    is_video_platform = source in {"youtube", "instagram", "tiktok"}

    meta_proc = subprocess.run(
        ["yt-dlp", "--no-playlist", "--no-warnings", "--dump-single-json",
         "--skip-download", "--socket-timeout", "20", clean_url],
        capture_output=True, text=True, timeout=config.YTDLP_TIMEOUT_S, check=False,
    )
    if meta_proc.returncode != 0:
        msg = meta_proc.stderr.strip()[-300:] or meta_proc.stdout.strip()[-300:]
        if "DRM" in msg or "protected" in msg.lower():
            raise IngestError("This track is DRM-protected and cannot be downloaded.")
        raise IngestError(f"Could not read track metadata: {msg}")
    try:
        info = json.loads(meta_proc.stdout)
    except json.JSONDecodeError as exc:
        raise IngestError("yt-dlp returned invalid metadata JSON") from exc

    title = (info.get("track") or info.get("title") or "Untitled Track").strip()[:120]
    artist = (info.get("artist") or info.get("uploader") or "Unknown Artist").strip()[:100]
    song_id = slugify(f"{title}-{artist}")
    song_dir = safe_song_dir(song_id, root)
    song_dir.mkdir(parents=True, exist_ok=True)
    staging = song_dir / "_ingest"
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True, exist_ok=True)

    video_out: Path | None = None
    video_synced = False
    try:
        dl_cmd = [
            "yt-dlp", "--no-playlist", "--no-warnings",
            "--write-thumbnail", "--convert-thumbnails", "jpg",
            "--socket-timeout", "25", "-o", str(staging / "source.%(ext)s"),
        ]
        dl_cmd += ["-f", _COMBINED_FMT, "--merge-output-format", "mp4"] if is_video_platform else ["-f", "bestaudio/best"]
        dl_proc = subprocess.run(
            [*dl_cmd, clean_url],
            capture_output=True, text=True, timeout=config.YTDLP_TIMEOUT_S, check=False,
        )
        if dl_proc.returncode != 0:
            raise IngestError(f"Track download failed: {dl_proc.stderr.strip()[-300:]}")
        media_files = [
            p for p in staging.iterdir()
            if p.is_file() and p.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp", ".json"}
        ]
        if not media_files:
            raise IngestError("No downloadable audio stream was found for this link.")

        raw_file = media_files[0]
        audio_out, cover_out = song_dir / "audio.ogg", song_dir / "cover.jpg"
        _transcode_to_ogg(raw_file, audio_out)
        duration_ms = _probe_duration_ms(audio_out) or int((info.get("duration") or 0) * 1000)

        thumbs = sorted(staging.glob("source*.jpg")) + sorted(staging.glob("source*.png"))
        has_thumb = any(t.exists() and t.stat().st_size > 0 for t in thumbs)
        if not has_thumb and is_video_platform and has_video_stream(raw_file):
            frame_tmp = staging / "frame.jpg"
            if _extract_cover_frame(raw_file, frame_tmp, duration_ms):
                thumbs.append(frame_tmp)
        _normalize_cover(thumbs, cover_out, title, artist)

        if is_video_platform and has_video_stream(raw_file):
            target_mp4 = song_dir / "video.mp4"
            if transcode_synced_video(raw_file, target_mp4, max_duration_s=600):
                video_out, video_synced = target_mp4, True
    finally:
        shutil.rmtree(staging, ignore_errors=True)

    if duration_ms <= 0:
        raise IngestError("Downloaded audio appears empty or unreadable.")
    return IngestedSong(
        song_id=song_id, title=title, artist=artist, source=source,
        source_url=clean_url, duration_ms=duration_ms, song_dir=song_dir,
        audio_path=audio_out, cover_path=cover_out,
        video_path=video_out, video_synced=video_synced,
    )


def ingest_upload(
    filename: str, payload: bytes, title: str | None = None,
    artist: str | None = None, base_dir: Path | None = None,
) -> IngestedSong:
    """Validate and convert an uploaded audio/video file (<= 50 MiB)."""
    if not payload:
        raise IngestError("Uploaded file is empty.")
    if len(payload) > config.MAX_UPLOAD_BYTES:
        raise IngestError("Uploaded file exceeds the 50 MiB limit.")

    safe_name = Path(filename or "upload.wav").name
    ext = Path(safe_name).suffix.lower()
    if ext not in config.ALLOWED_AUDIO_EXTENSIONS:
        raise IngestError(f"Unsupported audio format '{ext}'.")

    clean_title = (title or Path(safe_name).stem).strip()[:120] or "Uploaded Track"
    clean_artist = (artist or "Local Upload").strip()[:100] or "Local Upload"
    song_id = slugify(f"{clean_title}-{int(time.time()) % 10000}")
    song_dir = safe_song_dir(song_id, base_dir)
    song_dir.mkdir(parents=True, exist_ok=True)

    raw_path = song_dir / f"_raw{ext}"
    audio_out, cover_out = song_dir / "audio.ogg", song_dir / "cover.jpg"
    video_out: Path | None = None
    video_synced = False
    got_cover = False
    try:
        raw_path.write_bytes(payload)
        _transcode_to_ogg(raw_path, audio_out)
        duration_ms = _probe_duration_ms(audio_out)
        if ext in _VIDEO_UPLOAD_EXTS and has_video_stream(raw_path):
            target_mp4 = song_dir / "video.mp4"
            if transcode_synced_video(raw_path, target_mp4, max_duration_s=600):
                video_out, video_synced = target_mp4, True
            frame_tmp = song_dir / "_frame.jpg"
            if _extract_cover_frame(raw_path, frame_tmp, duration_ms):
                got_cover = _normalize_cover([frame_tmp], cover_out, clean_title, clean_artist)
            frame_tmp.unlink(missing_ok=True)
    except Exception:
        shutil.rmtree(song_dir, ignore_errors=True)
        raise
    finally:
        raw_path.unlink(missing_ok=True)

    if not got_cover:
        _write_fallback_cover(cover_out, clean_title, clean_artist)
    if duration_ms <= 0:
        shutil.rmtree(song_dir, ignore_errors=True)
        raise IngestError("Could not decode audio duration from upload.")
    return IngestedSong(
        song_id=song_id, title=clean_title, artist=clean_artist, source="upload",
        source_url=None, duration_ms=duration_ms, song_dir=song_dir,
        audio_path=audio_out, cover_path=cover_out,
        video_path=video_out, video_synced=video_synced,
    )
