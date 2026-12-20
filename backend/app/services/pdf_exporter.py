"""无头矢量 PDF 导出（Playwright Chromium 优先，系统 Edge/Chrome 兜底）与 PyMuPDF 自动验页。"""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import tempfile
import urllib.parse
import uuid
from pathlib import Path

from app.config import config
from app.schemas.template import PdfVerifyPageDetail, PdfVerifyReport


def _is_wsl() -> bool:
    rel = platform.release().lower()
    return "microsoft" in rel or "wsl" in rel or os.path.exists("/proc/sys/fs/binfmt_misc/WSLInterop")


def _find_headless_browser() -> tuple[str, bool]:
    """查找系统可用 Chrome / Edge，返回 (可执行路径, 是否为 Windows .exe)。"""
    override = config.browser_path
    if override and Path(override).is_file():
        return override, override.lower().endswith(".exe")

    if os.name == "nt":
        candidates = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]
        for c in candidates:
            if Path(c).is_file():
                return c, True
        for name in ("msedge", "chrome"):
            w = shutil.which(name)
            if w:
                return w, True
        raise RuntimeError("未找到可用的 Edge 或 Chrome 无头浏览器。")

    for c in (
        "/usr/bin/google-chrome",
        "/usr/bin/microsoft-edge",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ):
        if Path(c).is_file():
            return c, False
    for name in ("google-chrome", "microsoft-edge", "chromium", "chromium-browser"):
        w = shutil.which(name)
        if w:
            return w, False

    if _is_wsl():
        for c in (
            "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
            "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
            "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe",
        ):
            if Path(c).is_file():
                return c, True

    raise RuntimeError("未找到可用的 Chrome / Edge 无头浏览器。")


def _export_via_playwright(html_content: str, out_pdf: Path) -> str:
    """使用 Playwright Chromium 无头打印纯矢量 A4 PDF（必须在同步线程中调用）。"""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
        )
        try:
            page = browser.new_page()
            page.set_content(html_content, wait_until="load")
            page.emulate_media(media="print")
            page.pdf(
                path=str(out_pdf),
                prefer_css_page_size=True,
                print_background=True,
                margin={"top": "0", "right": "0", "bottom": "0", "left": "0"},
            )
        finally:
            browser.close()
    return "playwright-chromium"


def _export_via_system_browser(html_content: str, out_pdf: Path) -> str:
    """兜底使用系统无头 Edge / Chrome CLI 打印纯矢量 A4 PDF。"""
    browser_path, is_win_exe = _find_headless_browser()
    stage_dir = Path(tempfile.mkdtemp(prefix=f"repocv_pdf_{uuid.uuid4().hex[:6]}_"))
    try:
        html_file = stage_dir / "resume.html"
        html_file.write_text(html_content, encoding="utf-8")
        profile_dir = stage_dir / "profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        staged_pdf = stage_dir / "out.pdf"

        if is_win_exe and os.name != "nt":
            win_html = subprocess.check_output(
                ["wslpath", "-w", str(html_file.resolve())], text=True, stdin=subprocess.DEVNULL
            ).strip()
            win_pdf = subprocess.check_output(
                ["wslpath", "-w", str(staged_pdf.resolve())], text=True, stdin=subprocess.DEVNULL
            ).strip()
            win_prof = subprocess.check_output(
                ["wslpath", "-w", str(profile_dir.resolve())], text=True, stdin=subprocess.DEVNULL
            ).strip()
            target_uri = "file:///" + urllib.parse.quote(win_html.replace("\\", "/"), safe=":/")
            pdf_arg = win_pdf
            prof_arg = win_prof
        else:
            target_uri = html_file.resolve().as_uri()
            pdf_arg = str(staged_pdf.resolve())
            prof_arg = str(profile_dir.resolve())

        cmd = [
            browser_path,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--no-pdf-header-footer",
            f"--user-data-dir={prof_arg}",
            f"--print-to-pdf={pdf_arg}",
            target_uri,
        ]
        proc = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if not staged_pdf.is_file() or staged_pdf.stat().st_size == 0:
            raise RuntimeError(f"系统无头浏览器导出失败 (code={proc.returncode}): {proc.stderr or proc.stdout}")
        shutil.copy2(staged_pdf, out_pdf)
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)
    return f"system-headless:{Path(browser_path).name}"


