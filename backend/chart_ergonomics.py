"""Ergonomic 4K Mania chart post-processor preserving musical phrasing."""

from __future__ import annotations

import math
import shutil
from collections import deque
from dataclasses import dataclass
from pathlib import Path

from .map_qa import _mania_col_center, _mania_col_index, _parse_sections

BACKUP_ROOT = Path.home() / "Work" / "scratch" / "keyfall-pre-ergonomics-osu"


@dataclass(frozen=True)
class ManiaProfile:
    max_chord: int
    accent_3_gap_ms: int | None
    min_jack_gap_ms: int
    max_nps: int
    max_ln_ratio: float
    od: str
    hp: str


PROFILES: dict[str, ManiaProfile] = {
    "normal": ManiaProfile(2, None, 170, 8, 0.20, "6", "4.5"),
    "hard": ManiaProfile(2, 1600, 135, 12, 0.28, "7", "5"),
    "expert": ManiaProfile(3, 0, 95, 16, 0.35, "8", "5.5"),
}


@dataclass
class _Note:
    t_ms: int
    col: int
    end_ms: int
    is_ln: bool
    hit_sound: str
    extras: str


def _resolve_profile(tier: str) -> ManiaProfile:
    low = (tier or "hard").strip().lower()
    if "normal" in low or "easy" in low:
        return PROFILES["normal"]
    if "expert" in low or "insane" in low:
        return PROFILES["expert"]
    return PROFILES["hard"]


def _parse_mania_notes(lines: list[str], key_count: int) -> list[_Note]:
    notes: list[_Note] = []
    for raw in lines:
        s = raw.strip()
        if not s:
            continue
        parts = s.split(",")
        if len(parts) < 5:
            continue
        try:
            x = float(parts[0])
            t_ms = int(round(float(parts[2])))
            t_flags = int(parts[3])
            hit_sound = parts[4]
        except ValueError:
            continue
        if not math.isfinite(x) or t_ms < 0:
            continue
        col = _mania_col_index(x, key_count)
        is_ln = bool(t_flags & 128)
        end_ms = 0
        extras = parts[5] if len(parts) >= 6 else "0:0:0:0:"
        if is_ln:
            try:
                end_ms = int(round(float(extras.split(":", 1)[0])))
            except ValueError:
                end_ms = t_ms
            if end_ms <= t_ms + 40:
                is_ln = False
                end_ms = 0
                extras = "0:0:0:0:"
        notes.append(_Note(t_ms, col, end_ms, is_ln, hit_sound, extras))
    notes.sort(key=lambda n: (n.t_ms, n.col))
    return notes


def _cap_ln_ratio(notes: list[_Note], max_ratio: float) -> None:
    if not notes:
        return
    ln_indices = [i for i, n in enumerate(notes) if n.is_ln]
    max_lns = int(math.floor(len(notes) * max_ratio))
    if len(ln_indices) <= max_lns:
        return
    # Convert shortest LNs first so long sustained anchors remain intact.
    ln_indices.sort(key=lambda i: (notes[i].end_ms - notes[i].t_ms, notes[i].t_ms))
    for idx in ln_indices[: len(ln_indices) - max_lns]:
        notes[idx].is_ln = False
        notes[idx].end_ms = 0
        notes[idx].extras = "0:0:0:0:"


def _cap_chords(notes: list[_Note], profile: ManiaProfile) -> list[_Note]:
    out: list[_Note] = []
    last_triple_ms = -100_000
    i = 0
    while i < len(notes):
        t = notes[i].t_ms
        j = i
        while j < len(notes) and notes[j].t_ms == t:
            j += 1
        # Deduplicate identical lanes at the same timestamp (keep LN over tap).
        by_col: dict[int, _Note] = {}
        for n in notes[i:j]:
            prev = by_col.get(n.col)
            if prev is None or (n.is_ln and not prev.is_ln):
                by_col[n.col] = n
        group = sorted(by_col.values(), key=lambda n: n.col)
        limit = profile.max_chord
        if (
            profile.accent_3_gap_ms is not None
            and len(group) >= 3
            and (t - last_triple_ms) >= profile.accent_3_gap_ms
        ):
            limit = 3
            last_triple_ms = t
        if len(group) > limit:
            # Prefer outer-to-inner spread with LNs kept when tied.
            if limit == 2:
                group = [group[0], group[-1]]
            else:
                group = group[:limit]
        out.extend(group)
        i = j
    return out


