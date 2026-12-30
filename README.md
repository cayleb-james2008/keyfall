# Keyfall

Open-source, free-to-play 4K Mania & `osu!` Standard rhythm game with a hex **Circuit** progression tree, living **Phantom Decks**, **Rival Showdowns**, an anti-cheese **4K Chart Builder**, **AI Map Studio**, and **Skin Forge**.

## Features

- **4K Mania & `osu!` Standard**: Play 4K vertical scrolling (`D F J K` default, OD-scaled timing windows, LN head/hold/tail judging, SV timeline, DT/NC/HT/HR/EZ/HD/NF/Mirror/Random/Auto) and 512×384 Standard (circles, Bézier/arc/linear sliders, ticks, spinners, `W`/`E` + mouse/tablet, Relax & Auto).
- **Hex Circuit & Live Mutations**: Spend **Pulse** earned on every note hit across 12 interlocking hex upgrades — unlocking **Gold Surge Notes** (5× Pulse), **Fever Mode**, **Chain Arc** lightning, **Combo Shield**, **Hold Siphon**, and permanent Ascension Cores.
- **Phantom Decks & Rival Showdowns**: Slot cleared or verified custom charts onto up to 5 animated miniature 4K **Phantom Decks** for passive Pulse/s, then break Rivals (**KIRA**, **VEX**, **SORA**, **ZERO**) in live boss showdowns to unlock Eras and animated cutscenes.
- **4K Chart Builder**: Author custom beatmaps with beat-snapped lanes, live `rosu-pp-py` star & anti-cheese integrity scoring, and a **≥90% Clear-to-Activate** play-verification gate before slotting on Phantom Decks.
- **12 Built-In Skins + 5 Art Packs**: Includes 12 curated presets plus 5 bespoke Nano Banana sprite art packs (`sakura-ink`, `cyber-glass`, `obsidian-gold`, `kitsune-ember`, `prism-quartz` — see [public/skins/ASSETS.md](public/skins/ASSETS.md)), instant reference-image Skin Forge extraction, and `.osk` import.
- **AI Map Studio**: Paste a YouTube or SoundCloud link, upload audio, or import `.osz` archives. Supports neural `Mapperatorinator` generation and the fast **BeatSync v2** DSP mapper with SSE progress.
- **Audio-Clock Precision**: Anchored on `AudioContext.currentTime` + `outputLatency` with a 120 BPM offset calibration wizard, live Hit Error Bar, KPS Key Overlay, and post-song hit-error scatter timeline.

## Quick Start

```bash
pnpm install
chmod +x play
./play
```

Flags: `./play --no-open` (skip opening browser) · `./play --check` (verify paths & exit).
Default ports: Backend API `http://127.0.0.1:18740` · Frontend UI `http://127.0.0.1:18741`.
Ships with original CC0 starter songs in `public/starter-songs/` so Keyfall plays offline without the Python backend.

## Controls

- **4K Mania**: `D` `F` `J` `K` · `F3`/`F4` scroll speed · `-`/`=` offset · `~` quick retry · `ESC` pause
- **Standard**: Mouse/tablet aim + `W`/`E` (or mouse buttons) · `ESC` pause
- **Song Select**: `↑`/`↓` browse · `/` search · `F2` random · `Enter` play

## Architecture & Trade-offs

Keyfall separates deterministic simulation (`src/core/`, `src/incremental/`), PixiJS GPU playfields (`src/render/`, `src/skins/`), React studio UI (`src/ui/`, `src/builder/`), and the optional local Python AI/rating backend (`backend/`).

- **Audio timing**: `AudioContext.currentTime` tracks hardware audio far tighter than `performance.now()`, while driver `outputLatency` differences are tuned per device via the offset wizard.
- **AI mapping**: `Mapperatorinator` captures richer phrasing on GPU at higher latency; **BeatSync v2** finishes in seconds on CPU when fast offline iteration matters. Both share the same playability QA checks.
- **Custom chart economy**: Client-side parsing stays instant, while `rosu-pp-py` star/integrity analysis and the `≥90%` play-verify gate stop spam charts from inflating Phantom Deck yields.

## Development & Tests

```bash
npx tsc --noEmit
pnpm test
pnpm build
pytest -q backend/
```

## License

MIT — see [LICENSE](LICENSE).