def verify_pdf(
    pdf_path: Path,
    *,
    engine: str = "unknown",
    preview_dir: Path | None = None,
    expected_pages: int | None = None,
) -> PdfVerifyReport:
    """使用 PyMuPDF 校验输出 PDF 的页数、A4 毫米尺寸、可复制字符数与超链接数。"""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # type: ignore

    doc = pymupdf.open(str(pdf_path))
    pages: list[PdfVerifyPageDetail] = []
    total_chars = 0
    total_links = 0

    if preview_dir is not None:
        preview_dir.mkdir(parents=True, exist_ok=True)

    try:
        for idx, page in enumerate(doc, start=1):
            rect = page.rect
            w_mm = round(rect.width * 25.4 / 72.0, 1)
            h_mm = round(rect.height * 25.4 / 72.0, 1)
            txt = page.get_text("text").strip()
            chars = len(txt)
            links = len(page.get_links())
            total_chars += chars
            total_links += links
            pages.append(
                PdfVerifyPageDetail(
                    page=idx,
                    width_mm=w_mm,
                    height_mm=h_mm,
                    text_chars=chars,
                    link_count=links,
                )
            )
            if preview_dir is not None:
                pix = page.get_pixmap(dpi=150)
                pix.save(str(preview_dir / f"page-{idx}.png"))
    finally:
        doc.close()

    warnings: list[str] = []
    if total_chars < 50:
        warnings.append("PDF 可提取文本字符数过少，可能未正确渲染文字或被栅格化。")
    for p in pages:
        if not (208.0 <= p.width_mm <= 212.0 and 295.0 <= p.height_mm <= 299.0):
            warnings.append(f"第 {p.page} 页尺寸为 {p.width_mm}×{p.height_mm} mm，非标准 A4 (210×297 mm)。")
    if expected_pages is not None and len(pages) > expected_pages:
        last_chars = pages[-1].text_chars if pages else 0
        warnings.append(
            f"实际输出 {len(pages)} 页，超出目标 {expected_pages} 页（末页含 {last_chars} 字），可在右侧「排版检查」中一键调整。"
        )

    return PdfVerifyReport(
        ok=len(warnings) == 0,
        engine=engine,
        file_name=pdf_path.name,
        file_size_bytes=pdf_path.stat().st_size,
        pages=len(pages),
        total_text_chars=total_chars,
        total_links=total_links,
        page_details=pages,
        warnings=warnings,
    )


def export_html_to_pdf(
    html_content: str,
    out_pdf: Path,
    *,
    preview_dir: Path | None = None,
    expected_pages: int | None = None,
) -> PdfVerifyReport:
    """导出纯矢量 A4 PDF 并执行 PyMuPDF 自动质检。"""
    out_pdf.parent.mkdir(parents=True, exist_ok=True)
    errors: list[str] = []
    engine_used = ""

    try:
        engine_used = _export_via_playwright(html_content, out_pdf)
    except Exception as exc:
        errors.append(f"Playwright 不可用或启动失败: {exc}")

    if not engine_used or not out_pdf.is_file() or out_pdf.stat().st_size == 0:
        try:
            engine_used = _export_via_system_browser(html_content, out_pdf)
        except Exception as exc:
            errors.append(f"系统无头浏览器兜底失败: {exc}")
            raise RuntimeError("；".join(errors)) from exc

    return verify_pdf(
        out_pdf,
        engine=engine_used,
        preview_dir=preview_dir,
        expected_pages=expected_pages,
    )