def _cap_density_and_jacks(notes: list[_Note], key_count: int, profile: ManiaProfile) -> list[_Note]:
    last_start = [-100_000] * key_count
    last_end = [-100_000] * key_count
    window: deque[int] = deque()
    kept: list[_Note] = []
    i = 0
    while i < len(notes):
        t = notes[i].t_ms
        j = i
        while j < len(notes) and notes[j].t_ms == t:
            j += 1
        while window and t - window[0] >= 1000:
            window.popleft()
        budget = max(0, profile.max_nps - len(window))
        if budget == 0:
            i = j
            continue

        used_cols: set[int] = set()
        group = sorted(notes[i:j], key=lambda n: (0 if n.is_ln else 1, n.col))
        placed: list[_Note] = []
        for n in group:
            if len(placed) >= budget:
                break
            chosen: int | None = None
            candidates = [n.col] + sorted(
                (c for c in range(key_count) if c != n.col),
                key=lambda c: (last_start[c], abs(c - n.col)),
            )
            for c in candidates:
                if c in used_cols:
                    continue
                if t - last_start[c] < profile.min_jack_gap_ms:
                    continue
                if t <= last_end[c] + 25:
                    continue
                chosen = c
                break
            if chosen is None:
                continue
            used_cols.add(chosen)
            placed.append(_Note(t, chosen, n.end_ms, n.is_ln, n.hit_sound, n.extras))
            last_start[chosen] = t
            last_end[chosen] = n.end_ms if n.is_ln else t
            window.append(t)

        placed.sort(key=lambda n: n.col)
        kept.extend(placed)
        i = j
    return kept


def _update_difficulty_lines(lines: list[str], profile: ManiaProfile) -> list[str]:
    has_od = False
    has_hp = False
    out: list[str] = []
    for raw in lines:
        s = raw.strip()
        if s.startswith("OverallDifficulty:"):
            out.append(f"OverallDifficulty:{profile.od}")
            has_od = True
        elif s.startswith("HPDrainRate:"):
            out.append(f"HPDrainRate:{profile.hp}")
            has_hp = True
        else:
            out.append(raw)
    if not has_od:
        out.append(f"OverallDifficulty:{profile.od}")
    if not has_hp:
        out.append(f"HPDrainRate:{profile.hp}")
    return out


def _format_notes(notes: list[_Note], key_count: int) -> list[str]:
    lines: list[str] = []
    for n in notes:
        x = _mania_col_center(n.col, key_count)
        if n.is_ln and n.end_ms > n.t_ms:
            parts = n.extras.split(":")
            parts[0] = str(n.end_ms)
            if len(parts) < 5:
                parts = [str(n.end_ms), "0", "0", "0", "0", ""]
            lines.append(f"{x},192,{n.t_ms},128,{n.hit_sound},{':'.join(parts)}")
        else:
            lines.append(f"{x},192,{n.t_ms},1,{n.hit_sound},0:0:0:0:")
    return lines


def polish_mania_chart(osu_text: str, tier: str) -> str:
    """Enforce playable 4K Mania ergonomics while preserving timing & phrasing."""
    sections, mode_int, key_count = _parse_sections(osu_text)
    if mode_int != 3 or key_count < 2:
        return osu_text

    profile = _resolve_profile(tier)
    out_lines: list[str] = []
    for name, lines in sections:
        if name == "__header__":
            out_lines.extend(lines)
            continue
        out_lines.append(name)
        if name == "[Difficulty]":
            out_lines.extend(_update_difficulty_lines(lines, profile))
        elif name == "[HitObjects]":
            notes = _parse_mania_notes(lines, key_count)
            _cap_ln_ratio(notes, profile.max_ln_ratio)
            notes = _cap_chords(notes, profile)
            notes = _cap_density_and_jacks(notes, key_count, profile)
            _cap_ln_ratio(notes, profile.max_ln_ratio)
            out_lines.extend(_format_notes(notes, key_count))
        else:
            out_lines.extend(lines)
    return "\n".join(out_lines).rstrip() + "\n"


def backup_and_polish_song(song_dir: Path, meta: dict) -> dict | None:
    """Backup original mania .osu files once, polish, and re-rate via map_qa."""
    from .map_qa import validate_and_repair

    song_id = str(meta.get("id") or song_dir.name)
    backup_dir = BACKUP_ROOT / song_id
    changed = False
    new_diffs: list[dict] = []
    for raw_d in meta.get("difficulties") or []:
        entry = dict(raw_d)
        osu_name = entry.get("file") or f"{entry['id']}.osu"
        osu_path = song_dir / osu_name
        if entry.get("mode") == "mania" and osu_path.exists():
            backup_dir.mkdir(parents=True, exist_ok=True)
            backup_file = backup_dir / osu_name
            if not backup_file.exists():
                shutil.copy2(osu_path, backup_file)
            original = osu_path.read_text(encoding="utf-8", errors="replace")
            tier = str(entry.get("name") or entry.get("id") or "Hard")
            polished = polish_mania_chart(original, tier)
            qa = validate_and_repair(polished, auto_repair=True)
            if qa.valid and qa.object_count > 0:
                osu_path.write_text(qa.osu_text, encoding="utf-8")
                entry["stars"] = qa.stars
                entry["objectCount"] = qa.object_count
                entry["lnCount"] = qa.ln_count
                changed = True
        new_diffs.append(entry)
    if not changed and not any(d.get("mode") == "mania" for d in new_diffs):
        return None
    meta["difficulties"] = new_diffs
    meta["ergonomicV1"] = True
    return meta
