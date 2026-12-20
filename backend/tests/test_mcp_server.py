"""repocv-mcp FastMCP 服务端注册清单与工具调用端到端测试。"""

from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path

from app.mcp_server.server import mcp
from app.mcp_server.tools import (
    export_resume_pdf_tool,
    ingest_local_folder_tool,
    lint_resume_quality_tool,
    query_fact_vault_tool,
    scan_git_repos_tool,
    tailor_resume_for_jd_tool,
)


def test_mcp_registers_six_tools_and_three_resources() -> None:
    tools = asyncio.run(mcp.list_tools())
    resources = asyncio.run(mcp.list_resources())
    tool_names = {t.name for t in tools}
    resource_uris = {str(r.uri) for r in resources}

    assert {
        "scan_git_repos",
        "ingest_local_folder",
        "query_fact_vault",
        "tailor_resume_for_jd",
        "export_resume_pdf",
        "lint_resume_quality",
    }.issubset(tool_names)
    assert {
        "repocv://facts/summary",
        "repocv://resumes",
        "repocv://templates",
    }.issubset(resource_uris)


def test_mcp_tools_end_to_end(tmp_path: Path) -> None:
    # 1. query_fact_vault
    vault = query_fact_vault_tool(include_conflicts=True)
    assert vault["ok"] is True
    assert vault["count"] >= 10
    assert "conflicts" in vault

    # 2. scan_git_repos (local inventory)
    repo_dir = tmp_path / "mcp_repo"
    repo_dir.mkdir()
    (repo_dir / "README.md").write_text("# MCP Demo\nTest repository\n", encoding="utf-8")
    (repo_dir / "main.py").write_text("print('ok')\n" * 120, encoding="utf-8")
    subprocess.run(["git", "init", str(repo_dir)], check=True, capture_output=True)
    scan_res = scan_git_repos_tool(provider="local", target=str(repo_dir), mode="inventory")
    assert scan_res["ok"] is True
    assert scan_res["count"] == 1

    # 3. ingest_local_folder
    docs_dir = tmp_path / "mcp_docs"
    docs_dir.mkdir()
    (docs_dir / "note.md").write_text("# 压测笔记\n吞吐达到 6400 QPS。", encoding="utf-8")
    ingest_res = ingest_local_folder_tool(folder_path=str(docs_dir))
    assert ingest_res["ok"] is True
    assert ingest_res["parsed_count"] == 1

    # 4. lint_resume_quality
    lint_res = lint_resume_quality_tool("res_one_page_ai")
    assert lint_res["ok"] is True
    assert lint_res["score"] >= 80

    # 5. tailor_resume_for_jd
    tailor_res = tailor_resume_for_jd_tool(
        base_resume_id="res_one_page_ai",
        jd_text="熟悉 Python FastAPI Redis Kafka RAG 混合检索与分布式高并发后端开发",
        target_role="MCP 定向后端",
        target_pages=1,
        create_new_version=True,
    )
    assert tailor_res["ok"] is True
    new_resume_id = tailor_res["resume_id"]

    # 6. export_resume_pdf
    out_pdf = tmp_path / "mcp_export.pdf"
    pdf_res = export_resume_pdf_tool(
        resume_id=new_resume_id,
        output_path=str(out_pdf),
        template_id="classic-blue",
    )
    assert pdf_res["ok"] is True
    assert out_pdf.is_file() and out_pdf.stat().st_size > 5000
    assert pdf_res["verify"]["total_text_chars"] > 200
    assert json.dumps(pdf_res["verify"])
