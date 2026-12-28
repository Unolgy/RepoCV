"""repocv-mcp 核心工具函数（供 FastMCP 服务端与 pytest 共同复用）。"""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy import or_

from app.config import config
from app.db.models import FactConflict, FactItem, GitRepository, IngestedAsset, JobApplication, ResumeVersion
from app.db.seed import seed_if_empty
from app.db.session import SessionLocal, init_db
from app.schemas.career import TailorResumeRequest
from app.schemas.resume import ResumeDocument, StyleConfig
from app.services.anti_slop_guard import lint_document
from app.services.ats_scorer import score_jd_match
from app.services.career_service import tailor_resume_for_jd as _tailor_service
from app.services.fact_merger import build_conflict_read
from app.services.folder_ingestor import collect_files_from_path, execute_folder_scan_batch
from app.services.git_agent import execute_git_deep_read_batch
from app.services.git_scanner import normalize_local_path, run_git_inventory
from app.services.pdf_exporter import export_html_to_pdf
from app.services.renderer import file_to_data_uri, load_template_manifest, render_resume_html


def _ensure_ready() -> None:
    """确保 SQLite 表结构与演示种子数据在首次调用时就绪。"""
    config.ensure_dirs()
    init_db()
    with SessionLocal() as db:
        seed_if_empty(db)


def scan_git_repos_tool(
    provider: str,
    target: str,
    mode: str = "inventory",
    repo_names: list[str] | None = None,
    max_tokens_per_repo: int = 12000,
) -> dict[str, Any]:
    """盘点或按预算深读 Git 仓库（支持 github / gitee / local）。"""
    _ensure_ready()
    if provider not in ("github", "gitee", "local"):
        return {"ok": False, "error": f"不支持的 provider：{provider}"}

    with SessionLocal() as db:
        repos = run_git_inventory(db, provider=provider, target=target)  # type: ignore[arg-type]
        if mode != "deep_read":
            return {
                "ok": True,
                "mode": "inventory",
                "count": len(repos),
                "repos": [
                    {
                        "id": r.id,
                        "full_name": r.full_name,
                        "tier": r.tier,
                        "tier_reason": r.tier_reason,
                        "loc_estimate": r.loc_estimate,
                        "languages": r.languages_json,
                    }
                    for r in repos
                ],
            }

        if repo_names:
            wanted = {n.lower() for n in repo_names}
            selected_ids = [
                r.id for r in repos if r.full_name.lower() in wanted or r.full_name.split("/")[-1].lower() in wanted
            ]
        else:
            selected_ids = [r.id for r in repos if r.tier == "S"] or [r.id for r in repos[:2]]

    if not selected_ids:
        return {"ok": True, "mode": "deep_read", "repos_succeeded": 0, "facts_created": 0, "events": []}

    events: list[dict[str, Any]] = []

    def _collect(ev_type: str, payload: dict[str, Any], **_kw: Any) -> None:
        events.append({"event": ev_type, **payload})

    summary = execute_git_deep_read_batch(selected_ids, max_tokens_per_repo, _collect)
    return {
        "ok": True,
        "mode": "deep_read",
        **summary,
        "selected_repo_count": len(selected_ids),
        "events_count": len(events),
    }


def ingest_local_folder_tool(
    folder_path: str,
    recursive: bool = True,
    force_rescan: bool = False,
) -> dict[str, Any]:
    """扫描本地个人资料文件夹（SHA256 增量去重 + PDF/DOCX/MD/图片分流提取）。"""
    _ensure_ready()
    entries = collect_files_from_path(folder_path, recursive=recursive)
    if not entries:
        return {"ok": True, "files_total": 0, "parsed_count": 0, "cached_skipped": 0, "facts_created": 0}

    events: list[dict[str, Any]] = []

    def _collect(ev_type: str, payload: dict[str, Any], **_kw: Any) -> None:
        events.append({"event": ev_type, **payload})

    summary = execute_folder_scan_batch(entries, force_rescan=force_rescan, emit=_collect)
    conflicts_detected = sum(1 for e in events if e.get("event") == "conflict_detected")
    return {
        "ok": True,
        **summary,
        "conflicts_detected": conflicts_detected,
    }


