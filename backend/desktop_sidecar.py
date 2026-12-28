"""Tauri 2 桌面客户端专用的后端 Sidecar 启动入口。"""

from __future__ import annotations

import argparse
import io
import multiprocessing
import os
import sys


def _ensure_std_streams() -> None:
    """Windows 无控制台子系统（console=False）下 stdout/stderr 可能为 None，避免 uvicorn/logging 报错。"""
    if sys.stdout is None:
        sys.stdout = io.StringIO()
    if sys.stderr is None:
        sys.stderr = io.StringIO()


def main() -> None:
    multiprocessing.freeze_support()
    _ensure_std_streams()

    parser = argparse.ArgumentParser(description="RepoCV Desktop Backend Sidecar")
    parser.add_argument("--host", default=os.environ.get("REPOCV_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("REPOCV_PORT", "8765")))
    parser.add_argument("--data-dir", default=os.environ.get("REPOCV_DATA_DIR", ""))
    args = parser.parse_args()

    os.environ["REPOCV_HOST"] = str(args.host)
    os.environ["REPOCV_PORT"] = str(args.port)
    if args.data_dir:
        os.environ["REPOCV_DATA_DIR"] = str(args.data_dir)
    os.environ.setdefault("PYTHONUTF8", "1")

    import uvicorn
    from app.main import app

    uvicorn.run(
        app,
        host=args.host,
        port=args.port,
        log_level="info",
        access_log=False,
        log_config=None,
    )


if __name__ == "__main__":
    main()
