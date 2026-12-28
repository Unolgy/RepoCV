"""Boss 直聘自动求职服务门面：

- 本地配对 Token 加密管理与求职设置
- 频控配额审计（今日/本小时上限、活跃时段）
- L1 0-Token 规则初筛与 L2 多版本语义精筛（拆至 pilot_scorer.py）
- 4 档项目讲解话术（基于 Git 源码证据 + 已核验事实库 + 简历条目）
- 千岗千面开场白与 HR 自动对话状态机（拆至 pilot_dialogue.py）
"""

from __future__ import annotations

import hashlib
import json
import secrets
import uuid
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import (
    AppSetting,
    DiscoveredJob,
    FactItem,
    GitRepository,
    HrConversation,
    JobApplication,
    JobPreference,
    OutreachLog,
    ProjectPitchCard,
    ResumeVersion,
)
from app.schemas.pilot import (
    AnalyzeJobRequest,
    DiscoveredJobRead,
    EvaluateBatchRequest,
    EvaluateBatchResponse,
    JobPreferenceUpdate,
    PilotStatusResponse,
    ProjectPitchCardUpdate,
    SyncApplicationRequest,
    SyncApplicationResponse,
)
from app.schemas.resume import ResumeDocument
from app.services.ai_cache import build_cache_key, get_cached_result, set_cached_result
from app.services.ats_scorer import extract_jd_keywords
from app.services.crypto import decrypt_json, encrypt_json
from app.services.llm_client import LlmClient
from app.services.pilot_dialogue import (
    _DEFAULT_EXCLUDE_KEYWORDS,
    _DEFAULT_TARGET_ROLES,
    _LLM_UNCONFIGURED_MSG,
    LlmGenerationError,
    LlmNotConfiguredError,
    _build_resume_context,
    _classify_hr_message,
    _local_day_start_utc,
    _relevant_verified_facts,
    _select_best_pitch,
    _select_top_pitches,
    _short_company_focus,
    _utcnow,
    compute_quota_status,
    generate_job_opener,
    get_or_create_preferences,
    handle_incoming_hr_message,
    record_sent_reply,
)
from app.services.pilot_fsm import (
    _INTERVIEW_TIME_RE,
    _MEETING_TOOL_RE,
    _detect_persona,
    _extract_interview_info,
)
from app.services.pilot_scorer import (
    _check_l1_filters,
    _compute_dedup_key,
    _pick_best_resume_lightweight,
    _resume_plain_text,
    _tier_from_score,
    analyze_job_deep as _scorer_analyze_job_deep,
    evaluate_job_cards_batch as _scorer_evaluate_job_cards_batch,
)
from app.services.pilot_text import (
    _BOSS_BUZZWORD_MAP,
    _METRIC_RE,
    _casualize_bullet,
    _natural_project_name,
    parse_hr_active_days,
    parse_salary_k,
    split_into_boss_bubbles,
    strip_markdown_for_boss,
)

_PILOT_TOKEN_SETTING_KEY = "pilot_token"


# ---------------------------------------------------------------------------
# 配对 Token 与策略偏好
# ---------------------------------------------------------------------------


def get_or_create_pilot_token(db: Session) -> str:
    row = db.get(AppSetting, _PILOT_TOKEN_SETTING_KEY)
    if row and row.value_encrypted:
        data = decrypt_json(row.value_encrypted)
        tok = str(data.get("token") or "").strip()
        if len(tok) >= 16:
            return tok
    return rotate_pilot_token(db)


def rotate_pilot_token(db: Session) -> str:
    token = f"rcv_{secrets.token_urlsafe(24)}"
    enc = encrypt_json({"token": token})
    row = db.get(AppSetting, _PILOT_TOKEN_SETTING_KEY)
    if row is None:
        db.add(AppSetting(key=_PILOT_TOKEN_SETTING_KEY, value_encrypted=enc))
    else:
        row.value_encrypted = enc
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.get(AppSetting, _PILOT_TOKEN_SETTING_KEY)
        if existing and existing.value_encrypted:
            tok = str(decrypt_json(existing.value_encrypted).get("token") or "").strip()
            if len(tok) >= 16:
                return tok
    return token


