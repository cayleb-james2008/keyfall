#!/usr/bin/env bash
set -euo pipefail

# Reproducible setup for Keyfall's local ROCm AI backend.
# On AMD Strix Halo (gfx1151 / Radeon 8060S), reuse an existing ROCm PyTorch
# venv if present, or install PyTorch ROCm wheels before Mapperatorinator deps.

SCRATCH_DIR="${KEYFALL_SCRATCH_DIR:-$HOME/Work/scratch}"
VENV_DIR="${KEYFALL_VENV_DIR:-$SCRATCH_DIR/keyfall-ai-venv}"
VENDOR_DIR="${KEYFALL_VENDOR_DIR:-$SCRATCH_DIR/vendor}"
MAPPER_DIR="$VENDOR_DIR/Mapperatorinator"

mkdir -p "$VENDOR_DIR" "$HOME/.local/share/keyfall/library"

if [ ! -d "$VENV_DIR" ]; then
  if [ -d "$SCRATCH_DIR/local-tts-venv" ]; then
    echo "Cloning existing ROCm venv via reflink..."
    cp -a --reflink=auto "$SCRATCH_DIR/local-tts-venv" "$VENV_DIR"
    sed -i "s|local-tts-venv|keyfall-ai-venv|g" "$VENV_DIR"/bin/* 2>/dev/null || true
  else
    echo "Creating fresh venv at $VENV_DIR..."
    uv venv "$VENV_DIR" --python 3.12
    uv pip install --python "$VENV_DIR/bin/python" torch torchaudio
  fi
fi

PY="$VENV_DIR/bin/python"
PYO3_USE_ABI3_FORWARD_COMPATIBILITY=1 uv pip install --python "$PY" \
  transformers==4.57.3 accelerate==1.12.0 hydra-core==1.3.2 einops==0.8.2 \
  nnAudio==0.3.4 pydub==0.25.1 audioop-lts "rosu-pp-py>=3.1.0" \
  "slider @ git+https://github.com/OliBomby/slider.git" \
  librosa soundfile fastapi uvicorn python-multipart Pillow numpy scipy \
  peft==0.18.1 lightning==2.6.0 rich==14.2.0 pytest httpx

uv pip install --python "$PY" --no-deps \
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

"$PY" -c "import torch; print('torch:', torch.__version__, 'cuda:', torch.cuda.is_available())"
echo "Keyfall AI setup complete: $VENV_DIR"
