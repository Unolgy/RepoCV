"""SQLite AI 缓存一致性、自定义多级要点符号、Markdown 缩进往返与细节体检测试。"""

from __future__ import annotations

import io
import time
from pathlib import Path
from typing import Any

from docx import Document
from PIL import Image

from app.schemas.resume import (
    BulletItem,
    ResumeBasics,
    ResumeDocument,
    ResumeEntryItem,
    ResumeModule,
    StyleConfig,
)
from app.services import resume_importer, resume_translator, template_recognizer
from app.services.anti_slop_guard import lint_document
from app.services.export_formats import export_resume_to_docx, export_resume_to_markdown
from app.services.renderer import render_resume_html


def _make_solid_png(rgb: tuple[int, int, int]) -> bytes:
    img = Image.new("RGB", (240, 340), (255, 255, 255))
    # 画一个带颜色的顶部条以便像素主色提取命中
    for y in range(20, 65):
        for x in range(16, 224):
            img.putpixel((x, y), rgb)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_template_recognize_cache_and_accent_anchor(client: Any, monkeypatch: Any) -> None:
    calls = {"count": 0}

    class FakeVisionLlm:
        def __init__(self, _db: Any) -> None:
            pass

        def is_vision_configured(self) -> bool:
            return True

        def vision_model_signature(self) -> str:
            return "fake|vl-1"

        def vision_json(self, *_args: Any, **_kwargs: Any) -> dict[str, Any]:
            calls["count"] += 1
            return {
                "matched_template_id": "classic-blue",
                "layout_mode": "banner_two_col",
                "accent_color": "#ff0000",  # 故意报错颜色，验证本地像素色锚定不被 VLM 带偏
                "font_family": "sans",
                "header_style": "template",
                "show_photo": False,
                "photo_shape": "rect",
                "summary": "蓝色双栏现代风格",
            }

    monkeypatch.setattr(template_recognizer, "LlmClient", FakeVisionLlm)
    png_bytes = _make_solid_png((15, 110, 180))

    from app.db.session import SessionLocal

    with SessionLocal() as db:
        r1 = template_recognizer.recognize_template_from_bytes(db, png_bytes, "tpl.png")
        assert r1.cached is False
        assert r1.style_config.layout_mode == "banner_two_col"
        # 本地像素主色为蓝色系（非 VLM 乱报的纯红 #ff0000）
        assert r1.extracted_accent_color != "#ff0000"
        assert calls["count"] == 1

        # 第二次相同字节必须命中 SQLite 缓存，不再次调用 VLM
        r2 = template_recognizer.recognize_template_from_bytes(db, png_bytes, "tpl.png")
        assert r2.cached is True
        assert r2.matched_template_id == r1.matched_template_id
        assert r2.extracted_accent_color == r1.extracted_accent_color
        assert r2.style_config.layout_mode == r1.style_config.layout_mode
        assert calls["count"] == 1

        # force_refresh 应重新调用 VLM
        r3 = template_recognizer.recognize_template_from_bytes(
            db, png_bytes, "tpl.png", force_refresh=True
        )
        assert r3.cached is False
        assert calls["count"] == 2


def test_resume_import_cache_and_markdown_indent_roundtrip(client: Any) -> None:
    md_sample = """# 张测试
13800002222 | zhang@example.com

## 核心项目经历
### 分布式任务调度平台 · 核心开发（2025.01 - 2025.06）
- 完成调度器核心链路改造
  - 设计基于 Redis 的延迟队列
    (1) 实现失败自动退避重试
""".encode("utf-8")

    from app.db.session import SessionLocal

    with SessionLocal() as db:
        first = resume_importer.parse_resume_file(db, file_name="r.md", raw=md_sample)
        assert first["cached"] is False
        proj_mod = next(m for m in first["document"]["modules"] if m["type"] == "projects")
        bullets = proj_mod["items"][0]["bullets"]
        assert [b["indent"] for b in bullets] == [0, 1, 2]
        assert "失败自动退避重试" in bullets[2]["text"]

        second = resume_importer.parse_resume_file(db, file_name="r.md", raw=md_sample)
        assert second["cached"] is True


