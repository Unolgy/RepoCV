"""repocv-mcp FastMCP 标准服务端定义（8 个 Tools + 4 个 Resources）。"""

from __future__ import annotations

from typing import Any

from mcp.server.fastmcp import FastMCP

from app.mcp_server.tools import (
    export_resume_pdf_tool,
    get_applications_summary_resource,
    get_facts_summary_resource,
    get_resumes_resource,
    get_templates_resource,
    ingest_local_folder_tool,
    lint_resume_quality_tool,
    list_job_applications_tool,
    query_fact_vault_tool,
    record_job_application_tool,
    scan_git_repos_tool,
    tailor_resume_for_jd_tool,
)

mcp = FastMCP("repocv-mcp")


@mcp.tool()
def scan_git_repos(
    provider: str,
    target: str,
    mode: str = "inventory",
    repo_names: list[str] | None = None,
    max_tokens_per_repo: int = 12000,
) -> dict[str, Any]:
    """盘点或按上下文预算深读 Git 仓库（provider: github/gitee/local; mode: inventory/deep_read）。"""
    return scan_git_repos_tool(
        provider=provider,
        target=target,
        mode=mode,
        repo_names=repo_names,
        max_tokens_per_repo=max_tokens_per_repo,
    )


@mcp.tool()
def ingest_local_folder(
    folder_path: str,
    recursive: bool = True,
    force_rescan: bool = False,
) -> dict[str, Any]:
    """增量扫描本地资料文件夹（SHA256 去重），提取 PDF/DOCX/MD/证书/成绩单/证件照至事实库。"""
    return ingest_local_folder_tool(
        folder_path=folder_path,
        recursive=recursive,
        force_rescan=force_rescan,
    )


@mcp.tool()
def query_fact_vault(
    fact_type: str | None = None,
    keyword: str | None = None,
    status: str = "all",
    include_conflicts: bool = False,
) -> dict[str, Any]:
    """检索个人事实档案库卡片及可选跨源冲突队列。"""
    return query_fact_vault_tool(
        fact_type=fact_type,
        keyword=keyword,
        status=status,
        include_conflicts=include_conflicts,
    )


@mcp.tool()
def tailor_resume_for_jd(
    base_resume_id: str,
    jd_text: str,
    target_role: str = "",
    target_pages: int = 1,
    create_new_version: bool = True,
) -> dict[str, Any]:
    """按目标岗位 JD 评分重排项目并生成 1/2 页定制简历版本。"""
    return tailor_resume_for_jd_tool(
        base_resume_id=base_resume_id,
        jd_text=jd_text,
        target_role=target_role,
        target_pages=target_pages,
        create_new_version=create_new_version,
    )


@mcp.tool()
def export_resume_pdf(
    resume_id: str,
    output_path: str = "",
    template_id: str = "",
    allow_unconfirmed: bool = False,
) -> dict[str, Any]:
    """导出纯矢量 A4 PDF 并执行 PyMuPDF 页数、毫米尺寸与文本可复制性验收。"""
    return export_resume_pdf_tool(
        resume_id=resume_id,
        output_path=output_path,
        template_id=template_id,
        allow_unconfirmed=allow_unconfirmed,
    )


@mcp.tool()
def lint_resume_quality(resume_id: str) -> dict[str, Any]:
    """体检简历中的【待确认】占位符、源码泄漏、小样本注水与 AI 汇报黑话。"""
    return lint_resume_quality_tool(resume_id=resume_id)


@mcp.tool()
def list_job_applications(
    status: str = "all",
    keyword: str = "",
) -> dict[str, Any]:
    """查询投递追踪看板记录与漏斗统计。"""
    return list_job_applications_tool(status=status, keyword=keyword)


@mcp.tool()
def record_job_application(
    company: str,
    role: str,
    status: str = "applied",
    city: str = "",
    salary_range: str = "",
    job_url: str = "",
    jd_text: str = "",
    resume_id: str = "",
    notes: str = "",
) -> dict[str, Any]:
    """记录新投递到追踪看板（若提供 JD 与简历 ID 则自动计算匹配分）。"""
    return record_job_application_tool(
        company=company,
        role=role,
        status=status,
        city=city,
        salary_range=salary_range,
        job_url=job_url,
        jd_text=jd_text,
        resume_id=resume_id,
        notes=notes,
    )


@mcp.resource("repocv://facts/summary")
def resource_facts_summary() -> str:
    """个人事实档案库汇总统计。"""
    return get_facts_summary_resource()


@mcp.resource("repocv://resumes")
def resource_resumes() -> str:
    """全部简历版本摘要列表。"""
    return get_resumes_resource()


@mcp.resource("repocv://templates")
def resource_templates() -> str:
    """内置 10 套中文 A4 模板元信息。"""
    return get_templates_resource()


@mcp.resource("repocv://applications/summary")
def resource_applications_summary() -> str:
    """投递追踪看板汇总统计。"""
    return get_applications_summary_resource()
