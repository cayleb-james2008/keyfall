#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$HOME/.local/share/applications"
ICON_ROOT="$HOME/.local/share/icons/hicolor"
LAUNCHER="$BIN_DIR/keyfall"
DESKTOP_FILE="$APP_DIR/keyfall.desktop"
SRC_ICON="$REPO_ROOT/public/mascot/sovereign-emblem.webp"

mkdir -p "$BIN_DIR" "$APP_DIR"

if [[ ! -f "$REPO_ROOT/dist/index.html" ]]; then
  echo "[keyfall] Building production frontend..."
  (cd "$REPO_ROOT" && pnpm build)
fi

PYTHON_BIN="${KEYFALL_PYTHON:-}"
if [[ -z "$PYTHON_BIN" ]]; then
  for cand in \
    "$HOME/.local/share/keyfall/venv/bin/python" \
    "$HOME/Work/scratch/keyfall-ai-venv/bin/python" \
    "$(command -v python3 || true)"; do
    if [[ -n "$cand" && -x "$cand" ]]; then
      PYTHON_BIN="$cand"
      break
    fi
  done
fi

if [[ -f "$SRC_ICON" && -n "$PYTHON_BIN" ]]; then
  "$PYTHON_BIN" - "$SRC_ICON" "$ICON_ROOT" <<'PY'
import sys
from pathlib import Path
from PIL import Image

src = Path(sys.argv[1])
root = Path(sys.argv[2])
with Image.open(src) as img:
    rgba = img.convert("RGBA")
    for size in (128, 256, 512):
        out_dir = root / f"{size}x{size}" / "apps"
        out_dir.mkdir(parents=True, exist_ok=True)
        rgba.resize((size, size), Image.Resampling.LANCZOS).save(out_dir / "keyfall.png", "PNG")
PY
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$ICON_ROOT" >/dev/null 2>&1 || true
  fi
fi

cat > "$LAUNCHER" <<EOF
#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="${REPO_ROOT}"
HOST="127.0.0.1"
PORT="\${KEYFALL_PORT:-18740}"
APP_URL="http://\${HOST}:\${PORT}/keyfall"
HEALTH_URL="http://\${HOST}:\${PORT}/api/health"
STATE_DIR="\${XDG_STATE_HOME:-\$HOME/.local/state}/keyfall"
PROFILE_DIR="\$STATE_DIR/app-profile"
PID_FILE="\$STATE_DIR/backend.pid"
LOG_FILE="\$STATE_DIR/backend.log"
APP_CLASS_RE='^(keyfall|(chrome|chromium|brave)-127\.0\.0\.1__keyfall)'

mkdir -p "\$STATE_DIR" "\$PROFILE_DIR"

resolve_python() {
  if [[ -n "\${KEYFALL_PYTHON:-}" && -x "\${KEYFALL_PYTHON}" ]]; then
    echo "\${KEYFALL_PYTHON}"; return 0
  fi
  for cand in "\$HOME/.local/share/keyfall/venv/bin/python" "\$HOME/Work/scratch/keyfall-ai-venv/bin/python" "\$(command -v python3 || true)"; do
    if [[ -n "\$cand" && -x "\$cand" ]]; then
      echo "\$cand"; return 0
    fi
  done
  echo "Error: Python 3 not found." >&2; return 1
}

resolve_browser() {
  for cand in google-chrome-stable /usr/lib/chromium/chromium chromium brave-browser brave; do
    if [[ "\$cand" == /* && -x "\$cand" ]]; then
      echo "\$cand"; return 0
    elif command -v "\$cand" >/dev/null 2>&1; then
      command -v "\$cand"; return 0
    fi
  done
  echo "Error: Chromium or Google Chrome is required to open the standalone window." >&2; return 1
}

stop_backend() {
  if [[ -f "\$PID_FILE" ]]; then
    local pid
    pid="\$(cat "\$PID_FILE" 2>/dev/null || true)"
    if [[ "\${pid:-}" =~ ^[0-9]+$ ]] && kill -0 "\$pid" 2>/dev/null; then
      kill "\$pid" 2>/dev/null || true
      wait "\$pid" 2>/dev/null || true
    fi
    rm -f "\$PID_FILE"
  fi
}

focus_existing() {
  command -v hyprctl >/dev/null 2>&1 && command -v jq >/dev/null 2>&1 || return 1
  local addr
  addr="\$(hyprctl clients -j 2>/dev/null | jq -r --arg re "\$APP_CLASS_RE" '[.[] | select((.class // "" | test(\$re)) or ((.title // "") | startswith("Keyfall")))][0].address // empty' 2>/dev/null)" || return 1
  [[ -n "\$addr" ]] || return 1
  [[ "\$(hyprctl dispatch "hl.dsp.focus({ window = \"address:\${addr}\" })" 2>/dev/null)" == "ok" ]] ||
    hyprctl dispatch focuswindow "address:\${addr}" >/dev/null 2>&1 || true
}

case "\${1:-}" in
  --stop) stop_backend; exit 0 ;;
  --check)
    echo "Keyfall standalone check:"
    echo "  repo:    \$REPO_ROOT"
    echo "  python:  \$(resolve_python)"
    echo "  browser: \$(resolve_browser)"
    echo "  url:     \$APP_URL"
    echo "  dist:    \$([[ -f "\$REPO_ROOT/dist/index.html" ]] && echo ready || echo missing)"
    exit 0
    ;;
esac

if focus_existing; then
  exit 0
fi

STARTED_BACKEND=0
cleanup() {
  if [[ "\$STARTED_BACKEND" -eq 1 ]]; then
    stop_backend
  fi
}
trap cleanup EXIT INT TERM

if ! curl -fsS --max-time 1 "\$HEALTH_URL" >/dev/null 2>&1; then
  PY="\$(resolve_python)"
  (cd "\$REPO_ROOT" && exec "\$PY" -m uvicorn backend.app:app --host "\$HOST" --port "\$PORT") >"\$LOG_FILE" 2>&1 &
  BACKEND_PID=\$!
  echo "\$BACKEND_PID" >"\$PID_FILE"
  STARTED_BACKEND=1
  for _ in \$(seq 1 60); do
    if curl -fsS --max-time 1 "\$HEALTH_URL" >/dev/null 2>&1; then
      break
    fi
    sleep 0.25
  done
fi

BROWSER="\$(resolve_browser)"
"\$BROWSER" \\
  --user-data-dir="\$PROFILE_DIR" \\
  --app="\$APP_URL" \\
  --class=keyfall \\
  --name=keyfall \\
  --ozone-platform-hint=auto \\
  --autoplay-policy=no-user-gesture-required \\
  --no-first-run \\
  --no-default-browser-check \\
  --disable-features=Translate \\
  --window-size=1440,900
EOF
chmod +x "$LAUNCHER"

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Keyfall
GenericName=4K Rhythm Game
Comment=4K Mania and osu! Standard rhythm game with local AI beatmap generation and Circuit progression
Exec=${LAUNCHER}
Icon=keyfall
Terminal=false
Categories=Game;
Keywords=rhythm;game;4k;mania;osu;beatmap;music;
StartupNotify=true
StartupWMClass=chrome-127.0.0.1__keyfall-Default
SingleMainWindow=true
EOF

if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$DESKTOP_FILE"
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true
fi

echo "Installed Keyfall standalone launcher: $LAUNCHER"
echo "Installed Start Menu entry:            $DESKTOP_FILE"
