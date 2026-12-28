"""无头矢量 PDF 导出（常驻 Playwright Chromium 浏览器池优先，系统 Edge/Chrome 兜底）与 PyMuPDF 自动验页。"""

from __future__ import annotations

import atexit
import os
import platform
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import uuid
from dataclasses import dataclass
from pathlib import Path

from app.config import config
from app.schemas.template import PdfVerifyPageDetail, PdfVerifyReport


@dataclass
class _PdfJob:
    html_content: str
    out_pdf: Path
    done: threading.Event
    error: Exception | None = None


class _PlaywrightBrowserPool:
    """专有单线程常驻 Playwright Chromium 浏览器池（解决 sync_api 线程亲和性并复用冷启动进程）。"""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._queue: queue.Queue[_PdfJob | None] | None = None
        self._thread: threading.Thread | None = None

    def _ensure_started(self) -> queue.Queue[_PdfJob | None]:
        with self._lock:
            if self._thread is not None and self._thread.is_alive() and self._queue is not None:
                return self._queue
            q: queue.Queue[_PdfJob | None] = queue.Queue()
            t = threading.Thread(
                target=self._worker_loop,
                args=(q,),
                name="repocv-playwright-pool",
                daemon=True,
            )
            self._queue = q
            self._thread = t
            t.start()
            return q

    def _worker_loop(self, q: queue.Queue[_PdfJob | None]) -> None:
        from playwright.sync_api import sync_playwright

        pw = None
        browser = None

        def _launch() -> object:
            nonlocal pw, browser
            if pw is None:
                pw = sync_playwright().start()
            if browser is not None:
                try:
                    browser.close()
                except Exception:
                    pass
                browser = None
            browser = pw.chromium.launch(
                headless=True,
                args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
            )
            return browser

        def _render_once(job: _PdfJob) -> None:
            nonlocal browser
            if browser is None or not browser.is_connected():
                _launch()
            assert browser is not None
            context = browser.new_context()
            try:
                page = context.new_page()
                page.set_content(job.html_content, wait_until="load")
                page.emulate_media(media="print")
                page.pdf(
                    path=str(job.out_pdf),
                    prefer_css_page_size=True,
                    print_background=True,
                    margin={"top": "0", "right": "0", "bottom": "0", "left": "0"},
                )
            finally:
                context.close()

        try:
            while True:
                job = q.get()
                if job is None:
                    break
                try:
                    try:
                        _render_once(job)
                    except Exception:
                        # 断连或崩溃时自动重启浏览器并重试一次
                        _launch()
                        _render_once(job)
                except Exception as exc:
                    job.error = exc
                finally:
                    job.done.set()
        finally:
            if browser is not None:
                try:
                    browser.close()
                except Exception:
                    pass
            if pw is not None:
                try:
                    pw.stop()
                except Exception:
                    pass

    def render_pdf(self, html_content: str, out_pdf: Path, timeout: float = 60.0) -> None:
        q = self._ensure_started()
        job = _PdfJob(html_content=html_content, out_pdf=out_pdf, done=threading.Event())
        q.put(job)
        if not job.done.wait(timeout=timeout):
            raise TimeoutError(f"Playwright 渲染 PDF 超时（>{timeout:.0f}s）")
        if job.error is not None:
            raise job.error

    def close(self) -> None:
        with self._lock:
            q = self._queue
            t = self._thread
            self._queue = None
            self._thread = None
        if q is not None:
            q.put(None)
        if t is not None and t.is_alive():
            t.join(timeout=5.0)


_BROWSER_POOL = _PlaywrightBrowserPool()


def close_browser_pool() -> None:
    """优雅关闭常驻 Playwright Chromium 浏览器池。"""
    _BROWSER_POOL.close()


atexit.register(close_browser_pool)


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
    """使用常驻 Playwright Chromium 浏览器池打印纯矢量 A4 PDF。"""
    _BROWSER_POOL.render_pdf(html_content, out_pdf)
    return "playwright-chromium-pooled"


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
            creationflags=(getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0),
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


def _stamp_pdf_page_numbers(pdf_path: Path) -> None:
    """在每页底部居中区域写入矢量页码（1 / N），通过临时文件原子替换避免 Windows 文件锁。"""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # type: ignore

    doc = pymupdf.open(str(pdf_path))
    tmp_path = pdf_path.with_name(f"{pdf_path.stem}.pagenum_{uuid.uuid4().hex[:6]}.pdf")
    try:
        total = len(doc)
        if total == 0:
            return
        for idx, page in enumerate(doc, start=1):
            rect = page.rect
            box = pymupdf.Rect(0, rect.height - 24, rect.width, rect.height - 4)
            rc = page.insert_textbox(
                box,
                f"{idx} / {total}",
                fontsize=8,
                fontname="helv",
                color=(0.39, 0.45, 0.55),
                align=pymupdf.TEXT_ALIGN_CENTER,
            )
            if rc < 0:
                label = f"{idx} / {total}"
                tw = pymupdf.get_text_length(label, fontname="helv", fontsize=8)
                page.insert_text(
                    pymupdf.Point((rect.width - tw) / 2, rect.height - 8),
                    label,
                    fontsize=8,
                    fontname="helv",
                    color=(0.39, 0.45, 0.55),
                )
        doc.save(str(tmp_path), garbage=2, deflate=True)
    finally:
        doc.close()
    if tmp_path.is_file() and tmp_path.stat().st_size > 0:
        os.replace(tmp_path, pdf_path)


def export_html_to_pdf(
    html_content: str,
    out_pdf: Path,
    *,
    preview_dir: Path | None = None,
    expected_pages: int | None = None,
    show_page_numbers: bool = False,
) -> PdfVerifyReport:
    """导出纯矢量 A4 PDF 并执行 PyMuPDF 自动质检。"""
    out_pdf.parent.mkdir(parents=True, exist_ok=True)
    errors: list[str] = []
    engine_used = ""

    if getattr(sys, "frozen", False):
        # 打包桌面版优先直接调用系统 Edge / Chrome，避免背负 150MB+ Playwright Chromium
        try:
            engine_used = _export_via_system_browser(html_content, out_pdf)
        except Exception as exc:
            errors.append(f"系统无头浏览器导出失败: {exc}")

        if not engine_used or not out_pdf.is_file() or out_pdf.stat().st_size == 0:
            try:
                engine_used = _export_via_playwright(html_content, out_pdf)
            except Exception as exc:
                errors.append(f"Playwright 兜底失败: {exc}")
                raise RuntimeError("；".join(errors)) from exc
    else:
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

    if show_page_numbers:
        _stamp_pdf_page_numbers(out_pdf)

    return verify_pdf(
        out_pdf,
        engine=engine_used,
        preview_dir=preview_dir,
        expected_pages=expected_pages,
    )
