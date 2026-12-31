"""Persistent in-process Mapperatorinator-v32 (gamemode=3) 4K Mania engine."""

from __future__ import annotations

import fcntl
import logging
import os
import shutil
import sys
import tempfile
import threading
import time
import warnings
from pathlib import Path

from . import config
from .mapper_dsp_common import osu_header
from .timing_analyzer import TimingAnalysis

warnings.filterwarnings("ignore", message=".*bgemm_internal_cublaslt.*")
logger = logging.getLogger(__name__)
_MAPP_LOGGER = logging.getLogger("keyfall.mapper_v32")

MELODIC_DESCRIPTORS = [
    "style/clean",
    "expression/repetition",
    "tech/flow",
    "style/mixed rice",
    "style/vocal",
]

_MODEL_LOCK = threading.Lock()
_CACHED: dict[str, object] = {}


def compute_target_star(timing: TimingAnalysis) -> float:
    """Adaptive playable star rating target scaled to song tempo."""
    bpm = float(timing.bpm or 120.0)
    if bpm < 98.0:
        return 2.30
    if bpm <= 142.0:
        return 2.45
    return 2.65


def is_v32_available() -> bool:
    """Return True when Mapperatorinator and CUDA/ROCm are usable."""
    if not (config.MAPPERATORINATOR_DIR / "inference.py").exists():
        return False
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def _patch_mania_metadata(
    osu_text: str,
    title: str,
    artist: str,
    version: str = "Signature 4K",
    audio_file: str = "audio.ogg",
    cover_file: str = "cover.jpg",
) -> str:
    """Normalize audio/cover refs and Signature 4K fair playability headers."""
    out: list[str] = []
    section = ""
    has_bg = False
    for line in osu_text.splitlines():
        s = line.strip()
        if s.startswith("[") and s.endswith("]"):
            if section == "[Events]" and not has_bg:
                out.append(f'0,0,"{cover_file}",0,0')
                has_bg = True
            section = s
            out.append(line)
            continue
        if s.startswith("AudioFilename:"):
            out.append(f"AudioFilename: {audio_file}")
        elif section == "[Metadata]" and s.startswith("Title:"):
            out.append(f"Title:{title}")
        elif section == "[Metadata]" and s.startswith("TitleUnicode:"):
            out.append(f"TitleUnicode:{title}")
        elif section == "[Metadata]" and s.startswith("Artist:"):
            out.append(f"Artist:{artist}")
        elif section == "[Metadata]" and s.startswith("ArtistUnicode:"):
            out.append(f"ArtistUnicode:{artist}")
        elif section == "[Metadata]" and s.startswith("Creator:"):
            out.append("Creator:Keyfall AI")
        elif section == "[Metadata]" and s.startswith("Version:"):
            out.append(f"Version:{version}")
        elif section == "[Difficulty]" and s.startswith("HPDrainRate:"):
            out.append("HPDrainRate:4.5")
        elif section == "[Difficulty]" and s.startswith("CircleSize:"):
            out.append("CircleSize:4")
        elif section == "[Difficulty]" and s.startswith("OverallDifficulty:"):
            out.append("OverallDifficulty:6.5")
        elif section == "[Difficulty]" and s.startswith("ApproachRate:"):
            out.append("ApproachRate:5")
        elif section == "[Events]" and s.startswith("0,0,"):
            out.append(f'0,0,"{cover_file}",0,0')
            has_bg = True
        else:
            out.append(line)
    if section == "[Events]" and not has_bg:
        out.append(f'0,0,"{cover_file}",0,0')
    return "\n".join(out).rstrip() + "\n"


