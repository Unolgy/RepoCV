"""阶段 4 自动化测试：常驻 Playwright 池复用、PNG/DOCX/MD 多格式导出与脱敏、单进程静态托管。"""

from __future__ import annotations

import io
from pathlib import Path

from docx import Document
from fastapi.testclient import TestClient


def _first_resume(client: TestClient) -> dict:
    resp = client.get("/api/v1/resumes")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) >= 1
    detail = client.get(f"/api/v1/resumes/{items[0]['id']}")
    assert detail.status_code == 200
    return detail.json()


def test_pooled_pdf_export_sequential(client: TestClient) -> None:
    res = _first_resume(client)
    rid = res["id"]

    r1 = client.post(f"/api/v1/resumes/{rid}/export/pdf-report?allow_unconfirmed=true")
    assert r1.status_code == 200
    v1 = r1.json()["verify"]
    assert v1["pages"] >= 1
    assert v1["total_text_chars"] > 50
    assert 208.0 <= v1["page_details"][0]["width_mm"] <= 212.0

    # 第二次导出复用常驻浏览器池
    r2 = client.post(
        f"/api/v1/resumes/{rid}/export/pdf-report?allow_unconfirmed=true&privacy_mask=true"
    )
    assert r2.status_code == 200
    v2 = r2.json()["verify"]
    assert v2["pages"] >= 1
    assert v2["engine"] in {v1["engine"], "playwright-chromium-pooled"}


def test_export_png_and_masked(client: TestClient) -> None:
    res = _first_resume(client)
    rid = res["id"]

    r_normal = client.post(f"/api/v1/resumes/{rid}/export/png?dpi=150&stitched=true")
    assert r_normal.status_code == 200
    assert r_normal.headers["content-type"].startswith("image/png")
    assert r_normal.content.startswith(b"\x89PNG\r\n\x1a\n")
    assert len(r_normal.content) > 5000

    r_masked = client.post(
        f"/api/v1/resumes/{rid}/export/png?dpi=150&stitched=true&privacy_mask=true&mask_identity=true"
    )
    assert r_masked.status_code == 200
    assert r_masked.content.startswith(b"\x89PNG\r\n\x1a\n")


def test_export_docx_normal_and_privacy_mask(client: TestClient) -> None:
    res = _first_resume(client)
    rid = res["id"]
    orig_email = str(res["document_json"]["basics"].get("email") or "")
    orig_phone = str(res["document_json"]["basics"].get("phone") or "")

    r_normal = client.post(f"/api/v1/resumes/{rid}/export/docx")
    assert r_normal.status_code == 200
    assert "wordprocessingml.document" in r_normal.headers["content-type"]
    doc_normal = Document(io.BytesIO(r_normal.content))
    full_text_normal = "\n".join(p.text for p in doc_normal.paragraphs)
    assert res["document_json"]["basics"]["name"] in full_text_normal

    r_masked = client.post(
        f"/api/v1/resumes/{rid}/export/docx?privacy_mask=true&mask_identity=true"
    )
    assert r_masked.status_code == 200
    doc_masked = Document(io.BytesIO(r_masked.content))
    full_text_masked = "\n".join(p.text for p in doc_masked.paragraphs)
    assert "候选人" in full_text_masked
    if orig_email:
        assert orig_email not in full_text_masked
    if orig_phone:
        assert orig_phone not in full_text_masked


def test_export_markdown_normal_and_privacy_mask(client: TestClient) -> None:
    res = _first_resume(client)
    rid = res["id"]
    orig_email = str(res["document_json"]["basics"].get("email") or "")

    r_normal = client.post(f"/api/v1/resumes/{rid}/export/markdown")
    assert r_normal.status_code == 200
    assert "text/markdown" in r_normal.headers["content-type"]
    md = r_normal.text
    assert md.startswith("# ")
    assert "## " in md

    r_masked = client.post(
        f"/api/v1/resumes/{rid}/export/markdown?privacy_mask=true"
    )
    assert r_masked.status_code == 200
    md_masked = r_masked.text
    if orig_email:
        assert orig_email not in md_masked
    assert "****" in md_masked or "***@" in md_masked or "[已脱敏链接]" in md_masked


def test_single_process_spa_hosting_when_dist_exists() -> None:
    from app.config import config
    from app.main import create_app

    dist_index = config.project_root / "frontend" / "dist" / "index.html"
    if not dist_index.is_file():
        return

    spa_app = create_app()
    with TestClient(spa_app) as c:
        root = c.get("/")
        assert root.status_code == 200
        assert "id=\"root\"" in root.text or "id='root'" in root.text
        missing_api = c.get("/api/v1/does-not-exist")
        assert missing_api.status_code == 404
        assert Path(dist_index).is_file()
