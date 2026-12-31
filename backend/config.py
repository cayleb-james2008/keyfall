"""Shared configuration and path helpers for the Keyfall AI backend."""

from __future__ import annotations

import os
from pathlib import Path

HOST = "127.0.0.1"
PORT = 18740

BACKEND_DIR = Path(__file__).resolve().parent
REPO_ROOT = BACKEND_DIR.parent
STARTER_SONGS_DIR = REPO_ROOT / "public" / "starter-songs"

DEFAULT_DATA_DIR = Path.home() / ".local" / "share" / "keyfall" / "library"
DATA_DIR = Path(os.environ.get("KEYFALL_DATA_DIR", str(DEFAULT_DATA_DIR))).expanduser().resolve()
SKINS_DATA_DIR = Path(
    os.environ.get("KEYFALL_SKINS_DIR", str(DATA_DIR.parent / "skins"))
).expanduser().resolve()

def _resolve_path(env_var: str, default_path: Path, legacy_path: Path) -> Path:
    raw = os.environ.get(env_var)
    if raw:
        return Path(raw).expanduser()
    if default_path.exists():
        return default_path
    if legacy_path.exists():
        return legacy_path
    return default_path


LOCK_PATH = _resolve_path(
    "KEYFALL_ROCM_LOCK",
    DATA_DIR.parent / "keyfall-gpu.lock",
    Path.home() / "Work" / "scratch" / "keyfall-rocm.lock",
)

MAPPERATORINATOR_DIR = _resolve_path(
    "KEYFALL_MAPPERATORINATOR_DIR",
    DATA_DIR.parent / "vendor" / "Mapperatorinator",
    Path.home() / "Work" / "scratch" / "vendor" / "Mapperatorinator",
)

VENV_PYTHON = _resolve_path(
    "KEYFALL_PYTHON",
    DATA_DIR.parent / "venv" / "bin" / "python",
    Path.home() / "Work" / "scratch" / "keyfall-ai-venv" / "bin" / "python",
)

MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MiB
MAX_OSZ_BYTES = 80 * 1024 * 1024
MAX_OSK_BYTES = 40 * 1024 * 1024

YTDLP_TIMEOUT_S = 90
FFMPEG_TIMEOUT_S = 90
NEURAL_TIMEOUT_S = 240

ALLOWED_AUDIO_EXTENSIONS = frozenset({
    ".mp3", ".ogg", ".opus", ".wav", ".flac", ".m4a", ".aac", ".webm", ".mp4", ".mov",
})

ALLOWED_HOSTS = frozenset({
    "127.0.0.1",
    "localhost",
    "127.0.0.1:18740",
    "localhost:18740",
    "127.0.0.1:18741",
    "localhost:18741",
    "testserver",
})

ALLOWED_ORIGINS = frozenset({
    "http://127.0.0.1:18740",
    "http://localhost:18740",
    "http://127.0.0.1:18741",
    "http://localhost:18741",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
})


def ensure_dirs() -> None:
    """Create local data directories if missing."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SKINS_DATA_DIR.mkdir(parents=True, exist_ok=True)
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