def _load_v32_singleton():
    if "model" in _CACHED:
        return _CACHED["model"], _CACHED["tokenizer"], _CACHED["cfg"], _CACHED["inf"], _CACHED["label"]

    mapp_dir = config.MAPPERATORINATOR_DIR.resolve()
    if str(mapp_dir) not in sys.path:
        sys.path.insert(0, str(mapp_dir))
    os.environ["TOKENIZERS_PARALLELISM"] = "false"

    from hydra import compose, initialize_config_dir
    from hydra.core.global_hydra import GlobalHydra
    from omegaconf import OmegaConf

    prev_cwd = Path.cwd()
    os.chdir(str(mapp_dir))
    try:
        import inference as mapp_inf

        last_err: Exception | None = None
        for cfg_name, label in (("v32", "Mapperatorinator v32 (4K)"), ("v32-mini", "Mapperatorinator v32-mini (4K)")):
            try:
                if GlobalHydra.instance().is_initialized():
                    GlobalHydra.instance().clear()
                with initialize_config_dir(version_base="1.1", config_dir=str(mapp_dir / "configs" / "inference")):
                    cfg = compose(
                        config_name=cfg_name,
                        overrides=[
                            "device=cuda",
                            "precision=bf16",
                            "fast_decoder_loop=true",
                            "super_timing_fast_loop=true",
                            "gamemode=3",
                            "keycount=4",
                            "difficulty=2.45",
                            "year=2024",
                            "hold_note_ratio=0.14",
                            "scroll_speed_ratio=0.0",
                            "in_context=[TIMING]",
                            "output_type=[MAP]",
                            "cfg_scale=1.0",
                            "mania_column_temperature=0.65",
                            "mania_constraints=true",
                            "mania_cleanup=true",
                            "resnap_events=true",
                            "generate_positions=false",
                            "export_osz=false",
                            f"descriptors={MELODIC_DESCRIPTORS}",
                            "seed=42",
                        ],
                    )
                args_base = OmegaConf.to_object(cfg)
                mapp_inf.compile_device_and_seed(args_base, verbose=False)
                mapp_inf.setup_inference_environment(args_base.seed)
                t0 = time.monotonic()
                model, tokenizer = mapp_inf.load_model_with_server(
                    args_base.model_path,
                    args_base.train,
                    args_base.device,
                    max_batch_size=args_base.max_batch_size,
                    use_server=False,
                    precision=args_base.precision,
                    attn_implementation=args_base.attn_implementation,
                    lora_path=None,
                    gamemode=3,
                    auto_select_gamemode_model=True,
                    fast_decoder_loop=args_base.fast_decoder_loop,
                )
                logger.info("Loaded %s in %.2fs", label, time.monotonic() - t0)
                _CACHED.update(model=model, tokenizer=tokenizer, cfg=cfg, inf=mapp_inf, label=label)
                return model, tokenizer, cfg, mapp_inf, label
            except Exception as exc:
                last_err = exc
                logger.warning("Failed to load %s: %s", cfg_name, exc)
        raise RuntimeError(f"Could not load Mapperatorinator v32: {last_err}")
    finally:
        os.chdir(str(prev_cwd))


def generate_v32_mania_osu(
    audio_path: Path,
    title: str,
    artist: str,
    timing: TimingAnalysis,
    target_star: float | None = None,
    hold_note_ratio: float = 0.14,
    seed: int = 42,
    descriptors: list[str] | None = None,
    version: str = "Signature 4K",
) -> tuple[str, str]:
    """Generate a 4K Mania .osu chart using cached Mapperatorinator-v32/gamemode=3.

    Returns (patched_osu_text, engine_label).
    """
    from omegaconf import OmegaConf

    config.ensure_dirs()
    star = float(target_star if target_star is not None else compute_target_star(timing))
    desc_list = list(descriptors) if descriptors is not None else list(MELODIC_DESCRIPTORS)

    with _MODEL_LOCK, open(config.LOCK_PATH, "a+", encoding="utf-8") as lock_file:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
        tmp_dir = Path(tempfile.mkdtemp(prefix="keyfall_v32_", dir=str(config.LOCK_PATH.parent)))
        prev_cwd = Path.cwd()
        try:
            model, tokenizer, cfg, mapp_inf, label = _load_v32_singleton()
            ref_osu = tmp_dir / "ref_timing.osu"
            hdr = osu_header(
                3, title, artist, version,
                timing.preview_time_ms, timing.bpm, timing.offset_ms,
                hp=4.5, cs=4.0, od=6.5, ar=5.0,
                section_timings=timing.section_timings or None,
            )
            ref_osu.write_text("\n".join(hdr) + "\n", encoding="utf-8")
            out_dir = tmp_dir / "out"
            out_dir.mkdir(parents=True, exist_ok=True)

            os.chdir(str(config.MAPPERATORINATOR_DIR.resolve()))
            a = OmegaConf.to_object(cfg)
            a.audio_path = str(Path(audio_path).resolve())
            a.beatmap_path = str(ref_osu)
            a.output_path = str(out_dir)
            a.difficulty = round(max(1.2, min(6.0, star)), 2)
            a.hold_note_ratio = round(max(0.0, min(0.5, hold_note_ratio)), 2)
            a.descriptors = desc_list
            a.seed = int(seed)
            a.title = title
            a.artist = artist
            a.version = version
            a.creator = "Keyfall AI"
            a.preview_time = int(timing.preview_time_ms)
            mapp_inf.compile_args(a, verbose=False)
            gen_cfg, bm_cfg = mapp_inf.get_config(a)
            _, res_path = mapp_inf.generate(
                a,
                audio_path=a.audio_path,
                beatmap_path=a.beatmap_path,
                output_path=a.output_path,
                generation_config=gen_cfg,
                beatmap_config=bm_cfg,
                model=model,
                tokenizer=tokenizer,
                verbose=False,
                logger=_MAPP_LOGGER,
            )
            raw_osu = Path(res_path).read_text(encoding="utf-8", errors="replace")
            return _patch_mania_metadata(raw_osu, title, artist, version=version), label
        finally:
            os.chdir(str(prev_cwd))
            shutil.rmtree(tmp_dir, ignore_errors=True)
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
