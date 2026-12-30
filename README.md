# Keyfall

Open-source, free-to-play 4K Mania and osu! Standard rhythm studio designed for fast, deterministic gameplay, AI beatmap generation from song links or uploads, and reference-driven custom skins.

## Highlights

- **Dual Rulesets**: Full 4K Mania (`D F J K` default, OD-scaled windows, LN head/hold/tail judging, SV scroll integral, Mirror/DT/NC/HT/NF/HR/EZ/Auto) and 512×384 osu! Standard (circles, Bézier/arc/linear sliders with ticks & repeats, spinners, Relax & Auto).
- **AI Map Studio**: Paste a YouTube or SoundCloud link, upload an audio file, or import an `.osz` archive. Choose between the neural `Mapperatorinator` engine and a fast musical DSP fallback, with live SSE progress.
- **Skin Forge**: Start from four flagship presets (`kurogane-bar`, `neon-arrows`, `sakura-ink`, `cyber-glass`), drop reference images to extract a contrast-checked palette and regenerate live preview notes, or import `.osk` packs.
- **Mastering Studio Precision**: Audio-clock anchored timing (`AudioContext.currentTime` + `outputLatency`), interactive 120 BPM offset calibration wizard, live Hit Error Bar, Key Overlay with KPS, and post-song hit-error scatter plot.
- **Offline Starter Pack**: Ships with CC0 original synthesized starter songs in `public/starter-songs/` so Keyfall plays even when the local Python AI backend is offline.

## Quick Start

```bash
pnpm install
chmod +x play
./play
```

Useful launcher flags:

- `./play --no-open` — start servers without opening a browser tab
- `./play --check` — print resolved Python/pnpm/endpoint paths and exit

By default the launcher binds:

- Backend API: `http://127.0.0.1:18740`
- Frontend UI: `http://127.0.0.1:18741` (proxying `/api` to the backend)

## Architecture Trade-offs & Alternatives

Keyfall separates pure rhythm simulation (`src/core/`, `src/audio/`), GPU rendering (`src/render/`, `src/skins/`), React studio UI (`src/ui/`), and the optional local Python AI backend (`backend/`).

- **Timing source**: Anchoring on `AudioContext.currentTime` gives tighter audio-visual sync than raw `performance.now()` alone, though browser `outputLatency` estimates still vary across audio drivers—hence the built-in offset calibration wizard.
- **Beatmap generation**: Neural mapping (`Mapperatorinator`) produces richer, style-conditioned patterns at higher compute cost and latency; the DSP mapper finishes in seconds on CPU when fast iteration or offline mapping is preferred. Both paths share the same playability QA gate.
- **Skinning**: Client-side palette extraction works instantly offline without sending reference art anywhere; server-side sprite generation adds layered PNG texture assets when the backend is running.

## Development & Tests

```bash
# Typecheck, unit tests, production build
npx tsc --noEmit
pnpm test
pnpm build

# Backend tests (use your configured venv if ROCm/AI deps are installed)
pytest -q backend/
```

## License

MIT — see [LICENSE](LICENSE).
