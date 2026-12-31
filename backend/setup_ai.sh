#!/usr/bin/env bash
set -euo pipefail

# Reproducible setup for Keyfall's local AI backend (Mapperatorinator v32 + beat_this + HDemucs).
# Uses XDG-friendly paths under ~/.local/share/keyfall by default.

DATA_ROOT="${KEYFALL_DATA_ROOT:-$HOME/.local/share/keyfall}"
VENV_DIR="${KEYFALL_VENV_DIR:-$DATA_ROOT/venv}"
VENDOR_DIR="${KEYFALL_VENDOR_DIR:-$DATA_ROOT/vendor}"
MAPPER_DIR="$VENDOR_DIR/Mapperatorinator"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

mkdir -p "$VENDOR_DIR" "$DATA_ROOT/library"

if [ ! -d "$VENV_DIR" ]; then
  echo "Creating Python venv at $VENV_DIR..."
  if command -v uv >/dev/null 2>&1; then
    uv venv "$VENV_DIR" --python 3.12
  else
    python3 -m venv "$VENV_DIR"
  fi
fi

PY="$VENV_DIR/bin/python"
if command -v uv >/dev/null 2>&1; then
  PY_INSTALL=(uv pip install --python "$PY")
else
  PY_INSTALL=("$PY" -m pip install)
fi

"${PY_INSTALL[@]}" -r "$SCRIPT_DIR/requirements.txt"
"${PY_INSTALL[@]}" torch torchaudio

PYO3_USE_ABI3_FORWARD_COMPATIBILITY=1 "${PY_INSTALL[@]}" \
  transformers==4.57.3 accelerate==1.12.0 hydra-core==1.3.2 einops==0.8.2 \
  nnAudio==0.3.4 pydub==0.25.1 audioop-lts \
  "slider @ git+https://github.com/OliBomby/slider.git" \
  peft==0.18.1 lightning==2.6.0 rich==14.2.0

"${PY_INSTALL[@]}" --no-deps \
  "git+https://github.com/CPJKU/beat_this.git" rotary-embedding-torch || true

if [ ! -d "$MAPPER_DIR" ]; then
  git clone --depth 1 https://github.com/OliBomby/Mapperatorinator.git "$MAPPER_DIR"
fi

# Make optional training-only imports (datasets/wandb) non-fatal for inference.
TRAIN_UTILS="$MAPPER_DIR/osuT5/osuT5/utils/train_utils.py"
if [ -f "$TRAIN_UTILS" ] && grep -q '^import wandb$' "$TRAIN_UTILS"; then
  "$PY" - "$TRAIN_UTILS" <<'PYEOF'
import sys
from pathlib import Path
p = Path(sys.argv[1])
text = p.read_text()
text = text.replace(
    "import datasets\n",
    "try:\n    import datasets\nexcept ImportError:\n    datasets = None\n",
)
text = text.replace(
    "import wandb\n",
    "try:\n    import wandb\nexcept ImportError:\n    wandb = None\n",
)
p.write_text(text)
PYEOF
fi

"$PY" -c "import torch; print('torch:', torch.__version__, 'gpu:', torch.cuda.is_available())"
echo "Keyfall AI setup complete: $VENV_DIR"
