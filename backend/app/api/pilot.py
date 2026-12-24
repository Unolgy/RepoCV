"""Boss 直聘自动求职助手 REST API 路由（/api/v1/pilot/*）。"""

from __future__ import annotations

import secrets
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import (
    DiscoveredJob,
    HrConversation,
    HrMessage,
    OutreachLog,
    ProjectPitchCard,
)
from app.db.session import get_db
from app.schemas.pilot import (
    AnalyzeJobRequest,
    CaptchaEventRequest,
    DiscoveredJobListResponse,
    DiscoveredJobRead,
    DiscoveredJobUpdate,
    EvaluateBatchRequest,
    EvaluateBatchResponse,
    GenerateOpenerRequest,
    GenerateOpenerResponse,
    HrConversationDetail,
    HrConversationRead,
    HrMessageRead,
    IncomingHrMessageRequest,
    IncomingHrMessageResponse,
    JobPreferenceRead,
    JobPreferenceUpdate,
    PilotStatusResponse,
    PilotTokenResponse,
    ProjectPitchCardRead,
    ProjectPitchCardUpdate,
    ProjectPitchGenerateRequest,
    SendReplyRequest,
    SyncApplicationRequest,
    SyncApplicationResponse,
)
from app.services.pilot_service import (
    LlmGenerationError,
    LlmNotConfiguredError,
    analyze_job_deep,
    evaluate_job_cards_batch,
    generate_job_opener,
    generate_project_pitch_cards,
    get_or_create_pilot_token,
    get_or_create_preferences,
    get_pilot_status,
    handle_incoming_hr_message,
    record_sent_reply,
    rotate_pilot_token,
    sync_job_to_application,
    update_pitch_card,
    update_preferences,
)

router = APIRouter(prefix="/api/v1/pilot", tags=["pilot"])

_LOCAL_WORKBENCH_ORIGINS = {
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "http://127.0.0.1:8765",
    "http://localhost:8765",
}


def require_pilot_auth(request: Request, db: Session = Depends(get_db)) -> None:
    """扩展或外部脚本调用必须携带有效 X-RepoCV-Pilot-Token；本地工作台同源/直连放行。"""
    provided = (request.headers.get("X-RepoCV-Pilot-Token") or "").strip()
    if provided:
        expected = get_or_create_pilot_token(db)
        if not secrets.compare_digest(provided, expected):
            raise HTTPException(status_code=401, detail="配对 Token 无效")
        return

    origin = (request.headers.get("Origin") or "").strip().rstrip("/")
    allowed = set(config.allowed_origins) | _LOCAL_WORKBENCH_ORIGINS
    if origin:
        if origin in allowed:
            return
        raise HTTPException(status_code=401, detail="缺少 X-RepoCV-Pilot-Token 配对凭证")

    client_host = request.client.host if request.client else ""
    if client_host in ("127.0.0.1", "::1", "localhost", "testclient"):
        return
    raise HTTPException(status_code=401, detail="缺少 X-RepoCV-Pilot-Token 配对凭证")


def _require_local_workbench(request: Request) -> None:
    origin = (request.headers.get("Origin") or "").strip().rstrip("/")
    if origin and origin.startswith("chrome-extension://"):
        raise HTTPException(status_code=403, detail="仅允许本地工作台读取或重置配对码")


@router.get("/status", response_model=PilotStatusResponse, dependencies=[Depends(require_pilot_auth)])
def api_pilot_status(
    platform: str = Query(default="boss"),
    db: Session = Depends(get_db),
) -> PilotStatusResponse:
    return get_pilot_status(db, platform)


@router.get("/token", response_model=PilotTokenResponse)
def api_get_token(request: Request, db: Session = Depends(get_db)) -> PilotTokenResponse:
    _require_local_workbench(request)
    return PilotTokenResponse(token=get_or_create_pilot_token(db))


@router.post("/token/rotate", response_model=PilotTokenResponse)
def api_rotate_token(request: Request, db: Session = Depends(get_db)) -> PilotTokenResponse:
    _require_local_workbench(request)
    return PilotTokenResponse(token=rotate_pilot_token(db))


@router.get("/preferences", response_model=JobPreferenceRead, dependencies=[Depends(require_pilot_auth)])
def api_get_preferences(db: Session = Depends(get_db)) -> JobPreferenceRead:
    return JobPreferenceRead.model_validate(get_or_create_preferences(db))


