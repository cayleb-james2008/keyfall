"""Mapperatorinator neural beatmap generator serialized behind ROCm flock."""

from __future__ import annotations

import fcntl
import logging
import os
import shutil
import subprocess
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

from . import config
from .timing_analyzer import TimingAnalysis

logger = logging.getLogger(__name__)


class NeuralMapperError(RuntimeError):
    """Raised when Mapperatorinator fails on ROCm/CPU or produces no .osu output."""


@dataclass
class NeuralResult:
    osu_text: str
    engine: str
    model_cfg: str
    precision: str
    elapsed_s: float


def _hydra_str(val: str) -> str:
    clean = val.replace("\\", "\\\\").replace("'", "\\'")
    return f"'{clean}'"


def _build_command(
    audio_path: Path,
    output_dir: Path,
    model_cfg: str,
    precision: str,
    fast_decoder_loop: bool,
    device: str,
    mode: str,
    difficulty_star: float,
    title: str,
    artist: str,
    version: str,
    timing: TimingAnalysis | None = None,
    hold_note_ratio: float | None = None,
    seed: int = 42,
) -> list[str]:
    py = str(config.VENV_PYTHON if config.VENV_PYTHON.exists() else "python3")
    runner = Path(__file__).resolve().parent / "mapper_runner.py"
    cmd = [
        py,
        str(runner),
        str(config.MAPPERATORINATOR_DIR),
        "-cn", model_cfg,
        f"audio_path={_hydra_str(str(audio_path))}",
        f"output_path={_hydra_str(str(output_dir))}",
        f"device={device}",
        f"precision={precision}",
        f"fast_decoder_loop={'true' if fast_decoder_loop else 'false'}",
        f"super_timing_fast_loop={'true' if fast_decoder_loop else 'false'}",
        f"difficulty={difficulty_star:.2f}",
        f"title={_hydra_str(title)}",
        f"artist={_hydra_str(artist)}",
        f"version={_hydra_str(version)}",
        "creator='Keyfall AI'",
        "resnap_events=true",
        "export_osz=false",
        f"seed={seed}",
        "output_type=[TIMING,MAP]" if model_cfg.startswith("v32") else "output_type=[MAP]",
    ]
    if timing is not None and not model_cfg.startswith("v32"):
        cmd.append(f"bpm={int(round(timing.bpm))}")
        cmd.append(f"offset={int(round(timing.offset_ms))}")
    if timing is not None:
        cmd.append(f"preview_time={int(timing.preview_time_ms)}")
    if mode == "mania":
        cmd.extend([
            "gamemode=3",
            "keycount=4",
            "mania_constraints=true",
            "mania_cleanup=true",
            "generate_positions=false",
        ])
        if hold_note_ratio is not None:
            cmd.append(f"hold_note_ratio={hold_note_ratio:.2f}")
    else:
        cmd.extend([
            "gamemode=0",
            "generate_positions=false",
        ])
    return cmd


def _patch_audio_cover_refs(osu_text: str, audio_file: str = "audio.ogg", cover_file: str = "cover.jpg") -> str:
    out_lines: list[str] = []
    in_events = False
    has_bg = False
    for line in osu_text.splitlines():
        s = line.strip()
        if s.startswith("AudioFilename:"):
            out_lines.append(f"AudioFilename: {audio_file}")
            continue
        if s == "[Events]":
            in_events = True
            out_lines.append(line)
            continue
        if in_events and s.startswith("[") and s != "[Events]":
            if not has_bg:
                out_lines.append(f'0,0,"{cover_file}",0,0')
            in_events = False
        if in_events and s.startswith("0,0,"):
            out_lines.append(f'0,0,"{cover_file}",0,0')
            has_bg = True
            continue
        out_lines.append(line)
    if in_events and not has_bg:
        out_lines.append(f'0,0,"{cover_file}",0,0')
    return "\n".join(out_lines) + "\n"


