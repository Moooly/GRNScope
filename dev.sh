#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
BACKEND_PORT="${GRNSCOPE_BACKEND_PORT:-8000}"
FRONTEND_PORT="${GRNSCOPE_FRONTEND_PORT:-3000}"

BACKEND_PYTHON="$ROOT/backend/.venv/bin/python"
if [[ ! -x "$BACKEND_PYTHON" ]]; then
  echo "Error: backend virtualenv not found at $BACKEND_PYTHON" >&2
  exit 1
fi

# Make Conda BEELINE tools (python, R, Rscript) available without `conda activate`
BEELINE_ENV="${BEELINE_CONDA_ENV:-/opt/homebrew/Caskroom/miniconda/base/envs/BEELINE}"
if [[ -d "$BEELINE_ENV/bin" ]]; then
  export PATH="$BEELINE_ENV/bin:$PATH"
  export BEELINE_PYTHON="${BEELINE_PYTHON:-$BEELINE_ENV/bin/python}"
fi

# Fail fast with a clear message if either port is already taken
"$BACKEND_PYTHON" - "$BACKEND_PORT" "$FRONTEND_PORT" <<'PY'
import errno
import socket
import sys

try:
    backend_port, frontend_port = map(int, sys.argv[1:])
except ValueError:
    raise SystemExit("GRNScope ports must be integers from 1 to 65535.") from None
if backend_port == frontend_port:
    raise SystemExit("Choose different ports for the GRNScope backend and frontend.")

for host, port in [("127.0.0.1", backend_port), ("0.0.0.0", frontend_port)]:
    if not 1 <= port <= 65535:
        raise SystemExit(f"Invalid port {port}. Choose a port from 1 to 65535.")
    with socket.socket() as sock:
        # Match the servers' handling of connections left in TIME_WAIT.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((host, port))
        except OSError as error:
            if error.errno == errno.EADDRINUSE:
                raise SystemExit(
                    f"Port {port} is already in use. Stop the existing process or run with "
                    "GRNSCOPE_BACKEND_PORT / GRNSCOPE_FRONTEND_PORT."
                ) from None
            raise SystemExit(f"Cannot bind port {port}: {error.strerror}") from None
PY

BACKEND_PID=""
FRONTEND_PID=""
CLEANED_UP=0

stop_tree() {
  local pid="$1"
  [[ -z "$pid" ]] && return 0
  pkill -TERM -P "$pid" 2>/dev/null || true
  kill -TERM "$pid" 2>/dev/null || true
}

cleanup() {
  [[ "$CLEANED_UP" -eq 1 ]] && return 0
  CLEANED_UP=1
  echo ""
  echo "Stopping GRNScope backend and frontend..."
  stop_tree "$FRONTEND_PID"
  stop_tree "$BACKEND_PID"
  wait "$FRONTEND_PID" "$BACKEND_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

(
  cd "$ROOT/backend"
  exec "$BACKEND_PYTHON" -m uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port "$BACKEND_PORT"
) &
BACKEND_PID=$!

(
  cd "$ROOT/frontend"
  export NEXT_INTERNAL_API_PROXY_TARGET="${NEXT_INTERNAL_API_PROXY_TARGET:-http://127.0.0.1:$BACKEND_PORT}"
  exec npm run dev -- --port "$FRONTEND_PORT"
) &
FRONTEND_PID=$!

echo ""
echo "GRNScope is starting:"
echo "  Website : http://127.0.0.1:$FRONTEND_PORT"
echo "  API     : http://127.0.0.1:$BACKEND_PORT"
echo "Press Ctrl+C once to stop both."
echo ""

wait
