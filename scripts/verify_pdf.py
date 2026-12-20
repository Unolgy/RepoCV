#!/usr/bin/env python3
"""独立 A4 矢量 PDF 质量验收工具（基于 PyMuPDF）。"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.pdf_exporter import verify_pdf  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="校验简历 PDF 的页数、A4 尺寸、可提取文本与超链接数")
    parser.add_argument("pdf", help="PDF 文件路径")
    parser.add_argument("--expected-pages", type=int, default=1, help="目标页数（默认 1）")
    parser.add_argument("--preview-dir", default="", help="可选：渲染 150 DPI 预览 PNG 的输出目录")
    args = parser.parse_args()

    pdf_path = Path(args.pdf).resolve()
    if not pdf_path.is_file():
        print(json.dumps({"ok": False, "error": f"文件不存在: {pdf_path}"}, ensure_ascii=False))
        return 1

    preview_dir = Path(args.preview_dir).resolve() if args.preview_dir else None
    report = verify_pdf(
        pdf_path,
        engine="cli-verify",
        preview_dir=preview_dir,
        expected_pages=args.expected_pages,
    )
    print(json.dumps(report.model_dump(), ensure_ascii=False, indent=2))
    return 0 if report.ok else 2


if __name__ == "__main__":
    raise SystemExit(main())