@router.put("/preferences", response_model=JobPreferenceRead, dependencies=[Depends(require_pilot_auth)])
def api_update_preferences(
    payload: JobPreferenceUpdate,
    db: Session = Depends(get_db),
) -> JobPreferenceRead:
    return JobPreferenceRead.model_validate(update_preferences(db, payload))


# --- 4 档项目讲解话术 ---


@router.get("/pitches", response_model=list[ProjectPitchCardRead], dependencies=[Depends(require_pilot_auth)])
def api_list_pitches(db: Session = Depends(get_db)) -> list[ProjectPitchCardRead]:
    rows = db.query(ProjectPitchCard).order_by(ProjectPitchCard.updated_at.desc()).all()
    return [ProjectPitchCardRead.model_validate(r) for r in rows]


@router.post(
    "/pitches/generate",
    response_model=list[ProjectPitchCardRead],
    dependencies=[Depends(require_pilot_auth)],
)
def api_generate_pitches(
    payload: ProjectPitchGenerateRequest,
    db: Session = Depends(get_db),
) -> list[ProjectPitchCardRead]:
    try:
        rows = generate_project_pitch_cards(
            db,
            resume_id=payload.resume_id,
            use_llm=payload.use_llm,
            force_refresh=payload.force_refresh,
        )
    except LlmNotConfiguredError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LlmGenerationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return [ProjectPitchCardRead.model_validate(r) for r in rows]


@router.put(
    "/pitches/{pitch_id}",
    response_model=ProjectPitchCardRead,
    dependencies=[Depends(require_pilot_auth)],
)
def api_update_pitch(
    pitch_id: str,
    payload: ProjectPitchCardUpdate,
    db: Session = Depends(get_db),
) -> ProjectPitchCardRead:
    updated = update_pitch_card(db, pitch_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail="项目讲解卡不存在")
    return ProjectPitchCardRead.model_validate(updated)


@router.delete("/pitches/{pitch_id}", status_code=204, dependencies=[Depends(require_pilot_auth)])
def api_delete_pitch(pitch_id: str, db: Session = Depends(get_db)) -> None:
    row = db.get(ProjectPitchCard, pitch_id)
    if not row:
        raise HTTPException(status_code=404, detail="项目讲解卡不存在")
    db.delete(row)
    db.commit()


# --- 岗位池与筛选 ---


@router.post(
    "/jobs/evaluate-batch",
    response_model=EvaluateBatchResponse,
    dependencies=[Depends(require_pilot_auth)],
)
def api_evaluate_batch(
    payload: EvaluateBatchRequest,
    db: Session = Depends(get_db),
) -> EvaluateBatchResponse:
    return evaluate_job_cards_batch(db, payload)


@router.post(
    "/jobs/analyze",
    response_model=DiscoveredJobRead,
    dependencies=[Depends(require_pilot_auth)],
)
def api_analyze_job(
    payload: AnalyzeJobRequest,
    db: Session = Depends(get_db),
) -> DiscoveredJobRead:
    return DiscoveredJobRead.model_validate(analyze_job_deep(db, payload))


