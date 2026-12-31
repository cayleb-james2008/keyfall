# Changelog

All notable changes to Keyfall are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

### Highlights

- **4K Mania & `osu!` Standard engine**: 200 FPS PixiJS v8 renderer with O(1)-cursor simulation, `AudioContext.currentTime` clock sync, OD-scaled timing windows, long-note judging, SV timelines, replay stats, and `W`/`E` + mouse/tablet Standard play.
- **Mapperatorinator v32 AI Map Studio**: Persistent in-process `Mapperatorinator-v32` (`gamemode=3`) 4K Mania specialist locked to calibrated `beat_this` timing via global inlier regression and circular-median phase lock. Multi-chapter Edit Journeys map each chapter independently with loudness normalization and stitch seamlessly with exact timing points.
- **Pitch-Contour Piano 4K fallback**: CQT pitch-contour and chroma motif-aware 4K mapper for CPU-only mode, speech/ambient edit chapters, and active-audio dead-gap filling.
- **Quality gates & self-rater**: Strict 4K playability validation and auto-repair (micro-flams, chord caps, lane balance, LN concurrency, triplet-aware grid checks) paired with `rosu-pp-py` star ratings and anti-cheese integrity scoring.
- **Circuit progression & Rival Duels**: Toggleable 12-node hex Circuit skill tree, Phantom Decks, live 1v1 split-stage Rival Duels, and a 4K Chart Builder with a 90% clear-to-activate gate.
- **Skins & visuals**: 12 Diamond and Circle skins, 5 original sprite packs, per-map skin resolution, Skin Forge palette/sprite generator, and bounded RFC-7233 video range streaming with Album Glow FFT fallback.
- **Hardened open-source repository**: SHA-pinned GitHub Actions CI, `INSTALL.md` agent guide, community governance files, and clean portable XDG defaults.

### Install

See [INSTALL.md](INSTALL.md) for quick start, optional AI backend setup, and uninstall instructions.

### Verification

- Frontend: `npx tsc --noEmit` (0 errors), `pnpm test` (52/52 passed), `pnpm build` (clean).
- Backend: `pytest -q backend/` (37/37 passed).
- Security & hygiene: `gitleaks` (0 leaks), `actionlint` (clean), `zizmor` (0 high/medium issues).
