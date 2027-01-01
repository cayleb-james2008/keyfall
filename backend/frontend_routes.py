"""Serve the built Keyfall frontend bundle for standalone desktop launches."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config


def mount_frontend(app: FastAPI, dist_dir: Path | None = None) -> bool:
    """Mount /, /keyfall, and built dist/ asset directories without shadowing /api/*."""
    root = (dist_dir or (config.REPO_ROOT / "dist")).resolve()
    index_file = root / "index.html"
    if not index_file.is_file():
        return False

    @app.get("/", include_in_schema=False)
    def serve_root() -> FileResponse:
        return FileResponse(index_file, media_type="text/html; charset=utf-8")

    @app.get("/keyfall", include_in_schema=False)
    def serve_keyfall() -> FileResponse:
        return FileResponse(index_file, media_type="text/html; charset=utf-8")

    # Mount each top-level dist/ directory (assets, covers, icons, mascot, skins)
    # explicitly so unmatched POST/GET /api/* paths still return 404 (not 405).
    for entry in sorted(root.iterdir()):
        if entry.name == "api":
            continue
        if entry.is_dir():
            app.mount(f"/{entry.name}", StaticFiles(directory=str(entry)), name=f"dist_{entry.name}")
        elif entry.is_file() and entry.name != "index.html":
            def _make_handler(fpath: Path):
                def _serve_file() -> FileResponse:
                    return FileResponse(fpath)
                return _serve_file
            app.add_api_route(f"/{entry.name}", _make_handler(entry), methods=["GET"], include_in_schema=False)

    return True
