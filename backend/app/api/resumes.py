"""Layer 2 多版本简历 CRUD、派生、历史快照、JSON 备份、体检与智能一页 API 路由。"""

from __future__ import annotations

import re
import uuid

from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db.models import FactItem, ResumeSnapshot, ResumeVersion
from app.db.session import get_db
from app.schemas.resume import (
    LintReport,
    ResumeDocument,
    ResumeForkRequest,
    ResumeImportPayload,
    ResumeSnapshotCreate,
    ResumeSnapshotRead,
    ResumeVersionCreate,
    ResumeVersionRead,
    ResumeVersionSummary,
    ResumeVersionUpdate,
    SmartOnePagePlan,
    SmartOnePageRequest,
    StyleConfig,
)
from app.services.anti_slop_guard import enrich_document_diagnostics, lint_document
from app.services.renderer import get_template_meta
from app.services.resume_importer import parse_resume_file
from app.services.resume_translator import translate_resume_document
from app.services.smart_one_page import build_smart_one_page_plan

router = APIRouter(prefix="/api/v1/resumes", tags=["resumes"])


def _unique_slug(db: Session, raw_title: str) -> str:
    base = re.sub(r"[^a-zA-Z0-9]+", "-", raw_title.lower()).strip("-") or "resume"
    slug = f"{base[:40]}-{uuid.uuid4().hex[:6]}"
    while db.query(ResumeVersion).filter(ResumeVersion.slug == slug).first():
        slug = f"{base[:40]}-{uuid.uuid4().hex[:6]}"
    return slug


