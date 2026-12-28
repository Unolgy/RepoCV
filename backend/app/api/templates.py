"""模板清单、SSOT HTML 预览、矢量 A4 PDF 导出与独立可编辑 HTML 路由。"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import CustomTemplate, IngestedAsset, ResumeVersion
from app.db.session import get_db
from app.schemas.resume import ResumeDocument, StyleConfig
from app.schemas.template import (
    CustomTemplateCreate,
    CustomTemplateRead,
    PdfExportResponse,
    TemplateMeta,
    TemplateRecognizeResponse,
)
from app.services.anti_slop_guard import lint_document
from app.services.export_formats import (
    apply_privacy_mask,
    export_resume_to_docx,
    export_resume_to_markdown,
    pdf_to_highres_png,
)
from app.services.pdf_exporter import export_html_to_pdf
from app.services.renderer import file_to_data_uri, load_template_manifest, render_resume_html
from app.services.template_recognizer import recognize_template_from_bytes

router = APIRouter(prefix="/api/v1", tags=["templates"])


def _safe_filename(name: str, ext: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", name).strip() or "resume"
    return f"{cleaned[:60]}.{ext}"


def _cleanup_old_exports(max_keep: int = 30, max_age_hours: int = 24) -> None:
    """自动清理过期或超出保留上限的临时导出文件，避免 data/exports 目录膨胀。"""
    try:
        files = [p for p in config.exports_dir.iterdir() if p.is_file()]
    except OSError:
        return
    if len(files) <= max_keep:
        cutoff = time.time() - max_age_hours * 3600
        for p in files:
            try:
                if p.stat().st_mtime < cutoff:
                    p.unlink(missing_ok=True)
            except OSError:
                pass
        return

    files.sort(key=lambda p: p.stat().st_mtime if p.exists() else 0.0, reverse=True)
    cutoff = time.time() - max_age_hours * 3600
    for idx, p in enumerate(files):
        try:
            if idx >= max_keep or p.stat().st_mtime < cutoff:
                p.unlink(missing_ok=True)
        except OSError:
            pass


def _make_asset_resolver(db: Session):
    def _resolve(asset_id: str) -> str | None:
        asset = db.get(IngestedAsset, asset_id)
        if not asset:
            return None
        path = Path(asset.stored_path)
        return file_to_data_uri(path)

    return _resolve


def _resolve_photo_path(db: Session, photo_asset_id: str | None) -> Path | None:
    if not photo_asset_id:
        return None
    asset = db.get(IngestedAsset, photo_asset_id)
    if not asset:
        return None
    path = Path(asset.cropped_path or asset.stored_path)
    return path if path.is_file() else None


def _resolve_photo_data_uri(db: Session, photo_asset_id: str | None) -> str | None:
    path = _resolve_photo_path(db, photo_asset_id)
    return file_to_data_uri(path) if path else None


def _prepare_doc_for_export(
    db: Session,
    row: ResumeVersion,
    *,
    template_id: str | None = None,
    privacy_mask: bool = False,
    mask_identity: bool = False,
) -> tuple[ResumeDocument, StyleConfig, Path | None, str]:
    doc = ResumeDocument.model_validate(row.document_json)
    style = StyleConfig.model_validate(row.style_config_json)
    if template_id:
        style.template_id = template_id  # type: ignore[assignment]
    doc.style = style
    if privacy_mask:
        doc = apply_privacy_mask(doc, mask_identity=mask_identity)
    photo_path = _resolve_photo_path(db, doc.basics.photo_asset_id)
    name_suffix = "-脱敏版" if privacy_mask else ""
    return doc, style, photo_path, name_suffix


@router.get("/templates", response_model=list[TemplateMeta])
def list_templates() -> list[TemplateMeta]:
    """返回内置中文 A4 模板元信息与默认色板。"""
    return load_template_manifest()


@router.post("/templates/recognize-style", response_model=TemplateRecognizeResponse)
def recognize_template_style(
    file: UploadFile = File(...),
    force_refresh: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> TemplateRecognizeResponse:
    """上传简历 PDF 或图片，自动识别主色调、版式骨架与排版参数（默认命中 SQLite 缓存）。"""
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="文件大小不能超过 15MB")
    try:
        return recognize_template_from_bytes(
            db, raw, file.filename or "template.png", force_refresh=force_refresh
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"识别模板失败：{exc}") from exc


@router.post("/resumes/{resume_id}/render-html", response_class=HTMLResponse)
def preview_resume_html(
    resume_id: str,
    template_id: str | None = Query(default=None),
    highlight_unconfirmed: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> HTMLResponse:
    """渲染指定简历版本的 SSOT 纯净 A4 HTML。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc = ResumeDocument.model_validate(row.document_json)
    style = StyleConfig.model_validate(row.style_config_json)
    if template_id:
        style.template_id = template_id  # type: ignore[assignment]
    photo_uri = _resolve_photo_data_uri(db, doc.basics.photo_asset_id)
    html_text = render_resume_html(
        doc,
        style,
        title=row.title,
        highlight_unconfirmed=highlight_unconfirmed,
        photo_data_uri=photo_uri,
        asset_resolver=_make_asset_resolver(db),
    )
    return HTMLResponse(content=html_text)


