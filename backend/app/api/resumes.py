"""Layer 2 多版本简历 CRUD、派生、历史快照、JSON 备份、体检与智能一页 API 路由。"""

from __future__ import annotations

import re
import uuid

from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db.models import FactItem, ResumeSnapshot, ResumeVersion
from app.db.seed import build_sample_resume_document
from app.db.session import get_db
from app.schemas.resume import (
    BulletItem,
    LintReport,
    ResumeDocument,
    ResumeEntryItem,
    ResumeForkRequest,
    ResumeImportPayload,
    ResumeModule,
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


_FACT_TYPE_MODULE_MAP: dict[str, tuple[str, str]] = {
    "education": ("education", "教育背景"),
    "skill": ("skills", "专业技能"),
    "experience": ("experience", "实习经历"),
    "project": ("projects", "核心项目经历"),
    "award": ("awards", "竞赛荣誉"),
    "certification": ("certifications", "证书资质"),
    "metric": ("custom", "量化亮点"),
}


def _build_document_from_facts(
    db: Session,
    fact_ids: list[str],
    style: StyleConfig,
    target_role: str = "",
) -> ResumeDocument:
    """按用户勾选的事实库卡片组装新简历，绝不隐式塞入未勾选的默认资料。"""
    doc = ResumeDocument(style=style)
    ordered_unique = list(dict.fromkeys(fid for fid in fact_ids if fid))
    if not ordered_unique:
        if target_role.strip():
            doc.basics.target_role = target_role.strip()
        return doc

    rows = db.query(FactItem).filter(FactItem.id.in_(ordered_unique)).all()
    by_id = {r.id: r for r in rows}
    modules_by_type: dict[str, ResumeModule] = {}

    def _ensure_module(mod_type: str, title: str) -> ResumeModule:
        mod = modules_by_type.get(mod_type)
        if mod is None:
            mod = ResumeModule(
                id=f"mod_{mod_type}_{uuid.uuid4().hex[:6]}",
                type=mod_type,  # type: ignore[arg-type]
                title=title,
                visible=True,
                order=len(doc.modules),
                items=[],
            )
            modules_by_type[mod_type] = mod
            doc.modules.append(mod)
        return mod

    for fid in ordered_unique:
        fact = by_id.get(fid)
        if fact is None:
            continue
        c = fact.content_json or {}
        if fact.fact_type == "profile":
            for field in (
                "name",
                "target_role",
                "phone",
                "email",
                "location",
                "status_line",
                "gender",
                "age",
                "political_status",
                "tagline",
            ):
                val = str(c.get(field) or "").strip()
                if val:
                    setattr(doc.basics, field, val)
            if fact.id not in doc.basics.fact_refs:
                doc.basics.fact_refs.append(fact.id)
            continue
        if fact.fact_type == "id_photo":
            if fact.asset_id:
                doc.basics.photo_asset_id = fact.asset_id
                doc.style.show_photo = True
            if fact.id not in doc.basics.fact_refs:
                doc.basics.fact_refs.append(fact.id)
            continue

        mod_type, mod_title = _FACT_TYPE_MODULE_MAP.get(fact.fact_type, ("custom", "补充说明"))
        mod = _ensure_module(mod_type, mod_title)
        eid = f"it_{uuid.uuid4().hex[:8]}"
        entry = ResumeEntryItem(
            id=eid,
            title=str(c.get("name") or c.get("company") or fact.title),
            role=str(c.get("role") or ""),
            date_range=str(c.get("date_range") or ""),
            school=str(c.get("school") or ""),
            major=str(c.get("major") or ""),
            degree=str(c.get("degree") or ""),
            detail=str(c.get("detail") or fact.source_excerpt or ""),
            category=str(c.get("category") or ""),
            skills_text=str(c.get("skills_text") or fact.source_excerpt or ""),
            link_display=str(c.get("link_display") or ""),
            link_url=str(c.get("link_url") or ""),
            summary=str(c.get("summary") or ""),
            fact_refs=[fact.id],
        )
        if fact.fact_type == "experience":
            if fact.source_excerpt:
                entry.bullets.append(
                    BulletItem(
                        id=f"b_{eid}_0",
                        text=fact.source_excerpt,
                        fact_refs=[fact.id],
                        has_unconfirmed=fact.has_unconfirmed_metrics,
                    )
                )
        elif fact.fact_type == "project":
            raw_bullets = c.get("star_bullets")
            if isinstance(raw_bullets, list) and raw_bullets:
                for idx, txt in enumerate(raw_bullets):
                    s = str(txt)
                    entry.bullets.append(
                        BulletItem(
                            id=f"b_{eid}_{idx}",
                            text=s,
                            fact_refs=[fact.id],
                            has_unconfirmed=("【待确认】" in s),
                        )
                    )
            elif fact.source_excerpt:
                entry.bullets.append(
                    BulletItem(
                        id=f"b_{eid}_0",
                        text=fact.source_excerpt,
                        fact_refs=[fact.id],
                        has_unconfirmed=fact.has_unconfirmed_metrics,
                    )
                )
        mod.items.append(entry)

    if target_role.strip():
        doc.basics.target_role = target_role.strip()
    return doc


@router.get("/sample-document", response_model=ResumeDocument)
def get_sample_document() -> ResumeDocument:
    """返回标准示例简历文档（无悬空 fact_refs，供空白简历一键填入）。"""
    return build_sample_resume_document()


@router.post("", response_model=ResumeVersionRead, status_code=201)
def create_resume(payload: ResumeVersionCreate, db: Session = Depends(get_db)) -> ResumeVersionRead:
    """新建一份简历版本（支持纯空白、预填标准示例或按勾选资料库组装）。"""
    meta = get_template_meta(payload.template_id)
    style = payload.style_config_json or meta.default_style.model_copy(deep=True)
    if payload.document_json is not None:
        doc = payload.document_json
    elif payload.fact_ids:
        doc = _build_document_from_facts(db, payload.fact_ids, style, payload.target_role)
    elif payload.use_sample:
        doc = build_sample_resume_document()
        if payload.target_role.strip():
            doc.basics.target_role = payload.target_role.strip()
    else:
        doc = ResumeDocument(style=style)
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

    # 仅当当前简历包含非空个人信息时同步回 profile.basics，避免空白简历保存样式时清空已有资料卡
    b = doc.basics
    has_basics_content = any(
        (x or "").strip()
        for x in (b.name, b.target_role, b.phone, b.email, b.location, b.gender, b.age, b.political_status)
    )
    profile_fact = db.query(FactItem).filter(FactItem.canonical_key == "profile.basics").first()
    if profile_fact and has_basics_content:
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

    # 仅当当前简历包含非空个人信息时同步回 profile.basics，避免空白简历保存样式时清空已有资料卡
    b = doc.basics
    has_basics_content = any(
        (x or "").strip()
        for x in (b.name, b.target_role, b.phone, b.email, b.location, b.gender, b.age, b.political_status)
    )
    profile_fact = db.query(FactItem).filter(FactItem.canonical_key == "profile.basics").first()
    if profile_fact and has_basics_content:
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
