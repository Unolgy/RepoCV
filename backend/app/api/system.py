"""系统诊断、全库安全备份（不含密钥）与清空演示数据路由。"""

from __future__ import annotations

import io
import shutil
import sqlite3
import stat
import tempfile
import uuid
import zipfile
from datetime import datetime
from pathlib import Path, PurePosixPath
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import (
    AiResultCache,
    CareerArtifact,
    DiscoveredJob,
    FactConflict,
    FactItem,
    GitRepository,
    HrConversation,
    HrMessage,
    IngestedAsset,
    JobApplication,
    MockInterviewSession,
    OutreachLog,
    ProjectPitchCard,
    ResumeSnapshot,
    ResumeVersion,
    ScanJob,
)
from app.db.session import checkpoint_db, engine, get_db, init_db
from app.logging_config import get_logger
from app.schemas.resume import ResumeBasics, ResumeDocument, ResumeModule, StyleConfig
from app.services.anti_slop_guard import enrich_document_diagnostics
from app.services.llm_client import get_last_llm_error
from app.services.renderer import get_template_meta

logger = get_logger("api.system")
router = APIRouter(prefix="/api/v1/system", tags=["system"])


def _safe_file_size(path: Path) -> int:
    try:
        return path.stat().st_size if path.is_file() else 0
    except OSError:
        return 0


@router.get("/diagnostics")
def get_system_diagnostics(db: Session = Depends(get_db)) -> dict[str, Any]:
    """返回数据库体积、WAL 体积、导出文件数、最近一次大模型错误与安全开关状态。"""
    wal_path = Path(f"{config.db_path}-wal")
    try:
        exports_count = sum(1 for p in config.exports_dir.iterdir() if p.is_file())
    except OSError:
        exports_count = 0

    return {
        "db_size_bytes": _safe_file_size(config.db_path),
        "wal_size_bytes": _safe_file_size(wal_path),
        "exports_count": exports_count,
        "scan_jobs_count": db.query(ScanJob).count(),
        "resume_count": db.query(ResumeVersion).count(),
        "fact_count": db.query(FactItem).count(),
        "last_llm_error": get_last_llm_error(),
        "access_token_enabled": bool(config.access_token),
        "allowed_scan_roots_count": len(config.allowed_scan_roots),
    }


@router.get("/backup")
def download_system_backup(db: Session = Depends(get_db)) -> StreamingResponse:
    """导出全库与附件 ZIP 备份（严格排除 .secret_key 与临时 exports 目录）。"""
    checkpoint_db(db.get_bind())  # type: ignore[arg-type]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        if config.db_path.is_file():
            zf.write(config.db_path, arcname="repocv.db")
        if config.vault_files_dir.is_dir():
            for fpath in sorted(config.vault_files_dir.rglob("*")):
                if not fpath.is_file():
                    continue
                if fpath.name == ".secret_key":
                    continue
                rel = fpath.relative_to(config.vault_files_dir)
                zf.write(fpath, arcname=f"vault_files/{rel.as_posix()}")

    buf.seek(0)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"repocv_backup_{stamp}.zip"
    logger.info("已生成全库备份文件：%s", filename)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/reset-demo")
def reset_demo_data(db: Session = Depends(get_db)) -> dict[str, Any]:
    """清空业务与演示数据，保留 AppSetting（模型密钥与配对码），并创建 1 份干净的空白简历。"""
    # 按外键依赖顺序清理
    for model in (
        HrMessage,
        HrConversation,
        OutreachLog,
        DiscoveredJob,
        ProjectPitchCard,
        MockInterviewSession,
        JobApplication,
        CareerArtifact,
        ResumeSnapshot,
        ResumeVersion,
        FactConflict,
        FactItem,
        IngestedAsset,
        GitRepository,
        AiResultCache,
        ScanJob,
    ):
        db.query(model).delete(synchronize_session=False)

    meta = get_template_meta("classic-blue")
    style = meta.default_style.model_copy(deep=True)
    doc = ResumeDocument(
        basics=ResumeBasics(
            name="",
            target_role="",
            phone="",
            email="",
            location="",
            status_line="",
        ),
        modules=[
            ResumeModule(id="mod_edu", type="education", title="教育背景", visible=True, order=0, items=[]),
            ResumeModule(id="mod_exp", type="experience", title="实习 / 工作经历", visible=True, order=1, items=[]),
            ResumeModule(id="mod_projects", type="projects", title="项目经历", visible=True, order=2, items=[]),
            ResumeModule(id="mod_skills", type="skills", title="专业技能", visible=True, order=3, items=[]),
        ],
        style=style,
    )
    doc, report = enrich_document_diagnostics(doc)

    blank_id = f"res_{uuid.uuid4().hex[:10]}"
    blank = ResumeVersion(
        id=blank_id,
        title="我的简历",
        slug=f"my-resume-{uuid.uuid4().hex[:6]}",
        target_role="",
        target_pages=1,
        is_master=True,
        template_id=style.template_id,
        style_config_json=style.model_dump(),
        document_json=doc.model_dump(),
        unconfirmed_count=report.unconfirmed_count,
        anti_slop_score=report.score,
    )
    db.add(blank)
    db.commit()
    db.refresh(blank)
    checkpoint_db(db.get_bind())  # type: ignore[arg-type]
    logger.info("已清空演示数据并创建空白主简历：%s", blank.id)

    return {
        "reset": True,
        "resume_id": blank.id,
        "title": blank.title,
    }


class MaintenanceRequest(BaseModel):
    """本地运维维护请求。"""

    clean_exports: bool = False
    checkpoint_wal: bool = False


