"""简历助手 API 路由：行内要点改写、L2 压行 Diff 与流式 SSE 对话。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db.models import ResumeVersion
from app.db.session import get_db
from app.schemas.career import (
    BulletRewriteRequest,
    BulletRewriteResponse,
    CopilotChatRequest,
    L2TrimDiffResponse,
)
from app.services.copilot_service import (
    generate_l2_trim_diffs,
    iter_copilot_chat_sse,
    rewrite_bullet,
)

router = APIRouter(prefix="/api/v1/copilot", tags=["copilot"])


@router.post("/rewrite-bullet", response_model=BulletRewriteResponse)
def rewrite_bullet_endpoint(
    payload: BulletRewriteRequest,
    db: Session = Depends(get_db),
) -> BulletRewriteResponse:
    """行内单条要点润色 / 压缩 / 换动词 / STAR 化（强制过反 AI 扫描味门禁）。"""
    return rewrite_bullet(db, payload)


@router.post("/resumes/{resume_id}/l2-trim-diffs", response_model=L2TrimDiffResponse)
def l2_trim_diffs_endpoint(
    resume_id: str,
    db: Session = Depends(get_db),
) -> L2TrimDiffResponse:
    """生成针对孤字折行与过长要点的 L2 压行精简 Diff 列表。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return generate_l2_trim_diffs(db, row)


@router.post("/chat/stream")
def copilot_chat_stream(
    payload: CopilotChatRequest,
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """右栏简历助手流式 SSE 对话接口（含证据引用与一键采纳补丁）。"""
    row = db.get(ResumeVersion, payload.resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return StreamingResponse(
        iter_copilot_chat_sse(db, row, payload),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
