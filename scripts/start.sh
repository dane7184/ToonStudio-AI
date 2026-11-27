#!/usr/bin/env bash
# Starts the local API (127.0.0.1:8000) and the editor (http://localhost:3000). Ctrl+C stops both.
set -euo pipefail
cd "$(dirname "$0")/.."
{ [ -d node_modules ] && [ -x .venv/bin/python ]; } || ./scripts/setup.sh

port=8000
if [ -f .env ]; then p="$(grep -E '^\s*API_PORT\s*=' .env | head -n1 | cut -d= -f2 | tr -d '[:space:]' || true)"; [ -n "${p:-}" ] && port="$p"; fi
.venv/bin/python -m uvicorn app.main:create_app --factory --app-dir apps/api --host 127.0.0.1 --port "$port" &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT
echo "ToonStudio AI: http://localhost:3000   (API: http://127.0.0.1:$port, Ctrl+C to stop)"
NEXT_PUBLIC_API_URL="http://127.0.0.1:$port" npm run dev