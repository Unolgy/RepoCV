"""Stage 2 新能力测试：旧简历一键导入、一键中英翻译、全文感知改简历 Agent 与泛岗位关键词。"""

from __future__ import annotations

import io
from unittest.mock import patch

from docx import Document as DocxDocument
from fastapi.testclient import TestClient

from app.services.ats_scorer import extract_jd_keywords


def test_import_resume_document_markdown_and_docx(client: TestClient) -> None:
    md_text = """# 林启航
求职意向：AI 应用工程师
电话：138-1234-5678 | 邮箱：lin@example.com | 现居：上海
GitHub：github.com/lin-demo

## 教育背景
### 斯坦福大学 · 计算机科学 · 本科（2022.09 - 2026.06）
- GPA 3.85 / 4.0

## 专业技能
- **编程语言**：熟练使用 Python、Go、TypeScript

## 核心项目经历
### VectorFlow 检索引擎（2025.01 - 2025.05）
角色：核心开发者 | 仓库：github.com/lin-demo/vectorflow
- **混合召回**：构建关键词与向量双路检索，Recall@5 达 **92%**。
"""
    prev = client.post(
        "/api/v1/resumes/import/document",
        data={"mode": "preview"},
        files={"file": ("old_resume.md", md_text.encode("utf-8"), "text/markdown")},
    )
    assert prev.status_code == 200
    body = prev.json()
    assert body["summary"]["name"] == "林启航"
    assert body["summary"]["module_count"] >= 3
    assert body["summary"]["bullet_count"] >= 1

    # 内存生成真实 DOCX 导入为新版本并清理
    docx = DocxDocument()
    docx.add_paragraph("陈远山")
    docx.add_paragraph("电话：139-9999-8888 邮箱：chen@example.com")
    docx.add_paragraph("教育背景")
    docx.add_paragraph("牛津大学 · 数学 · 本科 2021.09 - 2025.06")
    docx.add_paragraph("专业技能")
    docx.add_paragraph("数据分析：熟练使用 Python、SQL 与 Tableau")
    buf = io.BytesIO()
    docx.save(buf)

    created = client.post(
        "/api/v1/resumes/import/document",
        data={"mode": "new_version", "title": "测试-DOCX导入"},
        files={"file": ("chen.docx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert created.status_code == 200
    ver = created.json()["version"]
    assert ver["title"] == "测试-DOCX导入"
    assert ver["document_json"]["basics"]["name"] == "陈远山"
    client.delete(f"/api/v1/resumes/{ver['id']}")


def test_translate_resume_fallback_and_llm(client: TestClient) -> None:
    # 1. 离线词典兜底翻译为英文版
    resp = client.post(
        "/api/v1/resumes/res_one_page_ai/translate",
        json={"target_lang": "en", "create_new_version": True, "title": "测试-英文版"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["target_lang"] == "en"
    en_doc = body["version"]["document_json"]
    mod_titles = [m["title"] for m in en_doc["modules"]]
    assert "Education" in mod_titles
    assert "Technical Skills" in mod_titles
    edu_mod = next(m for m in en_doc["modules"] if m["type"] == "education")
    assert "Harvard University" in edu_mod["items"][0]["school"]
    client.delete(f"/api/v1/resumes/{body['resume_id']}")

    # 2. Mock LLM 翻译保留加粗与数字
    def fake_chat_json(self, system_prompt, user_prompt, **kwargs):
        import json

        arr = json.loads(user_prompt)
        return {"items": [f"[EN] {s}" for s in arr]}

    with patch("app.services.resume_translator.LlmClient.is_text_configured", return_value=True), patch(
        "app.services.resume_translator.LlmClient.chat_json", fake_chat_json
    ):
        llm_resp = client.post(
            "/api/v1/resumes/res_one_page_ai/translate",
            json={"target_lang": "en", "create_new_version": True, "title": "测试-AI英文版"},
        )
    assert llm_resp.status_code == 200
    lb = llm_resp.json()
    assert lb["translation_mode"] == "llm"
    assert lb["version"]["document_json"]["basics"]["target_role"].startswith("[EN] ")
    client.delete(f"/api/v1/resumes/{lb['resume_id']}")


def test_copilot_patch_batch_and_real_streaming(client: TestClient) -> None:
    # 1. 确定性编辑补丁：「把求职意向改成 XXX」
    with client.stream(
        "POST",
        "/api/v1/copilot/chat/stream",
        json={"resume_id": "res_one_page_ai", "message": "把求职意向改成 AI Agent 架构师"},
    ) as resp:
        assert resp.status_code == 200
        text = "".join(resp.iter_text())
    assert "event: patch_batch" in text
    assert "AI Agent 架构师" in text
    assert "event: done" in text

    # 2. 精简冗长要点批量建议
    with client.stream(
        "POST",
        "/api/v1/copilot/chat/stream",
        json={"resume_id": "res_one_page_ai", "message": "帮我精简冗长要点"},
    ) as resp:
        assert resp.status_code == 200
        text2 = "".join(resp.iter_text())
    assert "event: token" in text2
    assert "event: done" in text2

    # 3. 纯问答走真流式 stream_chat
    with patch("app.services.copilot_service.LlmClient.is_text_configured", return_value=True), patch(
        "app.services.copilot_service.LlmClient.stream_chat",
        return_value=iter(["你好，", "这是", "真流式输出。"]),
    ):
        with client.stream(
            "POST",
            "/api/v1/copilot/chat/stream",
            json={"resume_id": "res_one_page_ai", "message": "评价一下我的技术栈"},
        ) as resp:
            assert resp.status_code == 200
            streamed = "".join(resp.iter_text())
    assert "你好，" in streamed and "真流式输出。" in streamed


def test_ats_keywords_cover_non_backend_roles() -> None:
    jd = "招聘产品与数据分析实习生，熟悉需求分析、PRD、A/B 测试、Tableau、用户增长与转化率漏斗分析，掌握指标体系设计。"
    kws = extract_jd_keywords(jd)
    assert any(k in kws for k in ("产品设计", "需求分析", "PRD", "Tableau", "数据分析", "用户增长", "转化率"))