def _render_pdf_preview_thumbnails(pdf_path: Path, export_id: str, max_pages: int = 6) -> list[str]:
    """使用 PyMuPDF 渲染前 max_pages 页低开销缩略图 PNG 供导出弹窗即时预览。"""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # type: ignore

    urls: list[str] = []
    doc = pymupdf.open(str(pdf_path))
    try:
        for idx, page in enumerate(doc, start=1):
            if idx > max_pages:
                break
            pix = page.get_pixmap(dpi=120)
            thumb_name = f"{export_id}_p{idx}.png"
            thumb_path = config.exports_dir / thumb_name
            pix.save(str(thumb_path))
            urls.append(f"/api/v1/exports/{thumb_name}")
    finally:
        doc.close()
    return urls


@router.get("/templates/custom", response_model=list[CustomTemplateRead])
def list_custom_templates(db: Session = Depends(get_db)) -> list[CustomTemplateRead]:
    """列出全部已持久化的自定义模板风格。"""
    rows = db.query(CustomTemplate).order_by(CustomTemplate.created_at.desc()).all()
    return [
        CustomTemplateRead(
            id=r.id,
            name=r.name,
            style_config=StyleConfig.model_validate(r.style_config_json),
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/templates/custom", response_model=CustomTemplateRead, status_code=201)
def create_custom_template(
    payload: CustomTemplateCreate,
    db: Session = Depends(get_db),
) -> CustomTemplateRead:
    """将识别或自定义的模板风格保存到 SQLite，便于跨设备备份与迁移。"""
    row = CustomTemplate(
        id=f"ctpl_{uuid.uuid4().hex[:10]}",
        name=payload.name.strip()[:160],
        style_config_json=payload.style_config.model_dump(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return CustomTemplateRead(
        id=row.id,
        name=row.name,
        style_config=StyleConfig.model_validate(row.style_config_json),
        created_at=row.created_at,
    )


@router.delete("/templates/custom/{tpl_id}", status_code=204)
def delete_custom_template(tpl_id: str, db: Session = Depends(get_db)) -> None:
    """删除指定的自定义模板风格。"""
    row = db.get(CustomTemplate, tpl_id)
    if not row:
        raise HTTPException(status_code=404, detail="自定义模板不存在")
    db.delete(row)
    db.commit()


@router.post("/resumes/{resume_id}/export/pdf-report", response_model=PdfExportResponse)
def export_pdf_with_report(
    resume_id: str,
    allow_unconfirmed: bool = Query(default=False),
    template_id: str | None = Query(default=None),
    privacy_mask: bool = Query(default=False),
    mask_identity: bool = Query(default=False),
    download_name: str | None = Query(default=None),
    include_previews: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> PdfExportResponse | JSONResponse:
    """导出纯矢量 A4 PDF，返回 PyMuPDF 验页报告与下载 URL（同步函数以安全运行 Playwright）。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc, style, photo_path, name_suffix = _prepare_doc_for_export(
        db,
        row,
        template_id=template_id,
        privacy_mask=privacy_mask,
        mask_identity=mask_identity,
    )
    report_lint = lint_document(doc)
    unconfirmed_issues = [i.model_dump() for i in report_lint.issues if i.category == "unconfirmed"]
    if unconfirmed_issues and not allow_unconfirmed:
        return JSONResponse(
            status_code=409,
            content={
                "detail": f"检测到 {len(unconfirmed_issues)} 处【待确认】占位指标，请核实后或显式确认放行再导出。",
                "unconfirmed_count": len(unconfirmed_issues),
                "unconfirmed_issues": unconfirmed_issues,
            },
        )

    photo_uri = file_to_data_uri(photo_path) if photo_path else None
    html_text = render_resume_html(
        doc,
        style,
        title=f"{row.title}{name_suffix}",
        editable=False,
        highlight_unconfirmed=False,
        photo_data_uri=photo_uri,
        asset_resolver=_make_asset_resolver(db),
    )

    export_id = f"{row.id}_{uuid.uuid4().hex[:8]}"
    out_pdf = config.exports_dir / f"{export_id}.pdf"
    try:
        verify = export_html_to_pdf(
            html_text,
            out_pdf,
            expected_pages=row.target_pages,
            show_page_numbers=bool(style.show_page_numbers),
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"PDF 导出失败: {exc}") from exc

    base_name = (download_name or "").strip() or f"{row.title}{name_suffix}"
    if privacy_mask and download_name and not base_name.endswith("-脱敏版"):
        base_name = f"{base_name}-脱敏版"
    friendly_name = urllib.parse.quote(_safe_filename(base_name, "pdf"))
    preview_urls: list[str] = []
    if include_previews:
        try:
            preview_urls = _render_pdf_preview_thumbnails(out_pdf, export_id)
        except Exception:
            preview_urls = []
    _cleanup_old_exports()
    return PdfExportResponse(
        download_url=f"/api/v1/exports/{out_pdf.name}?download_name={friendly_name}",
        preview_urls=preview_urls,
        verify=verify,
        unconfirmed_override=bool(unconfirmed_issues and allow_unconfirmed),
    )


@router.post("/resumes/{resume_id}/export/pdf")
def export_pdf_stream(
    resume_id: str,
    allow_unconfirmed: bool = Query(default=False),
    template_id: str | None = Query(default=None),
    privacy_mask: bool = Query(default=False),
    mask_identity: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """直接导出并下载纯矢量 A4 PDF，验页结果写入响应头 X-RepoCV-Verify。"""
    result = export_pdf_with_report(
        resume_id=resume_id,
        allow_unconfirmed=allow_unconfirmed,
        template_id=template_id,
        privacy_mask=privacy_mask,
        mask_identity=mask_identity,
        db=db,
    )
    if isinstance(result, JSONResponse):
        return result
    row = db.get(ResumeVersion, resume_id)
    suffix = "-脱敏版" if privacy_mask else ""
    download_name = _safe_filename(f"{row.title if row else 'resume'}{suffix}", "pdf")
    pdf_path = config.exports_dir / result.verify.file_name
    headers = {
        "X-RepoCV-Verify": urllib.parse.quote(json.dumps(result.verify.model_dump(), ensure_ascii=False)),
        "Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(download_name)}",
    }
    return FileResponse(str(pdf_path), media_type="application/pdf", headers=headers)


@router.post("/resumes/{resume_id}/export/png")
def export_resume_png(
    resume_id: str,
    template_id: str | None = Query(default=None),
    privacy_mask: bool = Query(default=False),
    mask_identity: bool = Query(default=False),
    dpi: int = Query(default=220, ge=120, le=300),
    stitched: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> FileResponse:
    """导出高清简历图片（PNG；多页支持竖向拼接单图或打包 ZIP），支持脱敏。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc, style, photo_path, name_suffix = _prepare_doc_for_export(
        db,
        row,
        template_id=template_id,
        privacy_mask=privacy_mask,
        mask_identity=mask_identity,
    )
    photo_uri = file_to_data_uri(photo_path) if photo_path else None
    html_text = render_resume_html(
        doc,
        style,
        title=f"{row.title}{name_suffix}",
        editable=False,
        highlight_unconfirmed=False,
        photo_data_uri=photo_uri,
        asset_resolver=_make_asset_resolver(db),
    )

    export_id = f"{row.id}_{uuid.uuid4().hex[:8]}"
    tmp_pdf = config.exports_dir / f"{export_id}.pdf"
    out_png = config.exports_dir / f"{export_id}.png"
    try:
        export_html_to_pdf(html_text, tmp_pdf, expected_pages=row.target_pages)
        artifact_path, media_type = pdf_to_highres_png(
            tmp_pdf,
            out_png,
            dpi=dpi,
            stitched=stitched,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"导出 PNG 失败: {exc}") from exc
    finally:
        tmp_pdf.unlink(missing_ok=True)

    ext = "zip" if media_type == "application/zip" else "png"
    _cleanup_old_exports()
    disp_name = _safe_filename(f"{row.title}{name_suffix}", ext)
    return FileResponse(
        str(artifact_path),
        media_type=media_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(disp_name)}"},
    )


@router.post("/resumes/{resume_id}/export/docx")
def export_resume_docx(
    resume_id: str,
    privacy_mask: bool = Query(default=False),
    mask_identity: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> FileResponse:
    """导出原生可编辑 A4 Word 文档（.docx），支持脱敏。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc, _style, photo_path, name_suffix = _prepare_doc_for_export(
        db,
        row,
        privacy_mask=privacy_mask,
        mask_identity=mask_identity,
    )
    out_docx = config.exports_dir / f"{row.id}_{uuid.uuid4().hex[:8]}.docx"
    try:
        export_resume_to_docx(
            doc,
            out_docx,
            privacy_mask=False,  # 已在 _prepare_doc_for_export 脱敏
            mask_identity=False,
            photo_path=photo_path,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"导出 Word 失败: {exc}") from exc

    disp_name = _safe_filename(f"{row.title}{name_suffix}", "docx")
    _cleanup_old_exports()
    return FileResponse(
        str(out_docx),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(disp_name)}"},
    )


@router.post("/resumes/{resume_id}/export/markdown")
def export_resume_markdown_endpoint(
    resume_id: str,
    privacy_mask: bool = Query(default=False),
    mask_identity: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> Response:
    """导出标准便携 Markdown（.md），支持脱敏。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc, _style, _photo_path, name_suffix = _prepare_doc_for_export(
        db,
        row,
        privacy_mask=privacy_mask,
        mask_identity=mask_identity,
    )
    md_text = export_resume_to_markdown(doc)
    disp_name = _safe_filename(f"{row.title}{name_suffix}", "md")
    return Response(
        content=md_text,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(disp_name)}"},
    )


@router.get("/exports/{file_name}")
def download_export_file(
    file_name: str,
    download_name: str | None = Query(default=None),
) -> FileResponse:
    """下载已生成的导出 PDF 或预览 PNG 文件（严格防止路径穿越）。"""
    safe_name = Path(file_name).name
    if safe_name != file_name or not (safe_name.endswith(".pdf") or safe_name.endswith(".png")):
        raise HTTPException(status_code=400, detail="非法文件名")
    target = (config.exports_dir / safe_name).resolve()
    if target.parent != config.exports_dir.resolve() or not target.is_file():
        raise HTTPException(status_code=404, detail="导出文件不存在")
    if safe_name.endswith(".png"):
        return FileResponse(str(target), media_type="image/png")
    disp_name = download_name or safe_name
    return FileResponse(
        str(target),
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(disp_name)}"},
    )


@router.post("/resumes/{resume_id}/export/editable-html")
def export_editable_html(
    resume_id: str,
    template_id: str | None = Query(default=None),
    privacy_mask: bool = Query(default=False),
    mask_identity: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> HTMLResponse:
    """导出零外部依赖、支持浏览器直接编辑与 Ctrl+P 打印的单文件 HTML。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc, style, photo_path, name_suffix = _prepare_doc_for_export(
        db,
        row,
        template_id=template_id,
        privacy_mask=privacy_mask,
        mask_identity=mask_identity,
    )
    photo_uri = file_to_data_uri(photo_path) if photo_path else None
    html_text = render_resume_html(
        doc,
        style,
        title=f"{row.title}{name_suffix}（可编辑版）",
        editable=True,
        highlight_unconfirmed=True,
        photo_data_uri=photo_uri,
        asset_resolver=_make_asset_resolver(db),
    )
    disp_name = _safe_filename(f"{row.title}{name_suffix}-可编辑版", "html")
    return HTMLResponse(
        content=html_text,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(disp_name)}"},
    )
