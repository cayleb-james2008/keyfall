"""Synthesize 3 original CC0 starter songs (45-56s, -14 LUFS) + verified beatmaps."""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from PIL import Image, ImageDraw

from . import config
from .map_qa import validate_and_repair
from .mapper_musical import generate_mania_dsp, generate_std_dsp
from .timing_analyzer import TimingAnalysis

SR = 44100


def _midi_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def _kick(t: np.ndarray, punch: float = 135.0) -> np.ndarray:
    env = np.exp(-t * 14.0)
    freq = 46.0 + punch * np.exp(-t * 28.0)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    return np.sin(phase) * env


def _snare(t: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    noise = rng.standard_normal(len(t)) * np.exp(-t * 22.0)
    body = np.sin(2.0 * np.pi * 195.0 * t) * np.exp(-t * 30.0)
    return 0.55 * noise + 0.45 * body


def _hat(t: np.ndarray, rng: np.random.Generator, decay: float = 55.0) -> np.ndarray:
    raw = rng.standard_normal(len(t))
    # Simple high-pass via first difference.
    hp = np.diff(raw, prepend=0.0)
    return hp * np.exp(-t * decay) * 0.28


def _synth_track(bpm: float, duration_s: float, style: str, seed: int) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    n = int(duration_s * SR)
    left = np.zeros(n, dtype=np.float32)
    right = np.zeros(n, dtype=np.float32)
    beat_s = 60.0 / bpm
    step_s = beat_s / 4.0
    total_steps = int(duration_s / step_s)

    if style == "synthwave":
        chords = [(45, 52, 57, 60), (41, 48, 53, 57), (48, 55, 60, 64), (43, 50, 55, 59)]
        lead_seq = [69, 72, 76, 74, 72, 71, 69, 64]
    elif style == "dnb":
        chords = [(43, 50, 55, 58), (39, 46, 51, 55), (46, 53, 58, 62), (41, 48, 53, 57)]
        lead_seq = [67, 70, 74, 77, 74, 72, 70, 65]
    else:  # future-bass
        chords = [(48, 55, 60, 64, 67), (45, 52, 57, 60, 64), (41, 48, 53, 57, 60), (43, 50, 55, 59, 62)]
        lead_seq = [72, 76, 79, 81, 79, 76, 74, 72]

    kick_w = _kick(np.arange(int(0.32 * SR)) / SR)
    snare_w = _snare(np.arange(int(0.22 * SR)) / SR, rng)
    hat_w = _hat(np.arange(int(0.08 * SR)) / SR, rng)

    def add_mono(buf_l: np.ndarray, buf_r: np.ndarray, start: int, sig: np.ndarray, pan: float = 0.0, gain: float = 1.0) -> None:
        end = min(n, start + len(sig))
        if end <= start:
            return
        seg = sig[: end - start] * gain
        buf_l[start:end] += seg * math.sqrt(0.5 * (1.0 - pan))
        buf_r[start:end] += seg * math.sqrt(0.5 * (1.0 + pan))

    for step in range(total_steps):
        bar = step // 16
        in_bar = step % 16
        start = int(step * step_s * SR)
        chord = chords[bar % len(chords)]
        intensity = 0.65 if bar < 4 else (1.0 if bar < 20 else 0.72)

        # Drums
        if style == "synthwave":
            if in_bar in {0, 4, 8, 12}:
                add_mono(left, right, start, kick_w, 0.0, 0.72 * intensity)
            if in_bar in {4, 12}:
                add_mono(left, right, start, snare_w, 0.0, 0.42 * intensity)
            if in_bar % 2 == 0:
                add_mono(left, right, start, hat_w, 0.15 if in_bar % 4 == 0 else -0.15, 0.35 * intensity)
        elif style == "dnb":
            if in_bar in {0, 10}:
                add_mono(left, right, start, kick_w, 0.0, 0.78 * intensity)
            if in_bar in {4, 12}:
                add_mono(left, right, start, snare_w, 0.0, 0.56 * intensity)
            add_mono(left, right, start, hat_w, 0.25 if in_bar % 2 == 0 else -0.25, 0.30 * intensity)
        else:  # future-bass
            if in_bar in {0, 6, 11}:
                add_mono(left, right, start, kick_w, 0.0, 0.74 * intensity)
            if in_bar in {8}:
                add_mono(left, right, start, snare_w, 0.0, 0.48 * intensity)
            if in_bar % 2 == 1:
                add_mono(left, right, start, hat_w, -0.2, 0.34 * intensity)

        # Driving bassline
        if in_bar % 2 == 0:
            dur = int(step_s * 1.75 * SR)
            tb = np.arange(dur) / SR
            f0 = _midi_hz(chord[0])
            saw = 2.0 * ((tb * f0) % 1.0) - 1.0
            bass = (0.6 * np.sin(2.0 * np.pi * f0 * tb) + 0.4 * saw) * np.exp(-tb * 5.2)
            add_mono(left, right, start, bass, 0.0, 0.28 * intensity)

        # Warm supersaw pad chord stab
        if (style == "future-bass" and in_bar in {0, 4, 10}) or in_bar == 0:
            dur = int(beat_s * (1.2 if style == "future-bass" else 3.8) * SR)
            tp = np.arange(dur) / SR
            env = (1.0 - np.exp(-tp * 18.0)) * np.exp(-tp * (2.6 if style == "future-bass" else 0.7))
            pad = np.zeros(dur, dtype=np.float32)
            for m in chord[1:]:
                f = _midi_hz(m)
                pad += np.sin(2.0 * np.pi * f * tp) * 0.24
                pad += np.sin(2.0 * np.pi * (f * 1.004) * tp) * 0.14
            add_mono(left, right, start, pad * env, -0.18 if bar % 2 == 0 else 0.18, 0.26 * intensity)

        # Arpeggiated melodic lead
        if bar >= 2 and (in_bar % 2 == 0 or style == "dnb"):
            note_m = lead_seq[(step + bar) % len(lead_seq)] + (12 if bar >= 10 and bar < 18 else 0)
            dur = int(step_s * 1.45 * SR)
            tl = np.arange(dur) / SR
            fl = _midi_hz(note_m)
            lead = (np.sin(2.0 * np.pi * fl * tl) + 0.35 * np.sin(4.0 * np.pi * fl * tl)) * np.exp(-tl * 8.0)
            add_mono(left, right, start, lead, 0.30 if step % 2 == 0 else -0.30, 0.16 * intensity)

    stereo = np.stack([left, right], axis=1)
    # Soft limit + normalize near -14 LUFS equivalent RMS (~0.19).
    peak = float(np.max(np.abs(stereo))) or 1.0
    stereo = np.tanh(stereo / max(peak, 0.8) * 1.25) * 0.85
    rms = float(np.sqrt(np.mean(stereo ** 2))) or 1.0
    stereo *= min(0.92 / (float(np.max(np.abs(stereo))) or 1.0), 0.19 / rms)
    return stereo[:, 0], stereo[:, 1]


def _render_cover(dst: Path, colors: tuple[tuple[int, int, int], tuple[int, int, int]], motif: int) -> None:
    img = Image.new("RGB", (640, 640), (10, 12, 18))
    draw = ImageDraw.Draw(img)
    c1, c2 = colors
    for y in range(640):
        t = y / 639.0
        r = int(10 * (1 - t) + c1[0] * 0.28 * t)
        g = int(12 * (1 - t) + c1[1] * 0.28 * t)
        b = int(18 * (1 - t) + c2[2] * 0.34 * t)
        draw.line([(0, y), (640, y)], fill=(r, g, b))
    if motif == 0:  # Synthwave horizon
        draw.ellipse((150, 130, 490, 470), fill=c2, outline=c1, width=6)
        for y in range(360, 640, 26):
            draw.line([(0, y), (640, y)], fill=(12, 14, 22), width=6)
        draw.rectangle((48, 520, 592, 526), fill=c1)
    elif motif == 1:  # DnB precision bars
        for i in range(10):
            x = 70 + i * 52
            h = 140 + ((i * 87) % 280)
            draw.rounded_rectangle((x, 480 - h, x + 32, 480), radius=6, fill=c1 if i % 2 == 0 else c2)
    else:  # Future Bass prism rings
        for rad in (230, 180, 130, 80):
            draw.ellipse((320 - rad, 320 - rad, 320 + rad, 320 + rad), outline=c1 if rad % 100 == 30 else c2, width=5)
    img.save(dst, format="JPEG", quality=92)


def generate_starter_songs(out_dir: Path | None = None) -> dict:
    root = (out_dir or config.STARTER_SONGS_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)

    specs = [
        ("neon-horizon", "Neon Horizon", "Keyfall Audio", 128.0, 48.0, "synthwave", 101, ((56, 189, 248), (245, 158, 11)), 0),
        ("velocity-protocol", "Velocity Protocol", "Keyfall Audio", 174.0, 46.0, "dnb", 202, ((52, 211, 153), (56, 189, 248)), 1),
        ("midnight-kinetix", "Midnight Kinetix", "Keyfall Audio", 145.0, 50.0, "future-bass", 303, ((245, 158, 11), (244, 114, 182)), 2),
    ]

    songs_manifest: list[dict] = []
    for song_id, title, artist, bpm, dur_s, style, seed, colors, motif in specs:
        song_dir = root / song_id
        song_dir.mkdir(parents=True, exist_ok=True)
        wav_tmp = song_dir / "_tmp.wav"
        ogg_out = song_dir / "audio.ogg"
        cover_out = song_dir / "cover.jpg"

        l, r = _synth_track(bpm, dur_s, style, seed)
        sf.write(str(wav_tmp), np.stack([l, r], axis=1), SR, subtype="PCM_16")
        subprocess.run(
            ["ffmpeg", "-nostdin", "-y", "-i", str(wav_tmp), "-c:a", "libvorbis", "-b:a", "192k", str(ogg_out)],
            check=True, capture_output=True, timeout=60,
        )
        wav_tmp.unlink(missing_ok=True)
        _render_cover(cover_out, colors, motif)

        beat_step = 60.0 / bpm
        beats = [round(i * beat_step, 4) for i in range(int(dur_s / beat_step))]
        timing = TimingAnalysis(
            bpm=bpm, offset_ms=0.0, duration_ms=int(dur_s * 1000),
            beat_times=beats, downbeat_times=beats[::4],
            energy_curve=[round(0.45 + 0.5 * math.sin(i / 63.0 * math.pi), 3) for i in range(64)],
            preview_time_ms=int(dur_s * 300),
            engine="synth-grid",
        )

        diffs: list[dict] = []
        for mode, diff_names in (("mania", ("Normal", "Hard", "Expert")), ("standard", ("Normal", "Hard"))):
            for d_name in diff_names:
                gen = (
                    generate_mania_dsp(ogg_out, title, artist, d_name, timing=timing)
                    if mode == "mania"
                    else generate_std_dsp(ogg_out, title, artist, d_name, timing=timing)
                )
                qa = validate_and_repair(gen.osu_text, auto_repair=True)
                if not qa.valid:
                    raise RuntimeError(f"Starter map QA failed: {song_id} {mode} {d_name}: {qa.issues}")
                diff_id = f"{mode}-{d_name.lower()}"
                fname = f"{diff_id}.osu"
                (song_dir / fname).write_text(qa.osu_text, encoding="utf-8")
                diffs.append({
                    "id": diff_id,
                    "name": f"{'4K' if mode == 'mania' else 'Std'} {d_name}",
                    "mode": mode,
                    "stars": qa.stars,
                    "objectCount": qa.object_count,
                    "lnCount": qa.ln_count,
                    "beatmapUrl": f"/starter-songs/{song_id}/{fname}",
                    "engine": "musical-dsp",
                })

        songs_manifest.append({
            "id": song_id,
            "title": title,
            "artist": artist,
            "bpm": bpm,
            "durationMs": int(dur_s * 1000),
            "previewTimeMs": timing.preview_time_ms,
            "energyCurve": timing.energy_curve,
            "source": "starter",
            "engine": "musical-dsp",
            "audioUrl": f"/starter-songs/{song_id}/audio.ogg",
            "coverUrl": f"/starter-songs/{song_id}/cover.jpg",
            "difficulties": diffs,
        })

    manifest = {"version": 1, "license": "CC0-1.0", "songs": songs_manifest}
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    result = generate_starter_songs()
    print(f"Generated {len(result['songs'])} starter songs.")
