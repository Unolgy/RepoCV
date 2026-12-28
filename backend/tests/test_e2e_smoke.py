"""全链路 Playwright E2E 冒烟测试：真实启动隔离 uvicorn 服务，验证加载、样式页码开关与 PDF 导出验页。"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_health(base_url: str, timeout_s: float = 25.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{base_url}/api/v1/health", timeout=2.0) as resp:
                if resp.status == 200:
                    return
        except Exception as exc:
            last_err = exc
        time.sleep(0.25)
    raise RuntimeError(f"临时 RepoCV 服务未在 {timeout_s}s 内就绪: {last_err}")


def test_e2e_workbench_page_numbers_and_pdf_export(tmp_path: Path) -> None:
    backend_dir = Path(__file__).resolve().parents[1]
    project_root = backend_dir.parent
    dist_index = project_root / "frontend" / "dist" / "index.html"
    if not dist_index.is_file():
        pytest.skip("frontend/dist 未构建")

    playwright = pytest.importorskip("playwright.sync_api")

    port = _find_free_port()
    base_url = f"http://127.0.0.1:{port}"
    data_dir = tmp_path / "e2e_data"
    data_dir.mkdir(parents=True, exist_ok=True)

    env = dict(os.environ)
    env["REPOCV_DATA_DIR"] = str(data_dir)
    env["REPOCV_HOST"] = "127.0.0.1"
    env["REPOCV_PORT"] = str(port)
    env["REPOCV_ACCESS_TOKEN"] = ""
    env["PYTHONUTF8"] = "1"
    env["PYTHONUNBUFFERED"] = "1"

    proc = subprocess.Popen(
        [
            sys.executable,
            "-u",
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=str(backend_dir),
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    page_errors: list[str] = []
    server_errors: list[str] = []

    try:
        _wait_health(base_url)

        with playwright.sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
            )
            try:
                context = browser.new_context(viewport={"width": 1440, "height": 900})
                page = context.new_page()
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on(
                    "response",
                    lambda resp: server_errors.append(f"{resp.status} {resp.url}")
                    if resp.status >= 500
                    else None,
                )

                page.goto(base_url, wait_until="networkidle", timeout=30000)
                page.locator('[data-testid="left-sidebar"]').wait_for(state="visible", timeout=15000)
                page.locator(".rc-paper-shadow").first.wait_for(state="visible", timeout=15000)

                # 打开「样式」面板并启用页脚页码
                page.get_by_role("button", name="样式", exact=True).click()
                page_num_toggle = page.locator('[data-testid="toggle-show-page-numbers"]')
                page_num_toggle.wait_for(state="visible", timeout=10000)
                page_num_toggle.check()

                page_num_overlay = page.locator('[data-testid="canvas-page-number-1"]')
                page_num_overlay.wait_for(state="visible", timeout=10000)
                assert "1 /" in (page_num_overlay.text_content() or "")

                # 关闭样式面板，打开「导出 PDF」并执行矢量导出与验页
                page.get_by_role("button", name="完成", exact=True).click()
                page.get_by_role("button", name="导出 PDF").click()
                gen_btn = page.locator('[data-testid="export-generate-pdf-btn"]')
                gen_btn.wait_for(state="visible", timeout=10000)
                gen_btn.click()

                override_btn = page.get_by_role("button", name="忽略并继续导出 PDF")
                previews = page.locator('[data-testid="export-pdf-previews"]')
                # 等待导出完成或触发未确认提示
                deadline = time.monotonic() + 60.0
                while time.monotonic() < deadline:
                    if previews.is_visible():
                        break
                    if override_btn.is_visible():
                        override_btn.click()
                    time.sleep(0.3)

                previews.wait_for(state="visible", timeout=10000)
                download_link = page.locator('a[href*="/api/v1/exports/"]').first
                download_link.wait_for(state="visible", timeout=10000)
                assert (download_link.get_attribute("href") or "").startswith("/api/v1/exports/")
            finally:
                browser.close()

        assert not page_errors, f"前端出现未捕获异常: {page_errors}"
        assert not server_errors, f"后端返回 5xx: {server_errors}"
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
        if proc.stdout:
            proc.stdout.close()
