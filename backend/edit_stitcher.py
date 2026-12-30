"""Stitch themed vertical/horizontal video edits into a single 16:9 journey."""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

import numpy as np

from . import config
from .video_sync import probe_duration_ms

CLIPS_DIR = config.DATA_DIR.parent / "edit-clips"
WHISPERX_PYTHON = Path.home() / ".local/share/uv/tools/whisperx/bin/python"
_SAFE_ID_RE = re.compile(r"[^a-zA-Z0-9_-]+")
_PILLARBOX_VF = (
    "split[a][b];[a]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,"
    "gblur=sigma=24,eq=brightness=-0.22:saturation=0.85[bg];"
    "[b]scale=1280:720:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1"
)
_WIDE_VF = "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1"


def _safe_clip_id(raw: str) -> str:
    return _SAFE_ID_RE.sub("-", raw).strip("-")[:64] or "clip"


def _probe_stream_info(path: Path) -> tuple[int, int, float, bool]:
    """Return (width, height, duration_s, has_audio) via ffprobe."""
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
            capture_output=True, text=True, timeout=20, check=False,
        )
        data = json.loads(proc.stdout) if proc.returncode == 0 and proc.stdout.strip() else {}
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
        return 0, 0, 0.0, False
    w = h = 0
    has_audio = False
    for st in data.get("streams") or []:
        if st.get("codec_type") == "video" and w == 0:
            w, h = int(st.get("width") or 0), int(st.get("height") or 0)
        elif st.get("codec_type") == "audio":
            has_audio = True
    try:
        dur = max(0.0, float((data.get("format") or {}).get("duration") or 0.0))
    except (TypeError, ValueError):
        dur = 0.0
    return w, h, dur, has_audio


