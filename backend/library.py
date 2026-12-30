"""Library storage, metadata read/write, .osz import/export."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from . import config
from .audio_ingest import IngestError, safe_song_dir, slugify, _probe_duration_ms, _write_fallback_cover
from .map_qa import validate_and_repair


def sort_and_relabel_difficulties(song_dir: Path, diff_entries: list[dict]) -> list[dict]:
    """Sort difficulties ascending by real star rating per mode and relabel monotonically.

    Updates the `.osu` `Version:` header in place without altering any hit objects or ratings.
    """
    label_sets = {
        1: ("Normal",),
        2: ("Normal", "Hard"),
        3: ("Normal", "Hard", "Expert"),
    }
    ordered: list[dict] = []
    for mode in ("mania", "standard"):
        group = sorted(
            [d for d in diff_entries if d.get("mode") == mode],
            key=lambda d: (float(d.get("stars", 0.0)), int(d.get("objectCount", 0))),
        )
        if not group:
            continue
        prefix = "4K" if mode == "mania" else "Std"
        labels = label_sets.get(len(group))
        for idx, entry in enumerate(group):
            tier = labels[idx] if labels else f"Diff {idx + 1}"
            new_name = f"{prefix} {tier}"
            entry = dict(entry)
            entry["name"] = new_name
            osu_name = entry.get("file") or f"{entry['id']}.osu"
            osu_path = song_dir / osu_name
            if osu_path.exists():
                lines = osu_path.read_text(encoding="utf-8", errors="replace").splitlines()
                new_lines = [
                    f"Version:{new_name}" if l.startswith("Version:") else l
                    for l in lines
                ]
                osu_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
            ordered.append(entry)
    return ordered


def save_song_meta(song_dir: Path, meta: dict) -> None:
    (song_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")


def load_song_meta(song_dir: Path) -> dict | None:
    meta_file = song_dir / "meta.json"
    if not meta_file.exists():
        return None
    try:
        return json.loads(meta_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


_COVER_THEMES = frozenset({"cover-halo", "cover-mirror", "cover-pulse"})


def _needs_visual_upgrade(meta: dict) -> bool:
    visuals = meta.get("visuals")
    if not isinstance(visuals, dict) or visuals.get("theme") not in _COVER_THEMES:
        return True
    for d in meta.get("difficulties") or []:
        skin = d.get("mapSkin")
        if not isinstance(skin, dict) or skin.get("version") != 3:
            return True
    return False


def list_library(base_dir: Path | None = None) -> list[dict]:
    root = (base_dir or config.DATA_DIR).resolve()
    if not root.exists():
        return []
    songs: list[dict] = []
    for entry in sorted(root.iterdir()):
        if not entry.is_dir():
            continue
        meta = load_song_meta(entry)
        if not (meta and (entry / "audio.ogg").exists() and meta.get("difficulties")):
            continue
        dirty = False
        if meta.get("ergonomicV1") is not True:
            try:
                from .chart_ergonomics import backup_and_polish_song
                polished = backup_and_polish_song(entry, meta)
                if polished is not None:
                    polished["difficulties"] = sort_and_relabel_difficulties(entry, polished["difficulties"])
                    meta = polished
                    dirty = True
            except Exception:
                pass
        if _needs_visual_upgrade(meta):
            try:
                from .map_visuals import enrich_song_meta
                meta = enrich_song_meta(entry, meta)
                dirty = False
            except Exception:
                pass
        expected_video = f"/api/library/{meta.get('id') or entry.name}/video"
        if (entry / "video.mp4").exists():
            if meta.get("videoUrl") != expected_video:
                meta["videoUrl"] = expected_video
                dirty = True
        elif meta.get("videoUrl"):
            for k in (
                "videoUrl", "videoTitle", "videoSourceUrl",
                "videoOffsetMs", "videoSynced", "videoConfidence", "videoDurationMs",
            ):
                meta.pop(k, None)
            dirty = True
        if dirty:
            save_song_meta(entry, meta)
        songs.append(meta)
    return songs


def export_osz_bytes(song_id: str, base_dir: Path | None = None) -> tuple[str, bytes]:
    song_dir = safe_song_dir(song_id, base_dir)
    meta = load_song_meta(song_dir)
    if not meta:
        raise FileNotFoundError(f"Song not found: {song_id}")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fname in ("audio.ogg", "cover.jpg"):
            fp = song_dir / fname
            if fp.exists():
                zf.write(fp, arcname=fname)
        for osu_file in sorted(song_dir.glob("*.osu")):
            zf.write(osu_file, arcname=osu_file.name)
    return f"{song_id}.osz", buf.getvalue()


def _parse_first_bpm(osu_text: str) -> float | None:
    """Return BPM from the first uninherited red [TimingPoints] entry, if valid."""
    in_tp = False
    for raw in osu_text.splitlines():
        s = raw.strip()
        if s == "[TimingPoints]":
            in_tp = True
            continue
        if in_tp and s.startswith("["):
            break
        if not in_tp or not s:
            continue
        parts = s.split(",")
        if len(parts) < 2:
            continue
        try:
            beat_len = float(parts[1])
            uninherited = int(parts[6]) == 1 if len(parts) >= 7 else beat_len > 0
        except ValueError:
            continue
        if uninherited and beat_len > 0:
            bpm = round(60000.0 / beat_len, 2)
            if 20.0 <= bpm <= 400.0:
                return bpm
    return None


def import_osz_bytes(payload: bytes, base_dir: Path | None = None) -> dict:
    if not payload or len(payload) > config.MAX_OSZ_BYTES:
        raise IngestError("Invalid .osz file size.")
    root = (base_dir or config.DATA_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)

    title = "Imported Beatmap"
    artist = "Unknown Artist"
    osu_entries: list[tuple[str, str]] = []
    audio_data: tuple[str, bytes] | None = None
    cover_data: tuple[str, bytes] | None = None

    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        for info in zf.infolist():
            if info.is_dir() or ".." in info.filename or info.filename.startswith("/"):
                continue
            name = Path(info.filename).name
            lower = name.lower()
            if lower.endswith(".osu"):
                text = zf.read(info).decode("utf-8", errors="replace")
                osu_entries.append((name, text))
                for line in text.splitlines():
                    if line.startswith("Title:") and title == "Imported Beatmap":
                        title = line.split(":", 1)[1].strip() or title
                    elif line.startswith("Artist:") and artist == "Unknown Artist":
                        artist = line.split(":", 1)[1].strip() or artist
            elif lower.endswith((".ogg", ".mp3", ".wav")) and audio_data is None:
                audio_data = (lower, zf.read(info))
            elif lower.endswith((".jpg", ".jpeg", ".png")) and cover_data is None:
                cover_data = (lower, zf.read(info))

    if not osu_entries:
        raise IngestError(".osz archive contains no .osu beatmap files.")
    if audio_data is None:
        raise IngestError(".osz archive contains no audio file.")

    song_id = slugify(f"{title}-{artist}-osz")
    song_dir = safe_song_dir(song_id, root)
    song_dir.mkdir(parents=True, exist_ok=True)

    ext = Path(audio_data[0]).suffix or ".ogg"
    raw_audio = song_dir / f"_osz_raw{ext}"
    audio_out = song_dir / "audio.ogg"
    if ext == ".ogg":
        audio_out.write_bytes(audio_data[1])
    else:
        from .audio_ingest import _transcode_to_ogg
        raw_audio.write_bytes(audio_data[1])
        try:
            _transcode_to_ogg(raw_audio, audio_out)
        finally:
            raw_audio.unlink(missing_ok=True)

    cover_out = song_dir / "cover.jpg"
    if cover_data is not None:
        cover_out.write_bytes(cover_data[1])
    else:
        _write_fallback_cover(cover_out, title, artist)

    diffs: list[dict] = []
    for idx, (orig_name, text) in enumerate(osu_entries):
        report = validate_and_repair(text, auto_repair=True)
        if not report.valid:
            continue
        version = Path(orig_name).stem
        for line in report.osu_text.splitlines():
            if line.startswith("Version:"):
                version = line.split(":", 1)[1].strip() or version
                break
        diff_id = slugify(f"{report.mode}-{version}-{idx}", fallback=f"diff-{idx}")
        fname = f"{diff_id}.osu"
        (song_dir / fname).write_text(report.osu_text, encoding="utf-8")
        diffs.append({
            "id": diff_id,
            "name": version,
            "mode": report.mode,
            "stars": report.stars,
            "objectCount": report.object_count,
            "lnCount": report.ln_count,
            "file": fname,
            "engine": "osz-import",
        })

    if not diffs:
        raise IngestError("No playable difficulties could be parsed from .osz.")

    parsed_bpm = None
    for _, text in osu_entries:
        parsed_bpm = _parse_first_bpm(text)
        if parsed_bpm is not None:
            break

    duration_ms = _probe_duration_ms(audio_out)
    meta = {
        "id": song_id,
        "title": title,
        "artist": artist,
        "bpm": parsed_bpm if parsed_bpm is not None else 120.0,
        "durationMs": duration_ms,
        "previewTimeMs": int(duration_ms * 0.3),
        "source": "osz",
        "engine": "osz-import",
        "audioUrl": f"/api/library/{song_id}/audio",
        "coverUrl": f"/api/library/{song_id}/cover",
        "difficulties": diffs,
    }
    from .map_visuals import enrich_song_meta
    meta = enrich_song_meta(song_dir, meta)
    return meta