def query_fact_vault_tool(
    fact_type: str | None = None,
    keyword: str | None = None,
    status: str = "all",
    include_conflicts: bool = False,
) -> dict[str, Any]:
    """检索 Layer 1 个人事实档案库与可选未解决冲突列表。"""
    _ensure_ready()
    with SessionLocal() as db:
        q = db.query(FactItem)
        if fact_type and fact_type != "all":
            q = q.filter(FactItem.fact_type == fact_type)
        if status and status != "all":
            q = q.filter(FactItem.verification_status == status)
        if keyword and keyword.strip():
            kw = f"%{keyword.strip()}%"
            q = q.filter(
                or_(
                    FactItem.title.ilike(kw),
                    FactItem.source_ref.ilike(kw),
                    FactItem.source_excerpt.ilike(kw),
                )
            )
        rows = q.order_by(FactItem.updated_at.desc()).limit(100).all()
        result: dict[str, Any] = {
            "ok": True,
            "count": len(rows),
            "facts": [
                {
                    "id": r.id,
                    "fact_type": r.fact_type,
                    "title": r.title,
                    "source_type": r.source_type,
                    "source_ref": r.source_ref,
                    "source_excerpt": r.source_excerpt,
                    "verification_status": r.verification_status,
                    "has_unconfirmed_metrics": r.has_unconfirmed_metrics,
                    "confidence": r.confidence,
                }
                for r in rows
            ],
        }
        if include_conflicts:
            open_conflicts = db.query(FactConflict).filter(FactConflict.status == "open").all()
            result["conflicts"] = [build_conflict_read(db, c).model_dump(mode="json") for c in open_conflicts]
        return result


def tailor_resume_for_jd_tool(
    base_resume_id: str,
    jd_text: str,
    target_role: str = "",
    target_pages: int = 1,
    create_new_version: bool = True,
) -> dict[str, Any]:
    """按目标岗位 JD 定制并重排 1/2 页简历版本。"""
    _ensure_ready()
    with SessionLocal() as db:
        res = _tailor_service(
            db,
            base_resume_id,
            TailorResumeRequest(
                jd_text=jd_text,
                target_role=target_role,
                target_pages=max(1, min(2, int(target_pages))),
                create_new_version=create_new_version,
            ),
        )
        return {"ok": True, **res.model_dump(mode="json")}


def lint_resume_quality_tool(resume_id: str) -> dict[str, Any]:
    """体检简历中的【待确认】占位符、源码泄漏与 AI 汇报黑话。"""
    _ensure_ready()
    with SessionLocal() as db:
        row = db.get(ResumeVersion, resume_id)
        if not row:
            return {"ok": False, "error": f"简历版本不存在：{resume_id}"}
        doc = ResumeDocument.model_validate(row.document_json)
        report = lint_document(doc)
        return {"ok": True, "resume_id": resume_id, **report.model_dump()}


def export_resume_pdf_tool(
    resume_id: str,
    output_path: str = "",
    template_id: str = "",
    allow_unconfirmed: bool = False,
) -> dict[str, Any]:
    """导出纯矢量 A4 PDF 并执行 PyMuPDF 自动验页。"""
    _ensure_ready()
    with SessionLocal() as db:
        row = db.get(ResumeVersion, resume_id)
        if not row:
            return {"ok": False, "error": f"简历版本不存在：{resume_id}"}
        doc = ResumeDocument.model_validate(row.document_json)
        lint = lint_document(doc)
        if lint.unconfirmed_count > 0 and not allow_unconfirmed:
            return {
                "ok": False,
                "blocked_by_unconfirmed": True,
                "unconfirmed_count": lint.unconfirmed_count,
                "error": f"检测到 {lint.unconfirmed_count} 处【待确认】指标，请核实后或显式传入 allow_unconfirmed=True。",
            }

        style = StyleConfig.model_validate(row.style_config_json)
        if template_id:
            style.template_id = template_id  # type: ignore[assignment]

        photo_uri = None
        if doc.basics.photo_asset_id:
            asset = db.get(IngestedAsset, doc.basics.photo_asset_id)
            if asset:
                photo_uri = file_to_data_uri(Path(asset.cropped_path or asset.stored_path))

        html_text = render_resume_html(
            doc,
            style,
            title=row.title,
            editable=False,
            highlight_unconfirmed=False,
            photo_data_uri=photo_uri,
        )
        out_pdf = (
            normalize_local_path(output_path)
            if output_path.strip()
            else (config.exports_dir / f"{row.id}_{uuid.uuid4().hex[:8]}.pdf")
        )
        verify = export_html_to_pdf(html_text, out_pdf, expected_pages=row.target_pages)
        return {
            "ok": True,
            "pdf_path": str(out_pdf.resolve()),
            "verify": verify.model_dump(),
        }


def get_facts_summary_resource() -> str:
    """MCP Resource: repocv://facts/summary。"""
    _ensure_ready()
    with SessionLocal() as db:
        total = db.query(FactItem).count()
        verified = db.query(FactItem).filter(FactItem.verification_status == "verified").count()
        open_conflicts = db.query(FactConflict).filter(FactConflict.status == "open").count()
        repos = db.query(GitRepository).count()
        return json.dumps(
            {
                "facts_total": total,
                "facts_verified": verified,
                "open_conflicts": open_conflicts,
                "git_repositories": repos,
            },
            ensure_ascii=False,
            indent=2,
        )