def update_preferences(db: Session, payload: JobPreferenceUpdate) -> JobPreference:
    pref = get_or_create_preferences(db)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if isinstance(v, list):
            setattr(pref, k, [str(x).strip() for x in v if str(x).strip()])
        else:
            setattr(pref, k, v)
    db.commit()
    db.refresh(pref)
    return pref


# ---------------------------------------------------------------------------
# 频控与状态概览
# ---------------------------------------------------------------------------


def get_pilot_status(db: Session, platform: str = "boss") -> PilotStatusResponse:
    pref = get_or_create_preferences(db)
    quota = compute_quota_status(db, pref, platform)
    llm = LlmClient(db)
    llm_ok = llm.is_text_configured()
    return PilotStatusResponse(
        connected=True,
        platform=platform,
        automation_level=pref.automation_level,  # type: ignore[arg-type]
        quota=quota,
        resume_count=db.query(ResumeVersion).count(),
        pitch_count=db.query(ProjectPitchCard).count(),
        discovered_job_count=db.query(DiscoveredJob).filter(DiscoveredJob.platform == platform).count(),
        paused_conversation_count=(
            db.query(HrConversation)
            .filter(HrConversation.platform == platform, HrConversation.paused_for_human.is_(True))
            .count()
        ),
        llm_configured=llm_ok,
        llm_model=str(llm.text_cfg.get("model", "")).strip() if llm_ok else "",
    )


# ---------------------------------------------------------------------------
# L1 规则筛选、去重与 L2 深度评估（核心实现已拆至 pilot_scorer.py，此处保持兼容导出）
# ---------------------------------------------------------------------------


def evaluate_job_cards_batch(db: Session, payload: EvaluateBatchRequest) -> EvaluateBatchResponse:
    return _scorer_evaluate_job_cards_batch(db, payload, get_prefs=get_or_create_preferences)


def analyze_job_deep(db: Session, payload: AnalyzeJobRequest) -> DiscoveredJob:
    return _scorer_analyze_job_deep(db, payload, get_prefs=get_or_create_preferences)


# ---------------------------------------------------------------------------
# 4 档项目讲解话术（纯 AI 读取简历 + 事实库 + Git 证据生成）
# ---------------------------------------------------------------------------


