"""Tests for serving the built frontend bundle from FastAPI."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.frontend_routes import mount_frontend


def test_mount_frontend_missing_dist(tmp_path: Path) -> None:
    app = FastAPI()
    assert mount_frontend(app, tmp_path / "missing") is False


def test_mount_frontend_serves_index_assets_and_blocks_traversal(tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><div id='root'></div>", encoding="utf-8")
    (assets / "app.js").write_text("console.log('keyfall');", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("nope", encoding="utf-8")

    app = FastAPI()

    @app.get("/api/ping")
    def ping() -> dict[str, str]:
        return {"ok": "yes"}

    assert mount_frontend(app, dist) is True
    client = TestClient(app)

    r_root = client.get("/")
    assert r_root.status_code == 200
    assert "<div id='root'></div>" in r_root.text

    r_kf = client.get("/keyfall")
    assert r_kf.status_code == 200
    assert "<div id='root'></div>" in r_kf.text

    r_asset = client.get("/assets/app.js")
    assert r_asset.status_code == 200
    assert "keyfall" in r_asset.text

    r_api = client.get("/api/ping")
    assert r_api.status_code == 200
    assert r_api.json() == {"ok": "yes"}

    assert client.get("/api/missing").status_code == 404
    assert client.get("/../secret.txt").status_code == 404
    assert client.get("/assets/../../secret.txt").status_code == 404
