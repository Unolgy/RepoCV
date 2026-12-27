"""本地个人文件夹多模态识别与资产管理 API 路由。"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.db.models import FactItem, IngestedAsset
from app.db.session import get_db
from app.schemas.ingestion import (
    AssetLinkProjectRequest,
    FolderScanPathRequest,
    IngestedAssetRead,
    ScanJobRead,
)
from app.services.folder_ingestor import (
    SUPPORTED_EXTS,
    collect_files_from_path,
    execute_folder_scan_batch,
    remove_asset_files,
)
from app.services.job_runner import create_job, run_in_background, to_job_read

router = APIRouter(prefix="/api/v1/ingest", tags=["ingest-folder"])


def _to_asset_read(row: IngestedAsset) -> IngestedAssetRead:
    return IngestedAssetRead(
        id=row.id,
        file_path=row.file_path,
        file_name=row.file_name,
        sha256=row.sha256,
        mime_type=row.mime_type,
        file_size=row.file_size,
        asset_category=row.asset_category,  # type: ignore[arg-type]
        parse_status=row.parse_status,
        extracted_text=row.extracted_text,
        vlm_json=dict(row.vlm_json or {}),
        linked_project_fact_id=row.linked_project_fact_id,
        preview_url=f"/api/v1/assets/{row.id}/file?variant=original",
        cropped_url=f"/api/v1/assets/{row.id}/file?variant=cropped" if row.cropped_path else None,
        scanned_at=row.scanned_at,
    )


@router.get("/assets", response_model=list[IngestedAssetRead])
def list_ingested_assets(db: Session = Depends(get_db)) -> list[IngestedAssetRead]:
    """列出全部已扫描/上传的多模态资产记录。"""
    rows = db.query(IngestedAsset).order_by(IngestedAsset.scanned_at.desc()).all()
    return [_to_asset_read(r) for r in rows]


@router.post("/folder/upload", response_model=ScanJobRead, status_code=202)
def upload_folder_files(
    files: list[UploadFile] = File(...),
    force_rescan: bool = Form(default=False),
    db: Session = Depends(get_db),
) -> ScanJobRead:
    """接收网页拖拽或 webkitdirectory 批量上传的文件列表，启动异步多模态解析。"""
    entries: list[tuple[str, str, bytes]] = []
    for f in files:
        fname = Path(f.filename or "file").name
        if Path(fname).suffix.lower() not in SUPPORTED_EXTS:
            continue
        raw = f.file.read()
        if not raw or len(raw) > 25 * 1024 * 1024:
            continue
        entries.append((fname, f.filename or fname, raw))

    if not entries:
        raise HTTPException(
            status_code=400,
            detail="未检测到受支持的文件（支持 PDF、DOCX、MD、TXT、JPG、PNG、WebP）。",
        )

    job = create_job(db, job_type="folder_upload", progress_total=len(entries))
    run_in_background(
        job.id,
        lambda emit: execute_folder_scan_batch(entries, force_rescan=force_rescan, emit=emit),
    )
    return to_job_read(job)


@router.post("/folder/scan-path", response_model=ScanJobRead, status_code=202)
def scan_local_folder_path(
    payload: FolderScanPathRequest,
    db: Session = Depends(get_db),
) -> ScanJobRead:
    """直扫本机文件夹路径（基于 SHA256 增量去重），返回异步 SSE job_id。"""
    try:
        entries = collect_files_from_path(payload.folder_path, recursive=payload.recursive)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not entries:
        raise HTTPException(
            status_code=400,
            detail="目录中未发现受支持的文件（PDF / DOCX / MD / TXT / JPG / PNG / WebP）。",
        )

    job = create_job(db, job_type="folder_scan_path", progress_total=len(entries))
    run_in_background(
        job.id,
        lambda emit: execute_folder_scan_batch(entries, force_rescan=payload.force_rescan, emit=emit),
    )
    return to_job_read(job)


@router.patch("/assets/{asset_id}/link-project", response_model=IngestedAssetRead)
def link_asset_to_project(
    asset_id: str,
    payload: AssetLinkProjectRequest,
    db: Session = Depends(get_db),
) -> IngestedAssetRead:
    """将项目截图/压测图片资产关联到目标项目事实卡片。"""
    asset = db.get(IngestedAsset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="资产记录不存在")

    if payload.project_fact_id:
        proj = db.get(FactItem, payload.project_fact_id)
        if not proj:
            raise HTTPException(status_code=404, detail="目标项目事实卡片不存在")
        asset.linked_project_fact_id = proj.id
        content = dict(proj.content_json or {})
        linked = list(content.get("linked_assets") or [])
        if asset.id not in linked:
            linked.append(asset.id)
        content["linked_assets"] = linked
        proj.content_json = content
    else:
        asset.linked_project_fact_id = None

    db.commit()
    db.refresh(asset)
    return _to_asset_read(asset)


@router.delete("/assets/{asset_id}", status_code=204)
def delete_asset(asset_id: str, db: Session = Depends(get_db)) -> None:
    """删除多模态资产台账记录与本地副本。"""
    asset = db.get(IngestedAsset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="资产记录不存在")
    remove_asset_files(asset)
    db.delete(asset)
    db.commit()
