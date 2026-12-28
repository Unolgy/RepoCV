"""全部 5 套模板 SSOT 渲染、矢量 A4 PDF 导出与 PyMuPDF 自动验页测试。"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.schemas.resume import ResumeDocument
from app.services.pdf_exporter import export_html_to_pdf
from app.services.renderer import load_template_manifest, render_resume_html


def test_all_ten_templates_export_valid_vector_a4_pdf(client: TestClient, tmp_path: Path) -> None:
    templates = load_template_manifest()
    assert len(templates) == 10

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


def test_rich_text_new_modules_hidden_and_inline_image(client: TestClient) -> None:
    import io
    from PIL import Image
    from app.schemas.resume import BulletItem, ResumeEntryItem, ResumeModule, StyleConfig
    from app.services.anti_slop_guard import lint_text
    from app.services.renderer import render_inline_text

    # 内联图片上传接口
    buf = io.BytesIO()
    Image.new("RGB", (400, 200), color=(15, 110, 180)).save(buf, format="PNG")
    up = client.post(
        "/api/v1/assets/inline-image",
        files={"file": ("arch.png", buf.getvalue(), "image/png")},
    )
    assert up.status_code == 200
    data = up.json()
    assert data["url"].startswith("/api/v1/assets/")
    assert data["width"] == 400 and data["height"] == 200

    # 安全富文本解析 + XSS 防护
    sample = (
        '**加粗** *斜体* <u>下划线</u> <sup>2</sup> <sub>n</sub> '
        '<span style="color:#0f6eb4">蓝字</span> <span style="font-size:10.5pt">大字</span> '
        '[主页](https://example.com) ![图](' + data["url"] + ') <script>alert(1)</script>'
    )
    rendered = render_inline_text(sample)
    assert "<strong>加粗</strong>" in rendered
    assert "<em>斜体</em>" in rendered
    assert "<u>下划线</u>" in rendered
    assert "<sup>2</sup>" in rendered
    assert "<sub>n</sub>" in rendered
    assert 'style="color:#0f6eb4"' in rendered
    assert 'style="font-size:10.5pt"' in rendered
    assert '<a href="https://example.com"' in rendered
    assert 'class="rc-inline-img"' in rendered
    assert "<script>" not in rendered and "&lt;script&gt;" in rendered

    # lint_text 剥离富文本标记后不误报源码路径
    issues = lint_text(sample)
    assert not any(i.category == "code_leak" for i in issues)

    # 新模块类型、hidden 条目过滤与外观属性
    doc = ResumeDocument(
        modules=[
            ResumeModule(
                id="m_ji",
                type="job_intent",
                title="求职意向",
                order=0,
                items=[ResumeEntryItem(id="ji1", title="意向岗位", detail="后端开发")],
            ),
            ResumeModule(
                id="m_camp",
                type="campus",
                title="校园经历",
                order=1,
                items=[
                    ResumeEntryItem(
                        id="c1",
                        title="可见社团",
                        bullets_style="decimal",
                        text_align="justify",
                        bullets=[BulletItem(id="b1", text="组织技术分享")],
                    ),
                    ResumeEntryItem(id="c2", title="隐藏社团", hidden=True),
                ],
            ),
            ResumeModule(
                id="m_hob",
                type="hobbies",
                title="兴趣爱好",
                order=2,
                content="开源阅读与跑步",
            ),
        ],
        style=StyleConfig(
            template_id="minimal-ats",
            show_photo=True,
            font_family="serif",
            header_style="pill",
            photo_shape="circle",
        ),
    )
    html_out = render_resume_html(doc, doc.style, title="新模块测试")
    assert 'data-font="serif"' in html_out
    assert 'data-header-style="pill"' in html_out
    assert 'data-photo-shape="circle"' in html_out
    assert "rc-has-photo" in html_out
    assert "rc-kv-grid" in html_out
    assert "rc-bullets-decimal" in html_out
    assert "rc-align-justify" in html_out
    assert "可见社团" in html_out
    assert "隐藏社团" not in html_out
    assert "开源阅读与跑步" in html_out

    # 照片缩放变量与内联配图宽度解析钳位
    scaled_style = StyleConfig(photo_scale=1.3)
    scaled_html = render_resume_html(doc, scaled_style, title="照片缩放测试")
    assert "--rc-photo-scale: 1.3" in scaled_html

    sized_img = render_inline_text(f"![架构图|w=280]({data['url']})")
    assert 'alt="架构图"' in sized_img
    assert 'style="width:280px;max-height:none"' in sized_img

    clamped_low = render_inline_text(f"![小图|w=20]({data['url']})")
    assert 'style="width:60px;max-height:none"' in clamped_low

    clamped_high = render_inline_text(f"![大图|w=999]({data['url']})")
    assert 'style="width:620px;max-height:none"' in clamped_high

    # 默认演示数据使用哈佛大学与 26 计算机科学技术
    seed_ver = client.get("/api/v1/resumes/res_one_page_ai").json()
    edu_mod = next(m for m in seed_ver["document_json"]["modules"] if m["type"] == "education")
    assert edu_mod["items"][0]["school"] == "哈佛大学"
    assert edu_mod["items"][0]["major"] == "26 计算机科学技术"

    # 头部桌面网格、对齐方式、照片居左与自定义信息顺序
    doc.basics.phone = "139-0000-0001"
    doc.basics.email = "demo@example.com"
    doc.basics.location = "波士顿"
    doc.basics.gender = "男"
    doc.basics.meta_order = ["location", "gender", "phone", "email"]
    header_style = StyleConfig(
        template_id="classic-blue",
        show_photo=True,
        header_layout="grid2",
        header_align="center",
        photo_position="left",
    )
    header_html = render_resume_html(doc, header_style, title="头部排布测试")
    assert 'data-header-layout="grid2"' in header_html
    assert 'data-header-align="center"' in header_html
    assert 'data-photo-position="left"' in header_html
    assert "rc-meta-grid-2" in header_html
    assert (
        header_html.index('data-meta-key="location"')
        < header_html.index('data-meta-key="gender"')
        < header_html.index('data-meta-key="phone"')
        < header_html.index('data-meta-key="email"')
    )


def test_template_recognize_style_and_basics_sync(client: TestClient) -> None:
    import io
    from PIL import Image

    # 1. 上传珊瑚红主色图片验证模板自动识别接口
    buf = io.BytesIO()
    img = Image.new("RGB", (400, 560), color=(255, 255, 255))
    for y in range(20, 60):
        for x in range(20, 380):
            img.putpixel((x, y), (224, 90, 71))
    img.save(buf, format="PNG")
    rec = client.post(
        "/api/v1/templates/recognize-style",
        files={"file": ("coral_sample.png", buf.getvalue(), "image/png")},
    )
    assert rec.status_code == 200
    body = rec.json()
    assert body["matched_template_id"] == "coral-timeline"
    assert body["extracted_accent_color"].startswith("#")
    assert body["style_config"]["font_size_pt"] >= 8.2

    # 2. 更新简历 basics（含性别/年龄/政治面貌）后验证 profile.basics 自动同步
    ver = client.get("/api/v1/resumes/res_one_page_ai").json()
    doc = ver["document_json"]
    doc["basics"]["gender"] = "男"
    doc["basics"]["age"] = "22岁"
    doc["basics"]["political_status"] = "共青团员"
    doc["basics"]["location"] = "上海"
    upd = client.put("/api/v1/resumes/res_one_page_ai", json={"document_json": doc})
    assert upd.status_code == 200

    facts = client.get("/api/v1/facts").json()
    profile = next((f for f in facts if f["canonical_key"] == "profile.basics"), None)
    assert profile is not None
    assert profile["content_json"]["gender"] == "男"
    assert profile["content_json"]["age"] == "22岁"
    assert profile["content_json"]["political_status"] == "共青团员"
    assert profile["content_json"]["location"] == "上海"


def test_pdf_and_docx_page_numbers(client: TestClient, tmp_path: Path) -> None:
    import zipfile
    import pymupdf
    from app.services.export_formats import export_resume_to_docx

    ver = client.get("/api/v1/resumes/res_one_page_ai").json()
    doc = ResumeDocument.model_validate(ver["document_json"])

    # 1. PDF 关闭页码时不应包含 "1 / 1"
    style_off = doc.style.model_copy(deep=True)
    style_off.show_page_numbers = False
    html_off = render_resume_html(doc, style_off, title="无页码测试")
    pdf_off = tmp_path / "no_pagenum.pdf"
    export_html_to_pdf(html_off, pdf_off, expected_pages=1, show_page_numbers=False)
    with pymupdf.open(str(pdf_off)) as pdoc:
        text_off = "\n".join(p.get_text("text") for p in pdoc)
    assert "1 / 1" not in text_off

    # 2. PDF 开启页码时应盖上矢量 "1 / 1" 且仍保持标准 A4 尺寸
    style_on = doc.style.model_copy(deep=True)
    style_on.show_page_numbers = True
    html_on = render_resume_html(doc, style_on, title="有页码测试")
    pdf_on = tmp_path / "with_pagenum.pdf"
    report_on = export_html_to_pdf(html_on, pdf_on, expected_pages=1, show_page_numbers=True)
    assert report_on.pages == 1
    assert 208.0 <= report_on.page_details[0].width_mm <= 212.0
    assert 295.0 <= report_on.page_details[0].height_mm <= 299.0
    with pymupdf.open(str(pdf_on)) as pdoc:
        text_on = "\n".join(p.get_text("text") for p in pdoc)
    assert "1 / 1" in text_on

    # 3. DOCX 开启页码时页脚 XML 包含 PAGE 与 NUMPAGES 域
    doc_on = doc.model_copy(deep=True)
    doc_on.style.show_page_numbers = True
    out_docx = tmp_path / "with_pagenum.docx"
    export_resume_to_docx(doc_on, out_docx)
    assert out_docx.is_file() and out_docx.stat().st_size > 1000
    with zipfile.ZipFile(out_docx, "r") as zf:
        footer_names = [n for n in zf.namelist() if "footer" in n and n.endswith(".xml")]
        assert footer_names, "开启页脚页码后应生成 Word footer XML"
        footer_xml = "\n".join(zf.read(n).decode("utf-8", errors="ignore") for n in footer_names)
    assert "PAGE" in footer_xml
    assert "NUMPAGES" in footer_xml
