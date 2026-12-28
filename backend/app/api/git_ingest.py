"""Git 仓库绑定、三段式漏斗深读与统一 SSE 任务流路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db.models import GitRepository, ScanJob
from app.db.session import get_db
from app.schemas.ingestion import (
    GitDeepReadRequest,
    GitInventoryRequest,
    GitRepoRead,
    GitSelectionUpdateRequest,
    ScanJobRead,
)
from app.services.git_agent import execute_git_deep_read_batch
from app.services.git_scanner import run_git_inventory, sort_repos
from app.services.job_runner import create_job, iter_sse_events, run_in_background, to_job_read

router = APIRouter(prefix="/api/v1/ingest", tags=["ingest-git"])


@router.get("/git/repos", response_model=list[GitRepoRead])
def list_git_repos(db: Session = Depends(get_db)) -> list[GitRepoRead]:
    """列出全部已盘点 Git 仓库（按 S → A → skip 排序）。"""
    rows = sort_repos(db.query(GitRepository).all())
    return [GitRepoRead.model_validate(r) for r in rows]


@router.post("/git/inventory", response_model=list[GitRepoRead])
def inventory_git_repos(
    payload: GitInventoryRequest,
    db: Session = Depends(get_db),
) -> list[GitRepoRead]:
    """Stage 1：全量盘点并按 S / A / skip 自动分档。"""
    try:
        rows = run_git_inventory(
            db,
            provider=payload.provider,
            target=payload.target,
            include_private=payload.include_private,
            use_gh_cli=payload.use_gh_cli,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"仓库盘点失败：{exc}") from exc
    return [GitRepoRead.model_validate(r) for r in rows]


@router.patch("/git/selection", response_model=list[GitRepoRead])
def update_git_selection(
    payload: GitSelectionUpdateRequest,
    db: Session = Depends(get_db),
) -> list[GitRepoRead]:
    """保存用户勾选精读的仓库集合。"""
    chosen = set(payload.selected_repo_ids)
    rows = db.query(GitRepository).all()
    for row in rows:
        row.selected_for_deep_read = row.id in chosen
    db.commit()
    return [GitRepoRead.model_validate(r) for r in sort_repos(rows)]


@router.post("/git/deep-read", response_model=ScanJobRead, status_code=202)
def start_git_deep_read(
    payload: GitDeepReadRequest,
    db: Session = Depends(get_db),
) -> ScanJobRead:
    """Stage 2 & 3：启动异步深读取证 + LangGraph STAR 合成任务，返回 SSE job_id。"""
    if payload.repo_ids is not None:
        target_ids = [rid for rid in payload.repo_ids if db.get(GitRepository, rid)]
    else:
        target_ids = [
            r.id for r in db.query(GitRepository).filter(GitRepository.selected_for_deep_read.is_(True)).all()
        ]
    if not target_ids:
        raise HTTPException(status_code=400, detail="请至少勾选 1 个要精读的仓库。")

    job = create_job(db, job_type="git_deep_read", progress_total=len(target_ids))
    max_tokens = payload.max_tokens_per_repo
    run_in_background(
        job.id,
        lambda emit: execute_git_deep_read_batch(target_ids, max_tokens, emit),
    )
    return to_job_read(job)


@router.get("/jobs/{job_id}", response_model=ScanJobRead)
def get_scan_job(job_id: str, db: Session = Depends(get_db)) -> ScanJobRead:
    """查询异步扫描任务状态与已记录事件。"""
    job = db.get(ScanJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="扫描任务不存在")
    return to_job_read(job)


@router.get("/jobs/{job_id}/stream")
def stream_scan_job(job_id: str, db: Session = Depends(get_db)) -> StreamingResponse:
    """SSE 实时事件流通道（支持断线后回放历史事件）。"""
    if not db.get(ScanJob, job_id):
        raise HTTPException(status_code=404, detail="扫描任务不存在")
    return StreamingResponse(
        iter_sse_events(job_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