def generate_with_mapperatorinator(
    audio_path: Path,
    mode: str,
    difficulty_star: float,
    title: str,
    artist: str,
    version: str,
    timing: TimingAnalysis | None = None,
    hold_note_ratio: float | None = None,
    seed: int = 42,
    timeout_s: int = config.NEURAL_TIMEOUT_S,
) -> NeuralResult:
    """Run Mapperatorinator subprocess under exclusive ROCm flock.

    Tries v32-mini -> v31, bf16 (fast_decoder_loop=false) -> fp32 -> cpu fallback.
    """
    if not (config.MAPPERATORINATOR_DIR / "inference.py").exists():
        raise NeuralMapperError(
            f"Mapperatorinator not found at {config.MAPPERATORINATOR_DIR}"
        )

    if mode == "mania" and timing is not None:
        try:
            from .mapper_v32_engine import generate_v32_mania_osu, is_v32_available

            if is_v32_available():
                t0 = time.monotonic()
                osu_txt, label = generate_v32_mania_osu(
                    audio_path=audio_path, title=title, artist=artist, timing=timing,
                    target_star=difficulty_star,
                    hold_note_ratio=(hold_note_ratio if hold_note_ratio is not None else 0.14),
                    seed=seed, version=version,
                )
                return NeuralResult(
                    osu_text=osu_txt, engine=label, model_cfg="v32",
                    precision="bf16", elapsed_s=round(time.monotonic() - t0, 2),
                )
        except Exception as exc:
            logger.warning("In-process v32 failed (%s); falling back to subprocess chain.", exc)

    config.ensure_dirs()
    attempts = [
        ("v32", "cuda", "bf16", True),
        ("v32-mini", "cuda", "bf16", True),
        ("v32-mini", "cuda", "fp32", False),
        ("v31", "cuda", "bf16", False),
        ("v32-mini", "cpu", "fp32", False),
    ]
    env = os.environ.copy()
    env["PYTHONPATH"] = str(config.MAPPERATORINATOR_DIR) + (
        f":{env['PYTHONPATH']}" if env.get("PYTHONPATH") else ""
    )
    env["TOKENIZERS_PARALLELISM"] = "false"

    errors: list[str] = []
    with open(config.LOCK_PATH, "a+", encoding="utf-8") as lock_file:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
        try:
            for model_cfg, device, precision, fast_loop in attempts:
                tmp_dir = Path(tempfile.mkdtemp(prefix="keyfall_map_", dir=str(config.LOCK_PATH.parent)))
                start = time.monotonic()
                try:
                    cmd = _build_command(
                        audio_path=audio_path,
                        output_dir=tmp_dir,
                        model_cfg=model_cfg,
                        precision=precision,
                        fast_decoder_loop=fast_loop,
                        device=device,
                        mode=mode,
                        difficulty_star=difficulty_star,
                        title=title,
                        artist=artist,
                        version=version,
                        timing=timing,
                        hold_note_ratio=hold_note_ratio,
                        seed=seed,
                    )
                    logger.info("Running Mapperatorinator %s (%s/%s): %s", model_cfg, device, precision, version)
                    proc = subprocess.run(
                        cmd,
                        cwd=str(config.MAPPERATORINATOR_DIR),
                        env=env,
                        stdin=subprocess.DEVNULL,
                        capture_output=True,
                        text=True,
                        timeout=timeout_s,
                        check=False,
                    )
                    elapsed = round(time.monotonic() - start, 2)
                    osu_files = sorted(tmp_dir.rglob("*.osu"))
                    if proc.returncode == 0 and osu_files:
                        raw_osu = osu_files[0].read_text(encoding="utf-8", errors="replace")
                        patched = _patch_audio_cover_refs(raw_osu)
                        return NeuralResult(
                            osu_text=patched,
                            engine=f"Mapperatorinator-{model_cfg} ({device}/{precision})",
                            model_cfg=model_cfg,
                            precision=precision,
                            elapsed_s=elapsed,
                        )
                    tail = (proc.stderr or proc.stdout)[-400:].strip()
                    errors.append(f"{model_cfg}/{device}/{precision}: rc={proc.returncode} {tail}")
                except subprocess.TimeoutExpired:
                    errors.append(f"{model_cfg}/{device}/{precision}: timeout after {timeout_s}s")
                finally:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
        finally:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)

    raise NeuralMapperError(" | ".join(errors[-3:]))