def get_resumes_resource() -> str:
    """MCP Resource: repocv://resumes。"""
    _ensure_ready()
    with SessionLocal() as db:
        rows = db.query(ResumeVersion).order_by(ResumeVersion.updated_at.desc()).all()
        return json.dumps(
            [
                {
                    "id": r.id,
                    "title": r.title,
                    "target_role": r.target_role,
                    "target_pages": r.target_pages,
                    "template_id": r.template_id,
                    "unconfirmed_count": r.unconfirmed_count,
                    "anti_slop_score": r.anti_slop_score,
                }
                for r in rows
            ],
            ensure_ascii=False,
            indent=2,
        )


def get_templates_resource() -> str:
    """MCP Resource: repocv://templates。"""
    return json.dumps([t.model_dump() for t in load_template_manifest()], ensure_ascii=False, indent=2)


def _build_application_stats(rows: list[JobApplication]) -> dict[str, Any]:
    by_status: dict[str, int] = {}
    scores: list[int] = []
    for r in rows:
        by_status[r.status] = by_status.get(r.status, 0) + 1
        if r.match_score is not None:
            scores.append(int(r.match_score))
    total = len(rows)
    interview_count = (
        by_status.get("interview_1", 0)
        + by_status.get("interview_2", 0)
        + by_status.get("hr", 0)
        + by_status.get("offer", 0)
    )
    offer_count = by_status.get("offer", 0)
    interview_rate = round((interview_count / total) * 100, 1) if total > 0 else 0.0
    avg_match_score = round(sum(scores) / len(scores), 1) if scores else None
    return {
        "total": total,
        "by_status": by_status,
        "interview_count": interview_count,
        "offer_count": offer_count,
        "interview_rate": interview_rate,
        "avg_match_score": avg_match_score,
    }


def list_job_applications_tool(
    status: str = "all",
    keyword: str = "",
) -> dict[str, Any]:
    """列出投递追踪看板记录与漏斗统计。"""
    _ensure_ready()
    with SessionLocal() as db:
        all_rows = db.query(JobApplication).order_by(JobApplication.updated_at.desc()).all()
        stats = _build_application_stats(all_rows)
        rows = all_rows
        if status and status != "all":
            if status == "interviewing":
                rows = [r for r in rows if r.status in ("interview_1", "interview_2", "hr")]
            else:
                rows = [r for r in rows if r.status == status]
        if keyword.strip():
            kw = keyword.strip().lower()
            rows = [
                r
                for r in rows
                if kw in r.company.lower()
                or kw in r.role.lower()
                or kw in (r.city or "").lower()
                or kw in (r.notes or "").lower()
            ]
        return {
            "ok": True,
            "count": len(rows),
            "stats": stats,
            "items": [
                {
                    "id": r.id,
                    "company": r.company,
                    "role": r.role,
                    "city": r.city,
                    "salary_range": r.salary_range,
                    "status": r.status,
                    "match_score": r.match_score,
                    "resume_id": r.resume_id,
                    "resume_title_snapshot": r.resume_title_snapshot,
                    "next_interview_at": r.next_interview_at,
                    "job_url": r.job_url,
                    "notes": r.notes,
                }
                for r in rows
            ],
        }


def record_job_application_tool(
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
    """新增一条投递记录到追踪看板（若提供 JD 与简历 ID 则自动计算匹配分）。"""
    _ensure_ready()
    valid_statuses = {
        "wishlist",
        "applied",
        "oa",
        "interview_1",
        "interview_2",
        "hr",
        "offer",
        "rejected",
    }
    clean_status = status if status in valid_statuses else "applied"
    if not company.strip() or not role.strip():
        return {"ok": False, "error": "company 与 role 不能为空"}

    with SessionLocal() as db:
        resume_row = db.get(ResumeVersion, resume_id) if resume_id.strip() else None
        match_score: int | None = None
        resume_title = ""
        if resume_row:
            resume_title = resume_row.title
            if jd_text.strip():
                rep = score_jd_match(db, resume_row, jd_text, role, persist=False)
                match_score = int(rep.overall_score)

        app_row = JobApplication(
            id=f"app_{uuid.uuid4().hex[:10]}",
            company=company.strip()[:160],
            role=role.strip()[:160],
            city=city.strip()[:80],
            salary_range=salary_range.strip()[:80],
            job_url=job_url.strip(),
            jd_text=jd_text.strip(),
            resume_id=resume_row.id if resume_row else None,
            resume_title_snapshot=resume_title,
            status=clean_status,
            match_score=match_score,
            notes=notes.strip(),
        )
        db.add(app_row)
        db.commit()
        db.refresh(app_row)
        return {
            "ok": True,
            "application": {
                "id": app_row.id,
                "company": app_row.company,
                "role": app_row.role,
                "status": app_row.status,
                "match_score": app_row.match_score,
                "resume_id": app_row.resume_id,
                "resume_title_snapshot": app_row.resume_title_snapshot,
            },
        }


def get_applications_summary_resource() -> str:
    """MCP Resource: repocv://applications/summary。"""
    _ensure_ready()
    with SessionLocal() as db:
        rows = db.query(JobApplication).all()
        return json.dumps(_build_application_stats(rows), ensure_ascii=False, indent=2)