def _validate_zip_member_name(raw_name: str) -> PurePosixPath:
    """校验 ZIP 内文件路径安全性，禁止路径穿越、盘符与绝对路径。"""
    normalized = raw_name.replace("\\", "/")
    if normalized.startswith("/") or ":" in normalized:
        raise HTTPException(status_code=400, detail=f"备份包包含非法路径：{raw_name}")
    posix = PurePosixPath(normalized)
    if any(part in ("", "..") for part in posix.parts):
        raise HTTPException(status_code=400, detail=f"备份包包含越界路径：{raw_name}")
    return posix


@router.post("/maintenance")
def run_system_maintenance(
    payload: MaintenanceRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """清理临时导出缓存文件并/或执行 SQLite WAL 压缩整理。"""
    removed_count = 0
    freed_bytes = 0
    if payload.clean_exports and config.exports_dir.is_dir():
        for p in list(config.exports_dir.iterdir()):
            if not p.is_file():
                continue
            try:
                freed_bytes += p.stat().st_size
                p.unlink(missing_ok=True)
                removed_count += 1
            except OSError:
                pass
    if payload.checkpoint_wal:
        checkpoint_db(db.get_bind())  # type: ignore[arg-type]

    logger.info("已执行系统维护：清理导出 %d 个（释放 %d B），WAL=%s", removed_count, freed_bytes, payload.checkpoint_wal)
    return {
        "removed_exports_count": removed_count,
        "freed_bytes": freed_bytes,
        "diagnostics": get_system_diagnostics(db),
    }


@router.post("/restore")
def restore_system_backup(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """从导出的 ZIP 备份安全还原 repocv.db 与 vault_files/（校验 SQLite 完整性并支持失败回滚）。"""
    max_bytes = 200 * 1024 * 1024
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传的备份文件为空")
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail="备份包不能超过 200MB")

    try:
        zf = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="不是有效的 ZIP 压缩包") from exc

    stage_dir = Path(tempfile.mkdtemp(prefix="repocv_restore_"))
    backup_db_path = Path(f"{config.db_path}.pre_restore.bak")
    db_replaced = False
    vault_files_count = 0

    try:
        with zf:
            infos = zf.infolist()
            has_db = False
            for info in infos:
                if info.is_dir():
                    continue
                # 拒绝符号链接
                if stat.S_ISLNK((info.external_attr >> 16) & 0xFFFF):
                    raise HTTPException(status_code=400, detail=f"备份包不允许包含符号链接：{info.filename}")
                rel_posix = _validate_zip_member_name(info.filename)
                if rel_posix.as_posix() == "repocv.db":
                    has_db = True
                    target = stage_dir / "repocv.db"
                    with zf.open(info) as src, target.open("wb") as dst:
                        shutil.copyfileobj(src, dst)
                elif rel_posix.parts[0] == "vault_files" and len(rel_posix.parts) > 1:
                    if rel_posix.name == ".secret_key":
                        continue
                    sub_rel = Path(*rel_posix.parts[1:])
                    target = (stage_dir / "vault_files" / sub_rel).resolve()
                    stage_vault_root = (stage_dir / "vault_files").resolve()
                    if not target.is_relative_to(stage_vault_root):
                        raise HTTPException(status_code=400, detail=f"附件路径越界：{info.filename}")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(info) as src, target.open("wb") as dst:
                        shutil.copyfileobj(src, dst)
                    vault_files_count += 1

            if not has_db:
                raise HTTPException(status_code=400, detail="备份包中缺少 repocv.db")

        staged_db = stage_dir / "repocv.db"
        with staged_db.open("rb") as f:
            header = f.read(16)
        if header != b"SQLite format 3\x00":
            raise HTTPException(status_code=400, detail="repocv.db 不是有效的 SQLite 数据库文件")

        conn = sqlite3.connect(str(staged_db))
        try:
            check_row = conn.execute("PRAGMA integrity_check;").fetchone()
            if not check_row or str(check_row[0]).lower() != "ok":
                raise HTTPException(status_code=400, detail="数据库完整性校验未通过")
        finally:
            conn.close()

        # 关闭会话与连接池，执行安全替换
        db.close()
        engine.dispose()
        if config.db_path.is_file():
            shutil.copy2(config.db_path, backup_db_path)

        for suffix in ("-wal", "-shm"):
            sidecar = Path(f"{config.db_path}{suffix}")
            if sidecar.exists():
                sidecar.unlink(missing_ok=True)

        config.db_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(staged_db, config.db_path)
        db_replaced = True

        staged_vault = stage_dir / "vault_files"
        if staged_vault.is_dir():
            config.vault_files_dir.mkdir(parents=True, exist_ok=True)
            for item in staged_vault.rglob("*"):
                if not item.is_file():
                    continue
                rel = item.relative_to(staged_vault)
                dest = config.vault_files_dir / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, dest)

        init_db()
        checkpoint_db(engine)

        conn2 = sqlite3.connect(str(config.db_path))
        try:
            resume_count = int(conn2.execute("SELECT COUNT(*) FROM resume_versions;").fetchone()[0])
        except Exception:
            resume_count = 0
        finally:
            conn2.close()

        backup_db_path.unlink(missing_ok=True)
        logger.info("已从备份包恢复数据库与 %d 个附件（简历数=%d）", vault_files_count, resume_count)
        return {
            "restored": True,
            "vault_files_count": vault_files_count,
            "resume_count": resume_count,
        }
    except HTTPException:
        if db_replaced and backup_db_path.is_file():
            shutil.copy2(backup_db_path, config.db_path)
            backup_db_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        if db_replaced and backup_db_path.is_file():
            shutil.copy2(backup_db_path, config.db_path)
            backup_db_path.unlink(missing_ok=True)
        logger.exception("恢复备份失败")
        raise HTTPException(status_code=500, detail=f"恢复备份失败：{exc}") from exc
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)
