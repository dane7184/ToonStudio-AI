#!/usr/bin/env bash
# Installs dependencies and builds the asset bundle. Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v node >/dev/null || { echo "Node.js 20 or newer is required: https://nodejs.org" >&2; exit 1; }
major="$(node --version | sed 's/^v//' | cut -d. -f1)"
[ "$major" -ge 20 ] || { echo "Node.js 20 or newer is required (found $(node --version))." >&2; exit 1; }
npm install
npm run assets
echo "Setup complete. Start the app with scripts/start.sh"