#!/usr/bin/env bash
# Installs everything ToonStudio AI needs on Linux / WSL2. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.."

need() { command -v "$1" >/dev/null || { echo "$1 was not found. $2" >&2; exit 1; }; }
need node "Install Node.js 20 or newer."
need python3 "Install Python 3.10 or newer (and python3-venv)."
need unzip "Install unzip (sudo apt install unzip)."
[ "$(node --version | sed 's/^v//' | cut -d. -f1)" -ge 20 ] || { echo "Node.js 20 or newer is required." >&2; exit 1; }

echo "[1/6] Node packages"
npm install
npm run assets

echo "[2/6] Python environment (.venv)"
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -m pip install --quiet --upgrade pip
.venv/bin/python -m pip install --quiet -r apps/api/requirements.txt -c apps/api/constraints.txt

echo "[3/6] Rhubarb Lip Sync"
if [ ! -x data/tools/rhubarb/rhubarb ]; then
  version="1.14.0"
  mkdir -p data/tools
  curl -fsSL -o data/tools/rhubarb.zip "https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v${version}/Rhubarb-Lip-Sync-${version}-Linux.zip"
  unzip -q -o data/tools/rhubarb.zip -d data/tools
  rm -f data/tools/rhubarb.zip
  rm -rf data/tools/rhubarb
  mv "data/tools/Rhubarb-Lip-Sync-${version}-Linux" data/tools/rhubarb
  chmod +x data/tools/rhubarb/rhubarb
else
  echo "      already installed"
fi

echo "[4/6] Piper voices (about 60 MB each)"
mkdir -p data/models/voices
missing=()
for v in en_US-amy-medium en_US-ryan-medium; do [ -f "data/models/voices/$v.onnx" ] || missing+=("$v"); done
if [ ${#missing[@]} -gt 0 ]; then .venv/bin/python -m piper.download_voices "${missing[@]}" --data-dir data/models/voices; else echo "      already installed"; fi

echo "[5/6] FFmpeg"
if command -v ffmpeg >/dev/null; then echo "      found: $(command -v ffmpeg)"; else echo "WARNING: FFmpeg was not found. Install it with: sudo apt install ffmpeg" >&2; fi

echo "[6/6] Headless browser for video export (about 130 MB)"
node scripts/ensure-browser.mjs || echo "WARNING: the headless browser could not be downloaded now; it is downloaded on the first export instead." >&2

[ -f .env ] || cp .env.example .env
echo
echo "Setup complete. Start the app with scripts/start.sh"