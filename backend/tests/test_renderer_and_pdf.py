"""全部 5 套模板 SSOT 渲染、矢量 A4 PDF 导出与 PyMuPDF 自动验页测试。"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.schemas.resume import ResumeDocument
from app.services.pdf_exporter import export_html_to_pdf
from app.services.renderer import load_template_manifest, render_resume_html


def test_all_five_templates_export_valid_vector_a4_pdf(client: TestClient, tmp_path: Path) -> None:
    templates = load_template_manifest()
    assert len(templates) == 5

    ver = client.get("/api/v1/resumes/res_one_page_ai").json()
    doc = ResumeDocument.model_validate(ver["document_json"])

    # 将预览 PNG 保留到仓库外临时目录供人工目视检查（如指定环境变量）
    preview_root = tmp_path / "previews"
    for meta in templates:
        style = meta.default_style.model_copy(deep=True)
        html_text = render_resume_html(doc, style, title=f"测试-{meta.id}")
        assert "@page" in html_text
        assert f'data-template="{meta.id}"' in html_text

        out_pdf = tmp_path / f"{meta.id}.pdf"
        report = export_html_to_pdf(
            html_text,
            out_pdf,
            preview_dir=preview_root / meta.id,
            expected_pages=1,
        )
        assert out_pdf.is_file() and out_pdf.stat().st_size > 5000
        assert report.pages >= 1
        assert report.total_text_chars > 200
        assert report.total_links >= 2
        for p in report.page_details:
            assert 208.0 <= p.width_mm <= 212.0, f"{meta.id} width={p.width_mm}"
            assert 295.0 <= p.height_mm <= 299.0, f"{meta.id} height={p.height_mm}"
        # 确认默认精简版一页模板严丝合缝 1 页无警告
        assert report.pages == 1, f"{meta.id} 溢出为 {report.pages} 页: {report.warnings}"
        assert report.ok, f"{meta.id} 验页警告: {report.warnings}"


def test_editable_html_export(client: TestClient) -> None:
    resp = client.post("/api/v1/resumes/res_one_page_ai/export/editable-html")
    assert resp.status_code == 200
    assert "contenteditable=\"true\"" in resp.text
    assert "window.print()" in resp.text
    assert "repocv-edit-bar" in resp.text
