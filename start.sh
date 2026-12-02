#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

echo "Starting Sona backend on http://127.0.0.1:8000 ..."
"$ROOT/backend/.venv/bin/uvicorn" app.main:app --app-dir "$ROOT/backend" --host 127.0.0.1 --port 8000 --reload &
BACKEND_PID=$!

echo "Starting Sona frontend on http://127.0.0.1:5173 ..."
(cd "$ROOT/frontend" && npm run dev) &
FRONTEND_PID=$!

trap 'kill "$BACKEND_PID" "$FRONTEND_PID" 2>/dev/null || true' EXIT INT TERM
wait
