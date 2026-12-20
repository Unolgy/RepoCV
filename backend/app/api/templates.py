"""模板清单、SSOT HTML 预览、矢量 A4 PDF 导出与独立可编辑 HTML 路由。"""

from __future__ import annotations

import json
import re
import urllib.parse
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import IngestedAsset, ResumeVersion
from app.db.session import get_db
from app.schemas.resume import ResumeDocument, StyleConfig
from app.schemas.template import PdfExportResponse, TemplateMeta, TemplateRecognizeResponse
from app.services.anti_slop_guard import lint_document
from app.services.pdf_exporter import export_html_to_pdf
from app.services.renderer import file_to_data_uri, load_template_manifest, render_resume_html
from app.services.template_recognizer import recognize_template_from_bytes

router = APIRouter(prefix="/api/v1", tags=["templates"])


def _safe_filename(name: str, ext: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", name).strip() or "resume"
    return f"{cleaned[:60]}.{ext}"


def _make_asset_resolver(db: Session):
    def _resolve(asset_id: str) -> str | None:
        asset = db.get(IngestedAsset, asset_id)
        if not asset:
            return None
        path = Path(asset.stored_path)
        return file_to_data_uri(path)

    return _resolve


def _resolve_photo_data_uri(db: Session, photo_asset_id: str | None) -> str | None:
    if not photo_asset_id:
        return None
    asset = db.get(IngestedAsset, photo_asset_id)
    if not asset:
        return None
    path = Path(asset.cropped_path or asset.stored_path)
    return file_to_data_uri(path)


@router.get("/templates", response_model=list[TemplateMeta])
def list_templates() -> list[TemplateMeta]:
    """返回内置中文 A4 模板元信息与默认色板。"""
    return load_template_manifest()


@router.post("/templates/recognize-style", response_model=TemplateRecognizeResponse)
def recognize_template_style(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> TemplateRecognizeResponse:
    """上传简历 PDF 或图片，自动识别主色调、版式骨架与排版参数。"""
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="文件大小不能超过 15MB")
    try:
        return recognize_template_from_bytes(db, raw, file.filename or "template.png")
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


@router.post("/resumes/{resume_id}/export/pdf-report", response_model=PdfExportResponse)
def export_pdf_with_report(
    resume_id: str,
    allow_unconfirmed: bool = Query(default=False),
    template_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> PdfExportResponse | JSONResponse:
    """导出纯矢量 A4 PDF，返回 PyMuPDF 验页报告与下载 URL（同步函数以安全运行 Playwright）。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    doc = ResumeDocument.model_validate(row.document_json)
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

    style = StyleConfig.model_validate(row.style_config_json)
    if template_id:
        style.template_id = template_id  # type: ignore[assignment]

    photo_uri = _resolve_photo_data_uri(db, doc.basics.photo_asset_id)
    html_text = render_resume_html(
        doc,
        style,
        title=row.title,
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
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"PDF 导出失败: {exc}") from exc

    friendly_name = urllib.parse.quote(_safe_filename(row.title, "pdf"))
    return PdfExportResponse(
        download_url=f"/api/v1/exports/{out_pdf.name}?download_name={friendly_name}",
        verify=verify,
        unconfirmed_override=bool(unconfirmed_issues and allow_unconfirmed),
    )


@router.post("/resumes/{resume_id}/export/pdf")
def export_pdf_stream(
    resume_id: str,
    allow_unconfirmed: bool = Query(default=False),
    template_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """直接导出并下载纯矢量 A4 PDF，验页结果写入响应头 X-RepoCV-Verify。"""
    result = export_pdf_with_report(
        resume_id=resume_id,
        allow_unconfirmed=allow_unconfirmed,
        template_id=template_id,
        db=db,
    )
    if isinstance(result, JSONResponse):
        return result
    row = db.get(ResumeVersion, resume_id)
    download_name = _safe_filename(row.title if row else "resume", "pdf")
    pdf_path = config.exports_dir / result.verify.file_name
    headers = {
        "X-RepoCV-Verify": urllib.parse.quote(json.dumps(result.verify.model_dump(), ensure_ascii=False)),
        "Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(download_name)}",
    }
    return FileResponse(str(pdf_path), media_type="application/pdf", headers=headers)


@router.get("/exports/{file_name}")
def download_export_file(
    file_name: str,
    download_name: str | None = Query(default=None),
) -> FileResponse:
    """下载已生成的导出 PDF 文件（防止路径穿越）。"""
    safe_name = Path(file_name).name
    if safe_name != file_name or not safe_name.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="非法文件名")
    target = (config.exports_dir / safe_name).resolve()
    if target.parent != config.exports_dir.resolve() or not target.is_file():
        raise HTTPException(status_code=404, detail="导出文件不存在")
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
    db: Session = Depends(get_db),
) -> HTMLResponse:
    """导出零外部依赖、支持浏览器直接编辑与 Ctrl+P 打印的单文件 HTML。"""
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
        title=f"{row.title}（可编辑版）",
        editable=True,
        highlight_unconfirmed=True,
        photo_data_uri=photo_uri,
        asset_resolver=_make_asset_resolver(db),
    )
    disp_name = _safe_filename(f"{row.title}-可编辑版", "html")
    return HTMLResponse(
        content=html_text,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(disp_name)}"},
    )