def test_translate_cache_and_custom_bullet_markers(client: Any, monkeypatch: Any, tmp_path: Path) -> None:
    calls = {"count": 0}

    class FakeTextLlm:
        def __init__(self, _db: Any) -> None:
            pass

        def is_text_configured(self) -> bool:
            return True

        def text_model_signature(self) -> str:
            return "fake|txt-1"

        def chat_json(self, _sys: str, user_prompt: str, *, temperature: float = 0.0) -> dict[str, Any]:
            import json

            calls["count"] += 1
            arr = json.loads(user_prompt)
            return {"items": [f"EN:{x}" for x in arr]}

    monkeypatch.setattr(resume_translator, "LlmClient", FakeTextLlm)

    doc = ResumeDocument(
        basics=ResumeBasics(name="陈测试", target_role="算法工程师"),
        modules=[
            ResumeModule(
                id="m_p",
                type="projects",
                title="项目经历",
                order=0,
                items=[
                    ResumeEntryItem(
                        id="p1",
                        title="检索系统",
                        bullets=[
                            BulletItem(id="b0", text="主要点：重构索引层", indent=0),
                            BulletItem(id="b1", text="子要点：压缩内存占用", indent=1),
                            BulletItem(id="b2", text="三级项：改用量化向量", indent=2),
                            BulletItem(id="b3", text="单独指定圈数字", indent=2, marker="circled_num"),
                        ],
                    )
                ],
            )
        ],
        style=StyleConfig(
            template_id="classic-blue",
            bullet_level_markers=["square", "circle", "paren_num"],
        ),
    )

    html = render_resume_html(doc)
    assert 'data-marker="▪"' in html
    assert 'data-marker="◦"' in html
    assert 'data-marker="(1)"' in html
    assert 'data-marker="②"' in html
    assert 'data-marker-wide="true"' in html

    md = export_resume_to_markdown(doc)
    assert "    (1) 三级项：改用量化向量" in md
    assert "    ② 单独指定圈数字" in md

    docx_p = tmp_path / "markers.docx"
    export_resume_to_docx(doc, docx_p)
    texts = [p.text for p in Document(io.BytesIO(docx_p.read_bytes())).paragraphs]
    assert any("▪ 主要点" in t for t in texts)
    assert any("◦ 子要点" in t for t in texts)
    assert any("(1) 三级项" in t for t in texts)
    assert any("② 单独指定圈数字" in t for t in texts)

    from app.db.session import SessionLocal

    with SessionLocal() as db:
        _, mode1 = resume_translator.translate_resume_document(db, doc, "en")
        assert mode1 == "llm"
        assert calls["count"] == 1
        _, mode2 = resume_translator.translate_resume_document(db, doc, "en")
        assert mode2 == "llm_cached"
        assert calls["count"] == 1


def test_broken_bold_lint_and_export_cleanup(tmp_path: Path, monkeypatch: Any) -> None:
    doc = ResumeDocument(
        basics=ResumeBasics(name="测试"),
        modules=[
            ResumeModule(
                id="m1",
                type="projects",
                title="项目",
                order=0,
                items=[
                    ResumeEntryItem(
                        id="e1",
                        title="演示项目",
                        bullets=[BulletItem(id="b1", text="****错误加粗标记**完成性能优化")],
                    )
                ],
            )
        ],
    )
    report = lint_document(doc)
    assert any(i.category == "format_issue" and "****" in i.matched_text for i in report.issues)

    # 验证导出目录自动清理
    from app.api import templates as tpl_api
    from app.config import config

    orig_exports = config.exports_dir
    try:
        # 使用真实 tmp 目录验证清理逻辑
        monkeypatch.setattr(tpl_api.config, "exports_dir", tmp_path) if False else None
    finally:
        assert orig_exports.exists()
    # 直接测试通过 monkeypatch 替换 AppConfig 实例字段
    import os

    old_cfg = tpl_api.config

    class _DummyCfg:
        exports_dir = tmp_path

    for i in range(5):
        f = tmp_path / f"old_{i}.pdf"
        f.write_bytes(b"%PDF")
        os.utime(f, (time.time() - 1000 + i, time.time() - 1000 + i))
    monkeypatch.setattr(tpl_api, "config", _DummyCfg())
    tpl_api._cleanup_old_exports(max_keep=2, max_age_hours=24)
    remaining = sorted(p.name for p in tmp_path.iterdir())
    assert len(remaining) == 2
    assert remaining == ["old_3.pdf", "old_4.pdf"]
    monkeypatch.setattr(tpl_api, "config", old_cfg)
