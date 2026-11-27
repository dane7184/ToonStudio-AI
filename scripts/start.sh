#!/usr/bin/env bash
# Starts ToonStudio AI on http://localhost:3000 (bound to localhost only).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d node_modules ] || ./scripts/setup.sh
echo "ToonStudio AI: http://localhost:3000  (Ctrl+C to stop)"
npm run dev