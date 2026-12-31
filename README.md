# Keyfall

**Open-source 4K Mania and `osu!` Standard rhythm game with local AI beatmap generation, 200 FPS PixiJS gameplay, and a toggleable incremental Circuit tree.**

[Install](INSTALL.md)&nbsp;·&nbsp;[Changelog](CHANGELOG.md)&nbsp;·&nbsp;[Contributing](CONTRIBUTING.md)&nbsp;·&nbsp;[Security](SECURITY.md)&nbsp;·&nbsp;[MIT License](LICENSE)

<p align="center">
  <img src="docs/screenshots/sanctum-circuit.png" alt="Keyfall Sanctum Hex Circuit skill tree showing 12 interlocking upgrades" width="49%" />
  <img src="docs/screenshots/gameplay-4k.png" alt="Keyfall Song Select with live 4K highway preview, Mapperatorinator v32 badge, and NPS scrubber" width="49%" />
</p>

## Install

Send this repository to your coding agent:

```text
Install Keyfall from https://github.com/cayleb-james2008/keyfall following INSTALL.md
```

Or run it directly from your terminal:

```bash
git clone https://github.com/cayleb-james2008/keyfall.git
cd keyfall
pnpm install
./play
```

`./play` starts the local FastAPI backend on `http://127.0.0.1:18740` and the Vite UI on `http://127.0.0.1:18741`.

<details>
<summary>Optional local GPU AI backend (Mapperatorinator v32 + beat_this + HDemucs)</summary>

```bash
bash backend/setup_ai.sh
```

Installs the Python venv and `Mapperatorinator` into `~/.local/share/keyfall/` (override with `KEYFALL_DATA_ROOT`). Works on CPU too using the built-in Pitch-Contour Piano 4K mapper.

</details>

<details>
<summary>Uninstall</summary>

```bash
rm -rf ~/.local/share/keyfall/app ~/.local/share/keyfall/venv ~/.local/share/keyfall/vendor
```

Your mapped songs in `~/.local/share/keyfall/library` stay untouched unless you delete that folder.

</details>

## What's Inside

- **4K Mania & `osu!` Standard**: Downscroll 4K (`D F J K` default, OD-scaled timing windows, long notes, SV timelines, mods) and 512×384 Standard (circles, sliders, spinners, `W`/`E` + mouse/tablet).
- **AI Map Studio**: Paste a YouTube, SoundCloud, Instagram, or TikTok link, upload audio, or import `.osz` archives. Uses **Mapperatorinator v32** (`gamemode=3`) locked to calibrated `beat_this` timing, with per-chapter loudness-normalized stitching for multi-chapter Edit Journeys and a CQT **Pitch-Contour Piano 4K** fallback for speech/ambient chapters or CPU mode.
- **Playability Quality Gates**: Every generated chart runs through deterministic checks for beat/triplet sync, zero micro-flams (`< 75ms`), chord caps, lane balance, and concurrent LN limits.
- **Toggleable Circuit & Rival Duels**: Spend Pulse across a 12-node hex Circuit tree, slot Phantom Decks, and battle Rivals in 1v1 split-stage duels. Turn Circuit Mode off anytime to play Keyfall as a pure rhythm game.
- **4K Chart Builder & Skin Forge**: Build custom beatmaps with live `rosu-pp-py` star and anti-cheese integrity scoring plus a 90% clear-to-activate gate. Includes 12 Diamond and Circle skins, 5 bespoke sprite packs ([public/skins/ASSETS.md](public/skins/ASSETS.md)), and reference-based skin generation.
- **200 FPS Rendering**: O(1)-cursor simulation (`0.0016 ms/tick` on 5,000-note charts), PixiJS v8 sprite pools, BitmapFonts, and `AudioContext.currentTime` clock sync with a 120 BPM offset wizard.

## Controls

- **4K Mania**: `D` `F` `J` `K` · `F3`/`F4` scroll speed · `-`/`=` offset · `~` quick retry · `ESC` pause
- **Standard**: Mouse/tablet aim + `W`/`E` (or mouse buttons) · `ESC` pause
- **Song Select**: `↑`/`↓` browse · `/` search · `F2` random · `Enter` play

## Verify & Develop

```bash
npx tsc --noEmit
pnpm test
pnpm build
pytest -q backend/
```

## Architecture & Limits

Keyfall separates deterministic simulation (`src/core/`, `src/incremental/`), PixiJS renderers (`src/render/`, `src/skins/`), React UI (`src/ui/`, `src/builder/`), and the optional local Python backend (`backend/`).

- The backend binds strictly to `127.0.0.1` with Host/Origin validation and no cloud uploads.
- `Mapperatorinator v32` produces the strongest musical 4K phrasing on a GPU (CUDA or ROCm). CPU-only setups automatically fall back to the Pitch-Contour Piano 4K mapper.
- No copyrighted audio or video is bundled in the repository; bring your own songs, links, or `.osz` archives.

## License

MIT. Use it, fork it, ship it.