@router.get("/jobs", response_model=DiscoveredJobListResponse, dependencies=[Depends(require_pilot_auth)])
def api_list_jobs(
    tier: str | None = Query(default=None),
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> DiscoveredJobListResponse:
    all_rows = db.query(DiscoveredJob).order_by(DiscoveredJob.match_score.desc(), DiscoveredJob.updated_at.desc()).all()
    counts = dict(Counter(r.tier for r in all_rows))
    filtered = all_rows
    if tier and tier != "all":
        filtered = [r for r in filtered if r.tier == tier]
    if status and status != "all":
        filtered = [r for r in filtered if r.status == status]
    if q and q.strip():
        kw = q.strip().lower()
        filtered = [
            r for r in filtered
            if kw in r.company.lower() or kw in r.title.lower() or kw in r.city.lower()
        ]
    return DiscoveredJobListResponse(
        total=len(all_rows),
        counts_by_tier=counts,
        items=[DiscoveredJobRead.model_validate(r) for r in filtered],
    )


@router.patch("/jobs/{job_id}", response_model=DiscoveredJobRead, dependencies=[Depends(require_pilot_auth)])
def api_update_job(
    job_id: str,
    payload: DiscoveredJobUpdate,
    db: Session = Depends(get_db),
) -> DiscoveredJobRead:
    job = db.get(DiscoveredJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="岗位记录不存在")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(job, k, v)
    db.commit()
    db.refresh(job)
    return DiscoveredJobRead.model_validate(job)


@router.post(
    "/jobs/{job_id}/opener",
    response_model=GenerateOpenerResponse,
    dependencies=[Depends(require_pilot_auth)],
)
def api_generate_opener(
    job_id: str,
    payload: GenerateOpenerRequest,
    db: Session = Depends(get_db),
) -> GenerateOpenerResponse:
    job = db.get(DiscoveredJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="岗位记录不存在")
    try:
        return generate_job_opener(db, job, payload)
    except LlmNotConfiguredError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LlmGenerationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post(
    "/jobs/{job_id}/sync-application",
    response_model=SyncApplicationResponse,
    dependencies=[Depends(require_pilot_auth)],
)
def api_sync_application(
    job_id: str,
    payload: SyncApplicationRequest,
    db: Session = Depends(get_db),
) -> SyncApplicationResponse:
    job = db.get(DiscoveredJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="岗位记录不存在")
    return sync_job_to_application(db, job, payload)


# --- HR 对话 FSM ---


@router.get(
    "/conversations",
    response_model=list[HrConversationRead],
    dependencies=[Depends(require_pilot_auth)],
)
def api_list_conversations(db: Session = Depends(get_db)) -> list[HrConversationRead]:
    rows = db.query(HrConversation).order_by(HrConversation.paused_for_human.desc(), HrConversation.last_message_at.desc()).all()
    return [HrConversationRead.model_validate(r) for r in rows]


@router.get(
    "/conversations/{conv_id}",
    response_model=HrConversationDetail,
    dependencies=[Depends(require_pilot_auth)],
)
def api_get_conversation(conv_id: str, db: Session = Depends(get_db)) -> HrConversationDetail:
    conv = db.get(HrConversation, conv_id)
    if not conv:
        raise HTTPException(status_code=404, detail="会话不存在")
    msgs = (
        db.query(HrMessage)
        .filter(HrMessage.conversation_id == conv.id)
        .order_by(HrMessage.created_at.asc())
        .all()
    )
    return HrConversationDetail(
        conversation=HrConversationRead.model_validate(conv),
        messages=[HrMessageRead.model_validate(m) for m in msgs],
    )


@router.post(
    "/conversations/incoming",
    response_model=IncomingHrMessageResponse,
    dependencies=[Depends(require_pilot_auth)],
)
def api_incoming_message(
    payload: IncomingHrMessageRequest,
    db: Session = Depends(get_db),
) -> IncomingHrMessageResponse:
    return handle_incoming_hr_message(db, payload)


@router.post(
    "/conversations/{conv_id}/reply",
    response_model=HrMessageRead,
    dependencies=[Depends(require_pilot_auth)],
)
def api_send_reply(
    conv_id: str,
    payload: SendReplyRequest,
    db: Session = Depends(get_db),
) -> HrMessageRead:
    conv = db.get(HrConversation, conv_id)
    if not conv:
        raise HTTPException(status_code=404, detail="会话不存在")
    msg = record_sent_reply(
        db,
        conv,
        payload.content,
        delivery_status=payload.delivery_status,
        resume_id_sent=payload.resume_id_sent,
    )
    return HrMessageRead.model_validate(msg)


@router.post(
    "/conversations/{conv_id}/toggle-pause",
    response_model=HrConversationRead,
    dependencies=[Depends(require_pilot_auth)],
)
def api_toggle_pause(conv_id: str, db: Session = Depends(get_db)) -> HrConversationRead:
    conv = db.get(HrConversation, conv_id)
    if not conv:
        raise HTTPException(status_code=404, detail="会话不存在")
    conv.paused_for_human = not conv.paused_for_human
    db.commit()
    db.refresh(conv)
    return HrConversationRead.model_validate(conv)


@router.post("/events/captcha", dependencies=[Depends(require_pilot_auth)])
def api_captcha_event(payload: CaptchaEventRequest, db: Session = Depends(get_db)) -> dict[str, str]:
    import uuid

    log = OutreachLog(
        id=f"out_{uuid.uuid4().hex[:10]}",
        platform=payload.platform,
        source_channel=payload.source_channel,
        action_type="captcha_paused",
        message_preview=(payload.note or payload.page_url or "检测到安全验证，已暂停自动操作")[:240],
    )
    db.add(log)
    db.commit()
    return {"status": "paused_logged", "id": log.id}
