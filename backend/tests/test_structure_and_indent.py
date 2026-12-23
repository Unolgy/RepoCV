"""简历结构解耦（4 大版式骨架、双栏模块分配、技能胶囊、技术栈标签）与多级缩进要点测试。"""

from __future__ import annotations

import io

from docx import Document

from app.schemas.resume import (
    BulletItem,
    ResumeBasics,
    ResumeDocument,
    ResumeEntryItem,
    ResumeModule,
    StyleConfig,
)
from app.services.export_formats import export_resume_to_docx, export_resume_to_markdown
from app.services.renderer import render_resume_html


def _sample_doc() -> ResumeDocument:
    return ResumeDocument(
        basics=ResumeBasics(
            name="林测试",
            target_role="后端工程师",
            phone="13800001111",
            email="lin@example.com",
        ),
        modules=[
            ResumeModule(
                id="m_edu",
                type="education",
                title="教育背景",
                order=0,
                column="auto",
                items=[
                    ResumeEntryItem(
                        id="e1",
                        school="测试大学",
                        major="计算机科学",
                        degree="本科",
                        date_range="2022.09 - 2026.06",
                    )
                ],
            ),
            ResumeModule(
                id="m_skills",
                type="skills",
                title="专业技能",
                order=1,
                display_mode="pills",
                items=[
                    ResumeEntryItem(
                        id="s1",
                        category="后端",
                        skills_text="Python、Go、FastAPI、Redis",
                    )
                ],
            ),
            ResumeModule(
                id="m_proj",
                type="projects",
                title="核心项目",
                order=2,
                column="right",
                items=[
                    ResumeEntryItem(
                        id="p1",
                        title="分布式追踪系统",
                        role="核心开发",
                        date_range="2025.01 - 2025.06",
                        tech_tags=["Go", "ClickHouse", "Redis"],
                        bullets=[
                            BulletItem(id="b0", text="主要点：完成核心采集链路设计", indent=0),
                            BulletItem(id="b1", text="子要点：实现尾部采样策略", indent=1),
                            BulletItem(id="b2", text="三级要点：内存队列背压保护", indent=2),
                        ],
                    )
                ],
            ),
        ],
        style=StyleConfig(template_id="classic-blue"),
    )


def test_render_all_layout_modes_and_indent_classes() -> None:
    doc = _sample_doc()

    for mode in ("single", "sidebar", "banner_two_col", "timeline_split"):
        doc.style.layout_mode = mode  # type: ignore[assignment]
        html = render_resume_html(doc)
        assert f'data-layout="{mode}"' in html
        assert 'class="rc-bullet-l1"' in html
        assert 'class="rc-bullet-l2"' in html
        assert "rc-skill-pill" in html
        assert "rc-tech-tag" in html
        assert "ClickHouse" in html
        if mode == "banner_two_col":
            assert "rc-banner-grid" in html
        if mode == "sidebar":
            assert "rc-sidebar" in html


def test_export_markdown_and_docx_preserve_indent_and_tech_tags(tmp_path) -> None:
    doc = _sample_doc()
    md = export_resume_to_markdown(doc)
    assert "技术栈：Go · ClickHouse · Redis" in md
    assert "\n- 主要点：完成核心采集链路设计" in md
    assert "\n  - 子要点：实现尾部采样策略" in md
    assert "\n    (1) 三级要点：内存队列背压保护" in md

    docx_path = tmp_path / "nested.docx"
    export_resume_to_docx(doc, docx_path)
    loaded = Document(io.BytesIO(docx_path.read_bytes()))
    texts = [p.text for p in loaded.paragraphs]
    assert any("技术栈：Go · ClickHouse · Redis" in t for t in texts)
    assert any("• 主要点" in t for t in texts)
    assert any("◦ 子要点" in t for t in texts)
    assert any("(1) 三级要点" in t for t in texts)


def test_custom_header_meta_widths_render() -> None:
    doc = _sample_doc()
    doc.basics.location = "杭州"
    doc.basics.meta_widths = {
        "email": 240,
        "location": 96,
        "phone": 999,
    }
    doc.style.header_layout = "custom"
    html = render_resume_html(doc)
    assert 'data-header-layout="custom"' in html
    assert '<div class="rc-meta-custom">' in html
    assert 'data-meta-key="email" style="width:240px;max-width:100%;flex-shrink:0"' in html
    assert 'data-meta-key="location" style="width:96px;max-width:100%;flex-shrink:0"' in html
    assert 'data-meta-key="phone" style="width:560px;max-width:100%;flex-shrink:0"' in html

    doc.basics.meta_widths["location"] = 20
    html_small = render_resume_html(doc)
    assert 'data-meta-key="location">' in html_small


def test_entry_level_page_break_before() -> None:
    doc = _sample_doc()
    doc.modules[0].items[0].page_break_before = True
    doc.modules[2].items[0].page_break_before = True
    html = render_resume_html(doc)
    assert 'class="rc-edu-item rc-page-break-before"' in html
    assert 'class="rc-entry rc-page-break-before"' in html
    assert 'class="rc-section rc-allow-break"' in html