def generate_project_pitch_cards(
    db: Session,
    *,
    resume_id: str | None = None,
    use_llm: bool = True,
    force_refresh: bool = False,
) -> list[ProjectPitchCard]:
    del use_llm  # 已移除离线硬编码模板，统一由 AI 生成
    llm = LlmClient(db)
    if not llm.is_text_configured():
        raise LlmNotConfiguredError(_LLM_UNCONFIGURED_MSG)

    target_resume: ResumeVersion | None = None
    if resume_id:
        target_resume = db.get(ResumeVersion, resume_id)
    if target_resume is None:
        target_resume = (
            db.query(ResumeVersion)
            .order_by(ResumeVersion.is_master.desc(), ResumeVersion.updated_at.desc())
            .first()
        )

    candidates: dict[str, dict[str, Any]] = {}
    if target_resume:
        doc = ResumeDocument.model_validate(target_resume.document_json)
        for mod in doc.modules:
            if mod.type not in ("projects", "experience"):
                continue
            for it in mod.items:
                if it.hidden or not it.title.strip():
                    continue
                norm = it.title.strip().lower()
                bullets = [b.text for b in it.bullets if b.text.strip()]
                blob = f"{it.title} {it.summary} {' '.join(bullets)} {' '.join(it.tech_tags or [])}"
                techs = list(dict.fromkeys([*(it.tech_tags or []), *extract_jd_keywords(blob, limit=8)]))[:8]
                metrics = _METRIC_RE.findall(strip_markdown_for_boss(blob))[:6]
                fact_refs = list(it.fact_refs or [])
                fact_excerpts: list[str] = []
                for fid in fact_refs[:6]:
                    frow = db.get(FactItem, fid)
                    if frow and frow.verification_status == "verified" and frow.source_excerpt:
                        fact_excerpts.append(strip_markdown_for_boss(frow.source_excerpt)[:200])
                candidates[norm] = {
                    "project_name": it.title.strip(),
                    "repo_full_name": it.link_display.strip() if "github" in (it.link_display or "").lower() else "",
                    "role": it.role.strip() or "主要开发",
                    "summary": it.summary.strip(),
                    "bullets": bullets,
                    "fact_excerpts": fact_excerpts,
                    "tech_keywords": techs,
                    "metrics": list(dict.fromkeys(metrics)),
                    "source_fact_ids": fact_refs,
                }

    # 补充已深读 Git 仓库证据
    repos = db.query(GitRepository).all()
    for repo in repos:
        ev = repo.evidence_json or {}
        if not ev:
            continue
        short_name = repo.full_name.split("/")[-1]
        matched_key = next((k for k in candidates if short_name.lower() in k or k in short_name.lower()), None)
        if matched_key:
            candidates[matched_key]["repo_full_name"] = repo.full_name
            ev_notes = ev.get("highlights") or ev.get("metrics") or []
            if isinstance(ev_notes, list):
                candidates[matched_key]["bullets"].extend(str(x) for x in ev_notes[:3] if x)

    results: list[ProjectPitchCard] = []

    for info in candidates.values():
        p_name = info["project_name"]
        existing = db.query(ProjectPitchCard).filter(ProjectPitchCard.project_name == p_name).first()
        if existing and not force_refresh:
            results.append(existing)
            continue

        raw_sig = json.dumps(info, ensure_ascii=False, sort_keys=True).encode("utf-8")
        ck = build_cache_key("pilot_pitch_4layer", raw_sig, llm.text_model_signature(), "v4")
        cached_data = None if force_refresh else get_cached_result(db, ck)
        pitches: dict[str, str] = {}
        if cached_data:
            for k in ("pitch_15s", "pitch_60s", "deep_dive", "honest_boundary"):
                if cached_data.get(k):
                    pitches[k] = strip_markdown_for_boss(str(cached_data[k]))
        else:
            sys_prompt = (
                "你是一名真实的研发工程师，请基于真实项目资料、事实库摘录与代码证据写出用于Boss直聘聊天的4档自然口语讲法，像平时打字聊天。"
                "铁律：中文和英文、数字之间绝不要加空格；严禁使用Markdown、直角引号、破折号、有序分点或汇报腔；严禁编造资料外数字；严禁使用赋能/闭环/抓手/护栏/多维/主导/核心参与过等套话。"
                "pitch_15s只要一句大白话说明项目方向，用简称，绝不堆技术栈清单和评测百分比；pitch_60s面向HR说清项目是干嘛的和自己负责什么，别背在xx条评测集上达xx%；只有deep_dive才写底层架构与实测指标；honest_boundary诚实说明擅长方向和可迁移能力。"
                '仅返回JSON对象：{"pitch_15s":"","pitch_60s":"","deep_dive":"","honest_boundary":""}'
            )
            user_prompt = json.dumps(info, ensure_ascii=False)
            llm_out = llm.chat_json(sys_prompt, user_prompt, temperature=0.25)
            if not isinstance(llm_out, dict):
                detail = f"（{llm.last_error}）" if getattr(llm, "last_error", "") else ""
                raise LlmGenerationError(f"AI生成「{p_name}」话术失败{detail}，请检查模型配置或稍后重试。")
            for k in ("pitch_15s", "pitch_60s", "deep_dive", "honest_boundary"):
                val = strip_markdown_for_boss(str(llm_out.get(k) or ""))
                if val:
                    pitches[k] = val
            if not pitches.get("pitch_15s") or not pitches.get("pitch_60s"):
                raise LlmGenerationError(f"AI返回的「{p_name}」话术内容不完整，请重试。")
            set_cached_result(
                db,
                ck,
                task_type="pilot_pitch_4layer",
                model_signature=llm.text_model_signature(),
                payload=pitches,
            )

        if existing is None:
            existing = ProjectPitchCard(
                id=f"pitch_{uuid.uuid4().hex[:10]}",
                project_name=p_name,
                repo_full_name=info["repo_full_name"],
                role=info["role"],
                tech_keywords_json=info["tech_keywords"],
                metrics_json=info["metrics"],
                pitch_15s=pitches.get("pitch_15s", ""),
                pitch_60s=pitches.get("pitch_60s", ""),
                deep_dive=pitches.get("deep_dive", ""),
                honest_boundary=pitches.get("honest_boundary", ""),
                source_fact_ids_json=info["source_fact_ids"],
                verified_by_user=True,
            )
            db.add(existing)
        else:
            existing.repo_full_name = info["repo_full_name"] or existing.repo_full_name
            existing.role = info["role"] or existing.role
            existing.tech_keywords_json = info["tech_keywords"]
            existing.metrics_json = info["metrics"]
            existing.pitch_15s = pitches.get("pitch_15s", existing.pitch_15s)
            existing.pitch_60s = pitches.get("pitch_60s", existing.pitch_60s)
            existing.deep_dive = pitches.get("deep_dive", existing.deep_dive)
            existing.honest_boundary = pitches.get("honest_boundary", existing.honest_boundary)
            existing.source_fact_ids_json = info["source_fact_ids"]
        results.append(existing)

    db.commit()
    for card in results:
        db.refresh(card)
    return results


