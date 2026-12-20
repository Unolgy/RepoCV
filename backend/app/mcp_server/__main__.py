"""repocv-mcp 命令行启动入口（支持 stdio 与 streamable-http）。"""

from __future__ import annotations

import argparse

from app.mcp_server.server import mcp


def main() -> int:
    parser = argparse.ArgumentParser(description="启动 RepoCV 标准 MCP 服务端（repocv-mcp）")
    parser.add_argument(
        "--transport",
        choices=("stdio", "streamable-http"),
        default="stdio",
        help="传输模式（默认 stdio）",
    )
    parser.add_argument("--port", type=int, default=8766, help="streamable-http 模式监听端口")
    args = parser.parse_args()

    if args.transport == "streamable-http":
        mcp.settings.port = args.port
        mcp.run(transport="streamable-http")
    else:
        mcp.run(transport="stdio")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
