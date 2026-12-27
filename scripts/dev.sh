#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -d "$HOME/.local/node-v22/bin" ]]; then
  export PATH="$HOME/.local/node-v22/bin:$PATH"
fi

# 自动探测 Python：REPOCV_PYTHON -> 仓库 .venv -> backend/.venv -> 已知 Conda -> 系统 python3/python
PY_BIN=""
for cand in \
  "${REPOCV_PYTHON:-}" \
  "$ROOT_DIR/.venv/bin/python" \
  "$ROOT_DIR/backend/.venv/bin/python" \
  "/mnt/d/anaconda/anaconda/envs/pytorch/python.exe" \
  "$(command -v python3 || true)" \
  "$(command -v python || true)"; do
  if [[ -n "$cand" && -x "$cand" ]]; then
    PY_BIN="$cand"
    break
  fi
done

if [[ -z "$PY_BIN" ]]; then
  echo "[RepoCV] 未找到可用 Python 3.11+。请设置 REPOCV_PYTHON，或在仓库根目录创建 .venv 并安装 backend 依赖。" >&2
  exit 1
fi

echo "[RepoCV] 使用 Python: $PY_BIN"
if ! PYTHONUTF8=1 WSLENV=PYTHONUTF8 "$PY_BIN" -c "import fastapi, uvicorn, sqlalchemy" </dev/null >/dev/null 2>&1; then
  echo "[RepoCV] 当前 Python ($PY_BIN) 缺少后端依赖，请先执行：" >&2
  echo "  cd backend && \"$PY_BIN\" -m pip install -e '.[dev]'" >&2
  exit 1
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