def normalize_clip_for_stitch(src: Path, dst: Path) -> tuple[float, bool]:
    """Normalize a clip to 1280x720 30fps yuv420p + loudnorm stereo 44.1kHz AAC."""
    w, h, dur_s, has_audio = _probe_stream_info(src)
    if w <= 0 or h <= 0 or dur_s <= 0.05:
        return 0.0, False
    vf = _PILLARBOX_VF if (w / float(h)) < 1.65 else _WIDE_VF
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.mp4")
    cmd = ["ffmpeg", "-nostdin", "-y", "-i", str(src)]
    if has_audio:
        fc = f"[0:v]{vf},fps=30,format=yuv420p[v];[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[a]"
    else:
        cmd += ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]
        fc = f"[0:v]{vf},fps=30,format=yuv420p[v];[1:a]atrim=duration={dur_s:.3f}[a]"
    cmd += [
        "-filter_complex", fc, "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "fast", "-crf", "21", "-g", "30", "-keyint_min", "30",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
        "-shortest", "-movflags", "+faststart", str(tmp),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
    except (OSError, subprocess.TimeoutExpired):
        tmp.unlink(missing_ok=True)
        return 0.0, False
    if proc.returncode != 0 or not tmp.exists() or tmp.stat().st_size <= 4096:
        tmp.unlink(missing_ok=True)
        return 0.0, False
    os.replace(tmp, dst)
    out_dur = probe_duration_ms(dst) / 1000.0
    return (out_dur if out_dur > 0 else dur_s), True


def _extract_rms_20hz(audio_path: Path) -> tuple[np.ndarray, float]:
    try:
        proc = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-i", str(audio_path),
             "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "pipe:1"],
            capture_output=True, timeout=60, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return np.zeros(0, dtype=np.float32), 0.0
    if proc.returncode != 0 or not proc.stdout:
        return np.zeros(0, dtype=np.float32), 0.0
    pcm = np.frombuffer(proc.stdout, dtype=np.float32)
    n = pcm.size // 400
    if n == 0:
        return np.zeros(0, dtype=np.float32), 0.0
    rms = np.sqrt(np.mean(pcm[: n * 400].reshape(n, 400) ** 2, axis=1) + 1e-12)
    return rms, float(np.median(rms))


def detect_crescendos(audio_path: Path) -> list[dict]:
    """Detect up to 8 strongest sustained swells (>=1.35x median RMS, >=2.5s)."""
    rms, med = _extract_rms_20hz(audio_path)
    if rms.size < 50 or med <= 1e-7:
        return []
    active = rms >= (1.35 * med)
    spans: list[list[int]] = []
    i = 0
    while i < active.size:
        if not active[i]:
            i += 1
            continue
        s = i
        while i < active.size and active[i]:
            i += 1
        if spans and (s - spans[-1][1]) < 16:
            spans[-1][1] = i
        else:
            spans.append([s, i])
    swells = [
        {"startMs": s * 50, "peakMs": (s + int(np.argmax(rms[s:e]))) * 50,
         "endMs": e * 50, "energy": round(float(np.mean(rms[s:e])) / med, 3)}
        for s, e in spans if (e - s) >= 50
    ]
    swells.sort(key=lambda x: x["energy"], reverse=True)
    return sorted(swells[:8], key=lambda x: x["startMs"])


def _tag_subs(subs: list[dict], crescendos: list[dict], rms: np.ndarray, med: float) -> list[dict]:
    out: list[dict] = []
    for sub in subs:
        s_ms, e_ms = int(sub["startMs"]), int(sub["endMs"])
        if any(s_ms < c["endMs"] and e_ms > c["startMs"] for c in crescendos):
            kind = "climax"
        elif rms.size > 0 and med > 1e-7:
            i0 = max(0, min(rms.size - 1, s_ms // 50))
            i1 = max(i0 + 1, min(rms.size, (e_ms + 49) // 50))
            kind = "whisper" if float(np.mean(rms[i0:i1])) < 0.8 * med else "speech"
        else:
            kind = "speech"
        out.append({**sub, "intensity": kind})
    return out


def _stitch_ffmpeg(paths: list[Path], durs: list[float], xfade: float, song_dir: Path) -> tuple[Path, Path]:
    video_out, audio_out = song_dir / "video.mp4", song_dir / "audio.ogg"
    cmd = ["ffmpeg", "-nostdin", "-y"]
    for p in paths:
        cmd += ["-i", str(p)]
    if len(paths) == 1:
        v_map, a_map = "0:v", "0:a"
    else:
        parts, v_map, a_map, cum = [], "[0:v]", "[0:a]", durs[0]
        for i in range(1, len(paths)):
            off = max(0.0, cum - xfade)
            parts.append(f"{v_map}[{i}:v]xfade=transition=fade:duration={xfade:.3f}:offset={off:.3f}[v{i}]")
            parts.append(f"{a_map}[{i}:a]acrossfade=d={xfade:.3f}:c1=tri:c2=tri[a{i}]")
            v_map, a_map, cum = f"[v{i}]", f"[a{i}]", cum + durs[i] - xfade
        cmd += ["-filter_complex", ";".join(parts)]
    cmd += [
        "-map", v_map, "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-g", "30", "-keyint_min", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video_out),
        "-map", a_map, "-vn", "-c:a", "libvorbis", "-b:a", "192k", "-ar", "44100", "-ac", "2", str(audio_out),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300, check=False)
    if proc.returncode != 0 or not video_out.exists() or not audio_out.exists():
        raise RuntimeError(f"ffmpeg stitch failed: {proc.stderr[-300:]}")
    return video_out, audio_out


def stitch_clips_to_journey(clips: list[dict], song_dir: Path, crossfade_s: float = 0.60) -> dict:
    """Normalize, crossfade-stitch clips, extract cover/crescendos, align chapters & subtitles."""
    if not clips:
        raise ValueError("At least one clip is required to stitch a journey.")
    song_dir.mkdir(parents=True, exist_ok=True)
    norm_dir = CLIPS_DIR / "_norm"
    norm_dir.mkdir(parents=True, exist_ok=True)
    norm_paths, durs, valid = [], [], []
    for clip in clips:
        np_path = norm_dir / f"{_safe_clip_id(str(clip['id']))}.mp4"
        if np_path.exists() and np_path.stat().st_size > 4096:
            dur_s = probe_duration_ms(np_path) / 1000.0
            ok = dur_s > 0.05
        else:
            dur_s, ok = normalize_clip_for_stitch(Path(clip["path"]), np_path)
        if ok:
            norm_paths.append(np_path)
            durs.append(dur_s)
            valid.append(clip)
    if not norm_paths:
        raise RuntimeError("No clips could be normalized for stitching.")

    xfade = 0.0 if len(norm_paths) == 1 else min(crossfade_s, min(durs) * 0.25)
    video_out, audio_out = _stitch_ffmpeg(norm_paths, durs, xfade, song_dir)
    total_ms = probe_duration_ms(audio_out)
    seek_s = max(0.0, max(total_ms / 1000.0, sum(durs)) * 0.35)
    subprocess.run(
        ["ffmpeg", "-nostdin", "-y", "-ss", f"{seek_s:.2f}", "-i", str(video_out),
         "-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=increase,crop=640:640",
         "-q:v", "3", str(song_dir / "cover.jpg")],
        capture_output=True, timeout=25, check=False,
    )
    chapters, raw_subs, cursor = [], [], 0.0
    for idx, (clip, dur_s) in enumerate(zip(valid, durs)):
        s_ms, e_ms = int(round(cursor * 1000.0)), int(round((cursor + dur_s) * 1000.0))
        chapters.append({"index": idx, "title": str(clip.get("title") or f"Chapter {idx + 1}"),
                         "creator": str(clip.get("creator") or ""), "startMs": s_ms, "endMs": e_ms,
                         "quote": str(clip.get("quote") or "")})
        for seg in clip.get("segments") or []:
            txt = str(seg.get("text") or "").strip()
            if txt:
                a = s_ms + max(0, int(round(float(seg.get("start") or 0.0) * 1000.0)))
                b = s_ms + max(0, int(round(float(seg.get("end") or 0.0) * 1000.0)))
                raw_subs.append({"startMs": a, "endMs": max(a + 100, b), "text": txt})
        cursor += dur_s - xfade
    crescendos = detect_crescendos(audio_out)
    rms, med = _extract_rms_20hz(audio_out)
    return {"durationMs": total_ms, "chapters": chapters,
            "subtitles": _tag_subs(raw_subs, crescendos, rms, med),
            "crescendos": crescendos, "clipCount": len(valid)}


def transcribe_clip_whisperx(clip_path: Path) -> list[dict]:
    """Transcribe speech segments via faster_whisper in whisperx env; [] on failure."""
    if not WHISPERX_PYTHON.exists() or not clip_path.exists():
        return []
    script = (
        "import json,sys;from faster_whisper import WhisperModel;"
        "m=WhisperModel('base',device='cpu',compute_type='int8');"
        "s,_=m.transcribe(sys.argv[1],vad_filter=True);"
        "print(json.dumps([{'start':round(x.start,3),'end':round(x.end,3),'text':x.text.strip()} "
        "for x in s if x.text.strip()]))"
    )
    try:
        proc = subprocess.run([str(WHISPERX_PYTHON), "-c", script, str(clip_path)],
                              capture_output=True, text=True, timeout=180, check=False)
        data = json.loads(proc.stdout.strip().splitlines()[-1]) if proc.returncode == 0 and proc.stdout.strip() else []
        return data if isinstance(data, list) else []
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError, IndexError):
        return []