def _to_read_model(row: ResumeVersion) -> ResumeVersionRead:
    doc = ResumeDocument.model_validate(row.document_json)
    style = StyleConfig.model_validate(row.style_config_json)
    doc.style = style
    return ResumeVersionRead(
        id=row.id,
        title=row.title,
        slug=row.slug,
        parent_version_id=row.parent_version_id,
        target_role=row.target_role,
        target_pages=row.target_pages,
        is_master=row.is_master,
        template_id=row.template_id,
        style_config_json=style,
        document_json=doc,
        unconfirmed_count=row.unconfirmed_count,
        anti_slop_score=row.anti_slop_score,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.get("", response_model=list[ResumeVersionSummary])
def list_resumes(db: Session = Depends(get_db)) -> list[ResumeVersionSummary]:
    """获取全部简历版本摘要列表。"""
    rows = db.query(ResumeVersion).order_by(ResumeVersion.is_master.desc(), ResumeVersion.updated_at.desc()).all()
    return [ResumeVersionSummary.model_validate(r) for r in rows]


@router.post("", response_model=ResumeVersionRead, status_code=201)
def create_resume(payload: ResumeVersionCreate, db: Session = Depends(get_db)) -> ResumeVersionRead:
    """新建一份简历版本。"""
    meta = get_template_meta(payload.template_id)
    style = payload.style_config_json or meta.default_style.model_copy(deep=True)
    doc = payload.document_json or ResumeDocument(style=style)
    doc.style = style
    doc, report = enrich_document_diagnostics(doc)

    row = ResumeVersion(
        id=f"res_{uuid.uuid4().hex[:10]}",
        title=payload.title,
        slug=_unique_slug(db, payload.title),
        target_role=payload.target_role,
        target_pages=payload.target_pages,
        is_master=payload.is_master,
        template_id=style.template_id,
        style_config_json=style.model_dump(),
        document_json=doc.model_dump(),
        unconfirmed_count=report.unconfirmed_count,
        anti_slop_score=report.score,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _to_read_model(row)


@router.get("/{resume_id}", response_model=ResumeVersionRead)
def get_resume(resume_id: str, db: Session = Depends(get_db)) -> ResumeVersionRead:
    """获取指定简历版本完整数据。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return _to_read_model(row)


@router.put("/{resume_id}", response_model=ResumeVersionRead)
def update_resume(
    resume_id: str,
    payload: ResumeVersionUpdate,
    db: Session = Depends(get_db),
) -> ResumeVersionRead:
    """保存简历版本内容、样式参数并刷新防幻觉与去 AI 味得分。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")

    doc = payload.document_json or ResumeDocument.model_validate(row.document_json)
    style = payload.style_config_json or (
        payload.document_json.style if payload.document_json else StyleConfig.model_validate(row.style_config_json)
    )
    if payload.template_id:
        style.template_id = payload.template_id
    doc.style = style
    doc, report = enrich_document_diagnostics(doc)

    if payload.title is not None:
        row.title = payload.title
    if payload.target_role is not None:
        row.target_role = payload.target_role
    if payload.target_pages is not None:
        row.target_pages = payload.target_pages
    if payload.is_master is not None:
        row.is_master = payload.is_master

    row.template_id = style.template_id
    row.style_config_json = style.model_dump()
    row.document_json = doc.model_dump()
    row.unconfirmed_count = report.unconfirmed_count
    row.anti_slop_score = report.score

    # 将顶部个人信息同步回个人资料库（profile.basics），保持两侧数据一致
    b = doc.basics
    profile_fact = db.query(FactItem).filter(FactItem.canonical_key == "profile.basics").first()
    if profile_fact:
        parts = [p for p in (b.name, b.gender, b.age, b.political_status, b.location, b.target_role, b.phone, b.email) if p]
        profile_fact.title = f"个人基本信息 · {b.name}" if b.name else "个人基本信息"
        profile_fact.content_json = {
            "name": b.name,
            "target_role": b.target_role,
            "phone": b.phone,
            "email": b.email,
            "location": b.location,
            "status_line": b.status_line,
            "gender": b.gender,
            "age": b.age,
            "political_status": b.political_status,
            "tagline": b.tagline,
        }
        profile_fact.source_excerpt = " · ".join(parts)

    db.commit()
    db.refresh(row)
    return _to_read_model(row)


@router.delete("/{resume_id}", status_code=204)
def delete_resume(resume_id: str, db: Session = Depends(get_db)) -> None:
    """删除简历版本（至少保留一份防止工作台空置）。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    if db.query(ResumeVersion).count() <= 1:
        raise HTTPException(status_code=400, detail="至少需要保留一份简历版本")
    db.delete(row)
    db.commit()


@router.post("/{resume_id}/fork", response_model=ResumeVersionRead, status_code=201)
def fork_resume(
    resume_id: str,
    payload: ResumeForkRequest,
    db: Session = Depends(get_db),
) -> ResumeVersionRead:
    """基于现有版本派生岗位定制新版本。"""
    src = db.get(ResumeVersion, resume_id)
    if not src:
        raise HTTPException(status_code=404, detail="源简历版本不存在")

    doc = ResumeDocument.model_validate(src.document_json).model_copy(deep=True)
    style = StyleConfig.model_validate(src.style_config_json).model_copy(deep=True)
    if payload.template_id:
        meta = get_template_meta(payload.template_id)
        style.template_id = meta.id
        style.accent_color = meta.default_accent
    if payload.target_role is not None:
        doc.basics.target_role = payload.target_role
    doc.style = style
    doc, report = enrich_document_diagnostics(doc)

    child = ResumeVersion(
        id=f"res_{uuid.uuid4().hex[:10]}",
        title=payload.title,
        slug=_unique_slug(db, payload.title),
        parent_version_id=src.id,
        target_role=payload.target_role if payload.target_role is not None else src.target_role,
        target_pages=payload.target_pages if payload.target_pages is not None else src.target_pages,
        is_master=False,
        template_id=style.template_id,
        style_config_json=style.model_dump(),
        document_json=doc.model_dump(),
        unconfirmed_count=report.unconfirmed_count,
        anti_slop_score=report.score,
    )
    db.add(child)
    db.commit()
    db.refresh(child)
    return _to_read_model(child)


@router.get("/{resume_id}/snapshots", response_model=list[ResumeSnapshotRead])
def list_snapshots(resume_id: str, db: Session = Depends(get_db)) -> list[ResumeSnapshotRead]:
    """获取指定版本的持久化历史快照列表。"""
    if not db.get(ResumeVersion, resume_id):
        raise HTTPException(status_code=404, detail="简历版本不存在")
    rows = (
        db.query(ResumeSnapshot)
        .filter(ResumeSnapshot.resume_id == resume_id)
        .order_by(ResumeSnapshot.created_at.desc())
        .all()
    )
    return [ResumeSnapshotRead.model_validate(r) for r in rows]


@router.post("/{resume_id}/snapshots", response_model=ResumeSnapshotRead, status_code=201)
def create_snapshot(
    resume_id: str,
    payload: ResumeSnapshotCreate,
    db: Session = Depends(get_db),
) -> ResumeSnapshotRead:
    """为当前简历打点生成持久化快照。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    snap = ResumeSnapshot(
        id=f"snap_{uuid.uuid4().hex[:10]}",
        resume_id=row.id,
        label=payload.label,
        template_id=row.template_id,
        style_config_json=dict(row.style_config_json),
        document_json=dict(row.document_json),
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)
    return ResumeSnapshotRead.model_validate(snap)


@router.get("/{resume_id}/snapshots/{snapshot_id}")
def get_snapshot_detail(
    resume_id: str,
    snapshot_id: str,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """获取单条历史快照的完整内容（供版本对比与预览）。"""
    snap = (
        db.query(ResumeSnapshot)
        .filter(ResumeSnapshot.id == snapshot_id, ResumeSnapshot.resume_id == resume_id)
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="历史快照不存在")
    return {
        "id": snap.id,
        "resume_id": snap.resume_id,
        "label": snap.label,
        "template_id": snap.template_id,
        "style_config_json": snap.style_config_json,
        "document_json": snap.document_json,
        "created_at": snap.created_at.isoformat() if snap.created_at else "",
    }


@router.post("/{resume_id}/snapshots/{snapshot_id}/restore", response_model=ResumeVersionRead)
def restore_snapshot(
    resume_id: str,
    snapshot_id: str,
    db: Session = Depends(get_db),
) -> ResumeVersionRead:
    """一键回滚至指定持久化快照。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    snap = db.get(ResumeSnapshot, snapshot_id)
    if not snap or snap.resume_id != row.id:
        raise HTTPException(status_code=404, detail="历史快照不存在")

    doc = ResumeDocument.model_validate(snap.document_json)
    style = StyleConfig.model_validate(snap.style_config_json)
    doc.style = style
    doc, report = enrich_document_diagnostics(doc)

    row.template_id = style.template_id
    row.style_config_json = style.model_dump()
    row.document_json = doc.model_dump()
    row.unconfirmed_count = report.unconfirmed_count
    row.anti_slop_score = report.score

    # 将顶部个人信息同步回个人资料库（profile.basics），保持两侧数据一致
    b = doc.basics
    profile_fact = db.query(FactItem).filter(FactItem.canonical_key == "profile.basics").first()
    if profile_fact:
        parts = [p for p in (b.name, b.gender, b.age, b.political_status, b.location, b.target_role, b.phone, b.email) if p]
        profile_fact.title = f"个人基本信息 · {b.name}" if b.name else "个人基本信息"
        profile_fact.content_json = {
            "name": b.name,
            "target_role": b.target_role,
            "phone": b.phone,
            "email": b.email,
            "location": b.location,
            "status_line": b.status_line,
            "gender": b.gender,
            "age": b.age,
            "political_status": b.political_status,
            "tagline": b.tagline,
        }
        profile_fact.source_excerpt = " · ".join(parts)

    db.commit()
    db.refresh(row)
    return _to_read_model(row)


@router.get("/{resume_id}/export/json", response_model=ResumeImportPayload)
def export_resume_json(resume_id: str, db: Session = Depends(get_db)) -> ResumeImportPayload:
    """导出标准 Resume JSON 备份文件。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    style = StyleConfig.model_validate(row.style_config_json)
    doc = ResumeDocument.model_validate(row.document_json)
    doc.style = style
    return ResumeImportPayload(
        title=row.title,
        target_role=row.target_role,
        target_pages=row.target_pages,
        document=doc,
        style=style,
    )


@router.post("/import/json", response_model=ResumeVersionRead, status_code=201)
def import_resume_json(payload: ResumeImportPayload, db: Session = Depends(get_db)) -> ResumeVersionRead:
    """从 JSON 备份导入创建新简历版本。"""
    doc = payload.document.model_copy(deep=True)
    style = (payload.style or doc.style).model_copy(deep=True)
    doc.style = style
    doc, report = enrich_document_diagnostics(doc)

    row = ResumeVersion(
        id=f"res_{uuid.uuid4().hex[:10]}",
        title=payload.title,
        slug=_unique_slug(db, payload.title),
        target_role=payload.target_role,
        target_pages=payload.target_pages,
        is_master=False,
        template_id=style.template_id,
        style_config_json=style.model_dump(),
        document_json=doc.model_dump(),
        unconfirmed_count=report.unconfirmed_count,
        anti_slop_score=report.score,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _to_read_model(row)


@router.post("/import/document")
async def import_resume_document(
    file: UploadFile = File(...),
    mode: str = Form("preview"),
    resume_id: str | None = Form(None),
    title: str | None = Form(None),
    force_refresh: bool = Form(False),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """一键解析旧简历（PDF / DOCX / Markdown / TXT）为完整结构化 ResumeDocument。"""
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传文件为空")
    file_name = file.filename or "resume.md"
    try:
        result = parse_resume_file(
            db, file_name=file_name, raw=raw, force_refresh=force_refresh
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    doc = ResumeDocument.model_validate(result["document"])
    if mode == "preview":
        return result

    if mode == "overwrite":
        if not resume_id:
            raise HTTPException(status_code=400, detail="覆盖模式需要指定 resume_id")
        target = db.get(ResumeVersion, resume_id)
        if not target:
            raise HTTPException(status_code=404, detail="目标简历版本不存在")
        keep_style = StyleConfig.model_validate(target.style_config_json)
        doc.style = keep_style
        doc, report = enrich_document_diagnostics(doc)
        target.document_json = doc.model_dump()
        target.unconfirmed_count = report.unconfirmed_count
        target.anti_slop_score = report.score
        db.commit()
        db.refresh(target)
        return {**result, "version": _to_read_model(target).model_dump(mode="json")}

    ver_title = (title or "").strip() or f"{file_name.rsplit('.', 1)[0]}（导入版）"
    doc, report = enrich_document_diagnostics(doc)
    row = ResumeVersion(
        id=f"res_{uuid.uuid4().hex[:10]}",
        title=ver_title[:160],
        slug=_unique_slug(db, ver_title),
        target_role=doc.basics.target_role,
        target_pages=1,
        is_master=False,
        template_id=doc.style.template_id,
        style_config_json=doc.style.model_dump(),
        document_json=doc.model_dump(),
        unconfirmed_count=report.unconfirmed_count,
        anti_slop_score=report.score,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {**result, "version": _to_read_model(row).model_dump(mode="json")}


class TranslateResumeRequest(BaseModel):
    """整份简历中英双语翻译请求。"""

    target_lang: str = "en"
    create_new_version: bool = True
    title: str | None = None


@router.post("/{resume_id}/translate")
def translate_resume_endpoint(
    resume_id: str,
    payload: TranslateResumeRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """一键翻译整份简历为英文或中文，默认派生关联新版本。"""
    if payload.target_lang not in ("en", "zh"):
        raise HTTPException(status_code=400, detail="target_lang 仅支持 en 或 zh")
    src = db.get(ResumeVersion, resume_id)
    if not src:
        raise HTTPException(status_code=404, detail="简历版本不存在")

    doc = ResumeDocument.model_validate(src.document_json)
    translated_doc, mode = translate_resume_document(db, doc, payload.target_lang)  # type: ignore[arg-type]
    translated_doc, report = enrich_document_diagnostics(translated_doc)

    default_title = (
        f"{src.title} (English)" if payload.target_lang == "en" else f"{src.title}（中文版）"
    )
    new_title = (payload.title or "").strip() or default_title

    if payload.create_new_version:
        target = ResumeVersion(
            id=f"res_{uuid.uuid4().hex[:10]}",
            title=new_title[:160],
            slug=_unique_slug(db, new_title),
            parent_version_id=src.id,
            target_role=translated_doc.basics.target_role or src.target_role,
            target_pages=src.target_pages,
            is_master=False,
            template_id=translated_doc.style.template_id,
            style_config_json=translated_doc.style.model_dump(),
            document_json=translated_doc.model_dump(),
            unconfirmed_count=report.unconfirmed_count,
            anti_slop_score=report.score,
        )
        db.add(target)
    else:
        src.document_json = translated_doc.model_dump()
        src.target_role = translated_doc.basics.target_role or src.target_role
        src.unconfirmed_count = report.unconfirmed_count
        src.anti_slop_score = report.score
        target = src

    db.commit()
    db.refresh(target)
    return {
        "resume_id": target.id,
        "title": target.title,
        "target_lang": payload.target_lang,
        "translation_mode": mode,
        "version": _to_read_model(target).model_dump(mode="json"),
    }


@router.post("/{resume_id}/lint", response_model=LintReport)
def lint_resume(resume_id: str, db: Session = Depends(get_db)) -> LintReport:
    """执行防幻觉【待确认】与反 AI 扫描味实时体检。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc = ResumeDocument.model_validate(row.document_json)
    return lint_document(doc)


@router.post("/{resume_id}/smart-one-page/plan", response_model=SmartOnePagePlan)
def plan_smart_one_page(
    resume_id: str,
    payload: SmartOnePageRequest,
    db: Session = Depends(get_db),
) -> SmartOnePagePlan:
    """计算 L1 无损样式收敛方案与 L2 孤字压行建议。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc = ResumeDocument.model_validate(row.document_json)
    return build_smart_one_page_plan(
        doc,
        content_height_mm=payload.content_height_mm,
        target_pages=payload.target_pages,
        style_override=payload.style or StyleConfig.model_validate(row.style_config_json),
    )
