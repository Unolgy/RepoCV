#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.local/node-v22/bin:$PATH"

CONDA_WIN_PY="/mnt/d/anaconda/anaconda/envs/pytorch/python.exe"
if [[ -x "$CONDA_WIN_PY" ]]; then
  PY_BIN="$CONDA_WIN_PY"
else
  PY_BIN="python3"
fi

echo "[RepoCV] 启动后端服务 http://127.0.0.1:8765 ..."
(
  cd "$ROOT_DIR/backend"
  PYTHONUTF8=1 WSLENV=PYTHONUTF8 "$PY_BIN" -u -m uvicorn app.main:app --host 127.0.0.1 --port 8765 < /dev/null
) &
BACKEND_PID=$!

cleanup() {
  echo "[RepoCV] 正在停止后端服务 (PID=$BACKEND_PID)..."
  kill "$BACKEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "[RepoCV] 启动前端工作台 http://127.0.0.1:5173 ..."
cd "$ROOT_DIR/frontend"
npm run dev
