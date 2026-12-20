"""模块 2：本地个人文件夹多模态解析、SHA256 增量去重、1 寸证件照裁剪、冲突检测与截图关联测试。"""

from __future__ import annotations

import io
import time
from pathlib import Path

import pymupdf
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from PIL import Image


def _make_png_bytes(width: int = 400, height: int = 500, color: tuple[int, int, int] = (200, 220, 240)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


def _make_text_pdf(path: Path, text: str) -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text, fontsize=11)
    doc.save(str(path))
    doc.close()


def _make_scanned_pdf(path: Path) -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_image(page.rect, stream=_make_png_bytes(600, 800, (230, 230, 230)))
    doc.save(str(path))
    doc.close()


def _wait_job_done(client: TestClient, job_id: str, timeout_s: float = 20.0) -> dict:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        data = client.get(f"/api/v1/ingest/jobs/{job_id}").json()
        if data["status"] in ("completed", "failed"):
            return data
        time.sleep(0.15)
    raise AssertionError(f"任务 {job_id} 超时未完成")


def test_folder_scan_dedup_photo_crop_conflict_and_link(client: TestClient, tmp_path: Path) -> None:
    folder = tmp_path / "profile_docs"
    folder.mkdir()

    # 1. 文本 PDF（含 GPA 3.85/4.0）
    _make_text_pdf(
        folder / "resume_v1.pdf",
        "Education: East China University of Science and Technology\n"
        "Major: Computer Science, GPA: 3.85 / 4.0, Rank: 12/150.\n"
        "Experience: Backend Intern optimizing Redis cache, QPS improved 70%, P99 latency 180ms.",
    )
    # 2. 扫描版图片 PDF
    _make_scanned_pdf(folder / "scan_transcript.pdf")
    # 3. DOCX（含冲突 GPA 3.82/4.0）
    docx = DocxDocument()
    docx.add_paragraph("Personal Archive\nGPA: 3.82 / 4.0\nWinner of National Computing Competition 2025")
    docx.save(str(folder / "resume_v2.docx"))
    # 4. Markdown
    (folder / "notes.md").write_text("# 项目笔记\n实现 Kafka 异步落库，吞吐达到 5200 QPS。", encoding="utf-8")
    # 5. 证件照 PNG
    (folder / "一寸证件照.png").write_bytes(_make_png_bytes(600, 700, (90, 140, 200)))
    # 6. 获奖证书 PNG
    (folder / "蓝桥杯获奖证书.png").write_bytes(_make_png_bytes(800, 600, (240, 220, 180)))
    # 7. 项目压测截图 PNG
    (folder / "Grafana压测截图.png").write_bytes(_make_png_bytes(960, 540, (40, 60, 80)))

    # 首次直扫
    r1 = client.post(
        "/api/v1/ingest/folder/scan-path",
        json={"folder_path": str(folder), "recursive": True, "force_rescan": False},
    )
    assert r1.status_code == 202
    job1 = _wait_job_done(client, r1.json()["id"])
    assert job1["status"] == "completed"
    done_ev1 = next(e for e in job1["events"] if e["event"] == "done")
    assert done_ev1["parsed_count"] == 7
    assert done_ev1["cached_skipped"] == 0

    # 验证 5 类识别结果
    assets = client.get("/api/v1/ingest/assets").json()
    cats = {a["asset_category"] for a in assets}
    assert "pdf_text" in cats
    assert "pdf_scanned" in cats
    assert "docx" in cats
    assert "markdown" in cats
    assert "id_photo" in cats
    assert "certificate" in cats
    assert "project_screenshot" in cats

    # 验证证件照自动裁剪为标准 1 寸 350x490
    photo_asset = next(a for a in assets if a["asset_category"] == "id_photo")
    assert photo_asset["cropped_url"] is not None
    crop_resp = client.get(photo_asset["cropped_url"])
    assert crop_resp.status_code == 200
    cropped_img = Image.open(io.BytesIO(crop_resp.content))
    assert cropped_img.size == (350, 490)

    # 验证跨源 GPA 冲突自动入队（3.85 vs 3.82）
    conflicts = client.get("/api/v1/facts/conflicts?status=open").json()
    assert any(c["canonical_key"] == "edu.primary.gpa" for c in conflicts)

    # 验证项目截图可关联到项目事实卡片
    ss_asset = next(a for a in assets if a["asset_category"] == "project_screenshot")
    projects = client.get("/api/v1/facts?fact_type=project").json()
    assert len(projects) >= 1
    link_resp = client.patch(
        f"/api/v1/ingest/assets/{ss_asset['id']}/link-project",
        json={"project_fact_id": projects[0]["id"]},
    )
    assert link_resp.status_code == 200
    assert link_resp.json()["linked_project_fact_id"] == projects[0]["id"]

    # 二次直扫验证 SHA256 增量去重 100% 命中缓存
    r2 = client.post(
        "/api/v1/ingest/folder/scan-path",
        json={"folder_path": str(folder), "recursive": True, "force_rescan": False},
    )
    assert r2.status_code == 202
    job2 = _wait_job_done(client, r2.json()["id"])
    done_ev2 = next(e for e in job2["events"] if e["event"] == "done")
    assert done_ev2["cached_skipped"] == 7
    assert done_ev2["parsed_count"] == 0


def test_folder_upload_batch_endpoint(client: TestClient) -> None:
    files = [
        ("files", ("notes_upload.md", "# 上传笔记\n熟悉 FastAPI 与 Redis。", "text/markdown")),
        ("files", ("demo_cert_证书.png", _make_png_bytes(640, 480, (220, 210, 190)), "image/png")),
    ]
    resp = client.post("/api/v1/ingest/folder/upload", files=files, data={"force_rescan": "false"})
    assert resp.status_code == 202
    job = _wait_job_done(client, resp.json()["id"])
    assert job["status"] == "completed"
    done_ev = next(e for e in job["events"] if e["event"] == "done")
    assert done_ev["files_total"] == 2