def update_pitch_card(db: Session, pitch_id: str, payload: ProjectPitchCardUpdate) -> ProjectPitchCard | None:
    card = db.get(ProjectPitchCard, pitch_id)
    if not card:
        return None
    for k, v in payload.model_dump(exclude_unset=True).items():
        if isinstance(v, str) and k in ("pitch_15s", "pitch_60s", "deep_dive", "honest_boundary"):
            setattr(card, k, strip_markdown_for_boss(v))
        else:
            setattr(card, k, v)
    db.commit()
    db.refresh(card)
    return card


# ---------------------------------------------------------------------------
# 同步投递看板
# ---------------------------------------------------------------------------


def sync_job_to_application(db: Session, job: DiscoveredJob, payload: SyncApplicationRequest) -> SyncApplicationResponse:
    pref = get_or_create_preferences(db)
    res_id = payload.resume_id or job.recommended_resume_id or pref.default_resume_id
    resume = db.get(ResumeVersion, res_id) if res_id else None

    if job.application_id:
        app_row = db.get(JobApplication, job.application_id)
    else:
        app_row = None

    if app_row is None:
        app_row = JobApplication(
            id=f"app_{uuid.uuid4().hex[:10]}",
            company=job.company or "未命名公司",
            role=job.title or "未命名岗位",
            city=job.city,
            salary_range=job.salary_raw,
            job_url=job.job_url,
            jd_text=job.jd_text,
            resume_id=resume.id if resume else None,
            resume_title_snapshot=resume.title if resume else job.recommended_resume_title,
            match_score=job.match_score,
            status=payload.status or "applied",
            notes=payload.notes or f"来自 Boss 自动求职助手（{job.tier} 级）",
        )
        db.add(app_row)
        db.flush()
        job.application_id = app_row.id

    opener_used = strip_markdown_for_boss(payload.opener_text or job.opener_draft or "")
    if payload.action_type == "greet_sent":
        job.status = "greeted"
    if opener_used:
        job.opener_draft = opener_used

    db.add(
        OutreachLog(
            id=f"out_{uuid.uuid4().hex[:10]}",
            platform=job.platform,
            source_channel=job.source_channel,
            discovered_job_id=job.id,
            action_type=payload.action_type,
            resume_id=resume.id if resume else None,
            message_preview=opener_used[:240],
        )
    )
    db.commit()
    db.refresh(job)
    quota = compute_quota_status(db, pref, job.platform)
    return SyncApplicationResponse(
        application_id=app_row.id,
        job=DiscoveredJobRead.model_validate(job),
        quota=quota,
    )


__all__ = [
    "LlmGenerationError",
    "LlmNotConfiguredError",
    "analyze_job_deep",
    "compute_quota_status",
    "evaluate_job_cards_batch",
    "generate_job_opener",
    "generate_project_pitch_cards",
    "get_or_create_pilot_token",
    "get_or_create_preferences",
    "get_pilot_status",
    "handle_incoming_hr_message",
    "parse_hr_active_days",
    "parse_salary_k",
    "record_sent_reply",
    "rotate_pilot_token",
    "split_into_boss_bubbles",
    "strip_markdown_for_boss",
    "sync_job_to_application",
    "update_pitch_card",
    "update_preferences",
]
