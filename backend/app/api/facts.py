"""Layer 1 事实档案库、冲突合并与 1 寸证件照裁剪 API 路由。"""

from __future__ import annotations

import hashlib
import io
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import FactConflict, FactItem, IngestedAsset
from app.db.session import get_db
from app.schemas.fact import (
    BatchDeleteRequest,
    BatchVerifyRequest,
    ConflictResolveRequest,
    FactConflictRead,
    FactItemCreate,
    FactItemRead,
    FactItemUpdate,
    PhotoUploadResponse,
)
from app.services.fact_merger import build_conflict_read, resolve_conflict

router = APIRouter(prefix="/api/v1", tags=["facts"])


def _crop_to_one_inch(img: Image.Image) -> Image.Image:
    """将上传人像居中裁剪并缩放至标准 1 寸证件照比例（25:35）。"""
    rgb = ImageOps.exif_transpose(img).convert("RGB")
    target_ratio = 25.0 / 35.0
    w, h = rgb.size
    cur_ratio = w / float(h)
    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = max(0, (w - new_w) // 2)
        crop_box = (left, 0, left + new_w, h)
    else:
        new_h = int(round(w / target_ratio))
        # 人像通常偏上方，垂直方向取上 35% 偏移保留头部空间
        top = max(0, int((h - new_h) * 0.3))
        crop_box = (0, top, w, min(h, top + new_h))
    cropped = rgb.crop(crop_box)
    return cropped.resize((350, 490), Image.Resampling.LANCZOS)


@router.get("/facts", response_model=list[FactItemRead])
def list_facts(
    fact_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[FactItemRead]:
    """按类型、核验状态与关键词检索事实档案库卡片。"""
    query = db.query(FactItem)
    if fact_type and fact_type != "all":
        query = query.filter(FactItem.fact_type == fact_type)
    if status and status != "all":
        query = query.filter(FactItem.verification_status == status)
    if q and q.strip():
        kw = f"%{q.strip()}%"
        query = query.filter(
            or_(
                FactItem.title.ilike(kw),
                FactItem.source_ref.ilike(kw),
                FactItem.source_excerpt.ilike(kw),
            )
        )
    rows = query.order_by(FactItem.updated_at.desc()).all()
    return [FactItemRead.model_validate(r) for r in rows]


@router.post("/facts", response_model=FactItemRead, status_code=201)
def create_fact(payload: FactItemCreate, db: Session = Depends(get_db)) -> FactItemRead:
    """手动新增原子事实卡片。"""
    item = FactItem(
        id=f"fact_{uuid.uuid4().hex[:10]}",
        **payload.model_dump(),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return FactItemRead.model_validate(item)


@router.patch("/facts/{fact_id}", response_model=FactItemRead)
def update_fact(
    fact_id: str, payload: FactItemUpdate, db: Session = Depends(get_db)
) -> FactItemRead:
    """局部更新事实卡片内容或核验状态。"""
    item = db.get(FactItem, fact_id)
    if not item:
        raise HTTPException(status_code=404, detail="事实卡片不存在")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return FactItemRead.model_validate(item)


def _cleanup_conflicts_for_deleted_facts(db: Session, deleted_ids: set[str]) -> None:
    """删除事实时同步清理关联冲突记录：剩余候选不足 2 条则删除冲突，否则更新候选集。"""
    if not deleted_ids:
        return
    for conflict in db.query(FactConflict).all():
        raw_ids = list(conflict.candidate_fact_ids_json or [])
        remaining = [fid for fid in raw_ids if fid not in deleted_ids]
        if len(remaining) == len(raw_ids):
            continue
        if len(remaining) < 2:
            db.delete(conflict)
            continue
        conflict.candidate_fact_ids_json = remaining
        conflict.diff_summary_json = [
            d for d in (conflict.diff_summary_json or []) if d.get("fact_id") not in deleted_ids
        ]
        if conflict.resolved_fact_id in deleted_ids:
            conflict.resolved_fact_id = None
            conflict.status = "open"
            conflict.resolved_at = None


@router.delete("/facts/{fact_id}", status_code=204)
def delete_fact(fact_id: str, db: Session = Depends(get_db)) -> None:
    """删除指定事实卡片并同步清理关联冲突记录。"""
    item = db.get(FactItem, fact_id)
    if not item:
        raise HTTPException(status_code=404, detail="事实卡片不存在")
    _cleanup_conflicts_for_deleted_facts(db, {fact_id})
    db.delete(item)
    db.commit()


@router.post("/facts/batch-verify")
def batch_verify_facts(payload: BatchVerifyRequest, db: Session = Depends(get_db)) -> dict[str, int]:
    """批量修改事实卡片核验状态。"""
    rows = db.query(FactItem).filter(FactItem.id.in_(payload.fact_ids)).all()
    for row in rows:
        row.verification_status = payload.verification_status
    db.commit()
    return {"updated": len(rows)}


@router.post("/facts/batch-delete")
def batch_delete_facts(payload: BatchDeleteRequest, db: Session = Depends(get_db)) -> dict[str, int]:
    """批量删除指定事实卡片并同步清理关联冲突记录。"""
    rows = db.query(FactItem).filter(FactItem.id.in_(payload.fact_ids)).all()
    deleted_ids = {row.id for row in rows}
    if deleted_ids:
        _cleanup_conflicts_for_deleted_facts(db, deleted_ids)
        for row in rows:
            db.delete(row)
        db.commit()
    return {"deleted": len(deleted_ids)}


@router.get("/facts/conflicts", response_model=list[FactConflictRead])
def list_conflicts(
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[FactConflictRead]:
    """获取跨源字段冲突记录及候选 Diff 视图。"""
    query = db.query(FactConflict)
    if status and status != "all":
        query = query.filter(FactConflict.status == status)
    rows = query.order_by(FactConflict.created_at.desc()).all()
    return [build_conflict_read(db, r) for r in rows]


@router.post("/facts/conflicts/{conflict_id}/resolve", response_model=FactConflictRead)
def resolve_fact_conflict(
    conflict_id: str,
    payload: ConflictResolveRequest,
    db: Session = Depends(get_db),
) -> FactConflictRead:
    """提交用户采信的冲突版本并保留历史记录。"""
    conflict = db.get(FactConflict, conflict_id)
    if not conflict:
        raise HTTPException(status_code=404, detail="冲突记录不存在")
    try:
        updated = resolve_conflict(db, conflict, payload.resolved_fact_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return build_conflict_read(db, updated)


@router.post("/assets/photo", response_model=PhotoUploadResponse)
def upload_id_photo(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> PhotoUploadResponse:
    """上传证件照并自动居中裁剪为标准 1 寸比例（350×490）。"""
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="证件照大小不能超过 10MB")

    try:
        img = Image.open(io.BytesIO(raw))
        cropped = _crop_to_one_inch(img)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"无法识别图片文件: {exc}") from exc

    sha = hashlib.sha256(raw).hexdigest()
    existing = db.query(IngestedAsset).filter(IngestedAsset.sha256 == sha).first()
    if existing and existing.cropped_path and Path(existing.cropped_path).is_file():
        fact = db.query(FactItem).filter(FactItem.asset_id == existing.id).first()
        fact_id = fact.id if fact else ""
        return PhotoUploadResponse(
            asset_id=existing.id,
            fact_id=fact_id,
            original_url=f"/api/v1/assets/{existing.id}/file?variant=original",
            cropped_url=f"/api/v1/assets/{existing.id}/file?variant=cropped",
            width=350,
            height=490,
        )

    asset_id = f"asset_photo_{uuid.uuid4().hex[:8]}"
    ext = Path(file.filename or "photo.jpg").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"

    orig_path = config.vault_files_dir / f"{asset_id}_orig{ext}"
    crop_path = config.vault_files_dir / f"{asset_id}_1inch.jpg"
    orig_path.write_bytes(raw)
    cropped.save(crop_path, format="JPEG", quality=92)

    asset = IngestedAsset(
        id=asset_id,
        file_path=file.filename or f"photo{ext}",
        file_name=file.filename or f"photo{ext}",
        sha256=sha,
        mime_type=file.content_type or "image/jpeg",
        file_size=len(raw),
        asset_category="id_photo",
        stored_path=str(orig_path),
        cropped_path=str(crop_path),
        extracted_text="已自动居中裁剪为标准 1 寸证件照（350×490）。",
        vlm_json={"width": 350, "height": 490, "ratio": "25:35"},
        parse_status="done",
    )
    db.add(asset)

    fact_id = f"fact_photo_{uuid.uuid4().hex[:8]}"
    db.add(
        FactItem(
            id=fact_id,
            fact_type="id_photo",
            canonical_key="profile.id_photo",
            title=f"1 寸证件照（{asset.file_name}）",
            content_json={"asset_id": asset_id, "ratio": "25:35"},
            source_type="id_photo",
            source_ref=asset.file_name,
            source_excerpt="自动居中裁剪为 350×490 标准 1 寸比例。",
            confidence=1.0,
            verification_status="verified",
            asset_id=asset_id,
        )
    )
    db.commit()

    return PhotoUploadResponse(
        asset_id=asset_id,
        fact_id=fact_id,
        original_url=f"/api/v1/assets/{asset_id}/file?variant=original",
        cropped_url=f"/api/v1/assets/{asset_id}/file?variant=cropped",
        width=350,
        height=490,
    )


@router.post("/assets/inline-image")
def upload_inline_image(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict[str, str | int]:
    """上传简历正文内联图片（保留原比例，宽超过 1600px 自动等比缩放）。"""
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="图片大小不能超过 10MB")

    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGB")
        w, h = img.size
        if w > 1600:
            new_h = max(1, int(round(h * (1600.0 / w))))
            img = img.resize((1600, new_h), Image.Resampling.LANCZOS)
            w, h = img.size
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"无法识别图片文件: {exc}") from exc

    sha = hashlib.sha256(raw).hexdigest()
    existing = db.query(IngestedAsset).filter(IngestedAsset.sha256 == sha).first()
    if existing and existing.stored_path and Path(existing.stored_path).is_file():
        return {
            "asset_id": existing.id,
            "url": f"/api/v1/assets/{existing.id}/file?variant=original",
            "width": w,
            "height": h,
        }

    asset_id = f"asset_img_{uuid.uuid4().hex[:8]}"
    ext = Path(file.filename or "image.png").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".png"
    out_path = config.vault_files_dir / f"{asset_id}_inline{ext}"
    if ext in (".jpg", ".jpeg"):
        img.convert("RGB").save(out_path, format="JPEG", quality=90)
    elif ext == ".webp":
        img.save(out_path, format="WEBP", quality=90)
    else:
        img.save(out_path, format="PNG")

    asset = IngestedAsset(
        id=asset_id,
        file_path=file.filename or f"image{ext}",
        file_name=file.filename or f"image{ext}",
        sha256=sha,
        mime_type=file.content_type or "image/png",
        file_size=out_path.stat().st_size,
        asset_category="project_screenshot",
        stored_path=str(out_path),
        cropped_path="",
        extracted_text="",
        vlm_json={"width": w, "height": h},
        parse_status="done",
    )
    db.add(asset)
    db.commit()

    return {
        "asset_id": asset_id,
        "url": f"/api/v1/assets/{asset_id}/file?variant=original",
        "width": w,
        "height": h,
    }


@router.get("/assets/{asset_id}/file")
def get_asset_file(
    asset_id: str,
    variant: str = Query(default="cropped"),
    db: Session = Depends(get_db),
) -> FileResponse:
    """读取证件照或档案附件原图/裁剪图。"""
    asset = db.get(IngestedAsset, asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="资产文件不存在")
    target = Path(asset.cropped_path if variant == "cropped" and asset.cropped_path else asset.stored_path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="磁盘文件缺失")
    return FileResponse(str(target))
