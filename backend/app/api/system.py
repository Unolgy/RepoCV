"""系统诊断、全库安全备份（不含密钥）与清空演示数据路由。"""

from __future__ import annotations

import io
import uuid
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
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
from app.db.session import checkpoint_db, get_db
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
