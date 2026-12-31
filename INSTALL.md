# Install Keyfall

## For AI agents

Follow these steps to install Keyfall cleanly without modifying global system packages:

1. Clone the repository to an XDG-friendly path:
   ```bash
   git clone https://github.com/cayleb-james2008/keyfall.git "$HOME/.local/share/keyfall/app"
   cd "$HOME/.local/share/keyfall/app"
   ```
2. Install frontend dependencies:
   ```bash
   pnpm install --frozen-lockfile
   ```
3. Run the launcher check (does not start servers or modify files):
   ```bash
   ./play --check
   ```
4. Optional: set up the local AI backend (`Mapperatorinator v32`, `beat_this`, `HDemucs`) for generating beatmaps from links or audio uploads:
   ```bash
   bash backend/setup_ai.sh
   ```
5. Verify the installation:
   ```bash
   npx tsc --noEmit && pnpm test
   "$HOME/.local/share/keyfall/venv/bin/python" -m pytest -q backend/
   ```
6. Report exact command output. If the user wants to uninstall:
   ```bash
   rm -rf "$HOME/.local/share/keyfall/app" "$HOME/.local/share/keyfall/venv" "$HOME/.local/share/keyfall/vendor"
   ```
   (User song libraries live separately in `$HOME/.local/share/keyfall/library` and are preserved unless removed manually.)

## Manual install

### Prerequisites

- Node.js 22+ and `pnpm` 9+
- Python 3.12+ (for the local backend and optional AI mapping)
- `ffmpeg` and `yt-dlp` (optional, for URL audio/video ingest)
- GPU with CUDA or ROCm (optional, recommended for `Mapperatorinator v32` speed; CPU falls back to the Pitch-Contour Piano 4K mapper)

### Quick Start

```bash
git clone https://github.com/cayleb-james2008/keyfall.git
cd keyfall
pnpm install
./play
```

`./play` starts the FastAPI backend on `http://127.0.0.1:18740` and the Vite UI on `http://127.0.0.1:18741`.

Useful flags:

- `./play --no-open` — start servers without opening a browser tab
- `./play --check` — verify launcher paths and exit

### Optional AI Backend

```bash
bash backend/setup_ai.sh
```

Environment variables (all optional):

- `KEYFALL_DATA_ROOT` — base directory for venv, vendor models, and library (default: `$HOME/.local/share/keyfall`)
- `KEYFALL_DATA_DIR` — song library directory (default: `$HOME/.local/share/keyfall/library`)
- `KEYFALL_PYTHON` — override Python interpreter used by `./play`
- `KEYFALL_MAPPERATORINATOR_DIR` — path to an existing `Mapperatorinator` checkout
- `KEYFALL_ROCM_LOCK` — lock file path for serializing GPU inference

### Core Backend Only (CPU / Tests)

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
.venv/bin/pytest -q backend/
```
