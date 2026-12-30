# Keyfall

Open-source, free-to-play 4K Mania & `osu!` Standard rhythm game with a hex **Circuit** progression tree, living **Phantom Decks**, **Rival Showdowns**, an anti-cheese **4K Chart Builder**, **AI Map Studio**, and **Skin Forge**.

## Features

- **4K Mania & `osu!` Standard**: Play 4K vertical scrolling (`D F J K` default, OD-scaled timing windows, LN head/hold/tail judging, SV timeline, DT/NC/HT/HR/EZ/HD/NF/Mirror/Random/Auto) and 512×384 Standard (circles, Bézier/arc/linear sliders, ticks, spinners, `W`/`E` + mouse/tablet, Relax & Auto).
- **1v1 Split-Stage Rival Duels & Circuit Toggle**: Spend **Pulse** earned on every note hit across 12 interlocking hex upgrades — unlocking **Gold Surge Notes** (key-neutral percussive shimmer), **Fever Mode**, **Chain Arc** lightning, **Combo Shield**, and **Hold Siphon**. Battle Rivals (**KIRA**, **VEX**, **SORA**, **ZERO**) in live 1v1 Split-Stage duels with a right-side Rival 4K highway, Tug-of-War Clash Bar, and 2× Clash Windows. Toggle **Circuit Mode** off anytime in Settings (or via the top-right `Circuit: Off` chip) to play Keyfall as a pure rhythm game + AI mapper with zero incremental UI while preserving your save.
- **200 FPS Zero-GC Engine**: O(1)-cursor Mania & Standard simulation (`0.0011 ms/tick` on 5,000-note charts), Welford online timing stats, sprite-pooled barlines & FFT visualizers, dirty-flagged static stage frames, and direct-DOM HUD updates.
- **Playable 4K Chart Ergonomics**: Neural `Mapperatorinator` and imported charts are polished for real playability — Normal (`≤8 NPS`, OD `6`), Hard (`≤12 NPS`, OD `7`, zero quads / tight jacks), and Expert (`≤16 NPS`, OD `8`, zero quads).
- **Song Video & Album-Glow Visuals**: Automatically sources muted 720p H.264 song videos/edits (YouTube/TikTok/Instagram) behind a transparent stage, or switch to **Album Glow** (full-screen crisp album cover with real-FFT radial/mirror/pulse visualizers) or **Minimal** in Settings.
- **12 Diamond & Circle Skins + Unique Per-Map Layouts**: 6 handcrafted Diamond skins and 6 Circle (Orb) skins (zero Bar/Arrow presets), 5 bespoke Nano Banana sprite packs ([public/skins/ASSETS.md](public/skins/ASSETS.md)), 6 key styles, 5 downscroll stage layouts (incl. `split-deck` & `arcade-cab`), and auto-crafted per-map skins.
- **4K Chart Builder**: Author custom beatmaps with beat-snapped lanes, live `rosu-pp-py` star & anti-cheese integrity scoring, and a **≥90% Clear-to-Activate** play-verification gate before slotting on Phantom Decks.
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
Keyfall loads your mapped song library directly from the local backend (`AI Map Studio` for YouTube/SoundCloud links and audio uploads, plus `.osz` import) — no synthetic stock tracks are bundled.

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
