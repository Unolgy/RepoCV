"""Boss 直聘自动求职服务：

- 本地配对 Token 加密管理与求职设置
- 频控配额审计（今日/本小时上限、活跃时段）
- L1 0-Token 规则初筛（黑名单/僵尸 HR/薪资折算/跨端去重）与 L2 多版本语义精筛
- 4 档项目讲解话术（基于 Git 源码证据 + 已核验事实库 + 简历条目）
- Boss 聊天文本净化器（剥离 Markdown 与 AI 黑话、短句拆气泡）
- HR 自动对话状态机（HR/技术面试官/猎头角色识别、分级提示、未记录技能边界、约面提取）
"""

from __future__ import annotations

import hashlib
import json
import random
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import (
    AppSetting,
    DiscoveredJob,
    FactItem,
    GitRepository,
    HrConversation,
    HrMessage,
    JobApplication,
    JobPreference,
    OutreachLog,
    ProjectPitchCard,
    ResumeVersion,
)
from app.schemas.pilot import (
    AnalyzeJobRequest,
    DiscoveredJobRead,
    EvaluateBatchItem,
    EvaluateBatchRequest,
    EvaluateBatchResponse,
    GenerateOpenerRequest,
    GenerateOpenerResponse,
    HrConversationRead,
    HrMessageRead,
    IncomingHrMessageRequest,
    IncomingHrMessageResponse,
    JobPreferenceUpdate,
    PilotQuotaStatus,
    PilotStatusResponse,
    ProjectPitchCardUpdate,
    ReplyOption,
    SyncApplicationRequest,
    SyncApplicationResponse,
)
from app.schemas.resume import ResumeDocument
from app.services.ai_cache import build_cache_key, get_cached_result, set_cached_result
from app.services.anti_slop_guard import lint_text
from app.services.ats_scorer import extract_jd_keywords, score_jd_match
from app.services.crypto import decrypt_json, encrypt_json
from app.services.llm_client import LlmClient
from app.services.pilot_fsm import (
    _INTERVIEW_TIME_RE,
    _MEETING_TOOL_RE,
    _classify_hr_message as _fsm_classify_hr_message,
    _detect_persona,
    _extract_interview_info,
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

_DEFAULT_EXCLUDE_KEYWORDS = ["外包", "驻场", "OD", "培训", "销售", "客服", "电销"]
_DEFAULT_TARGET_ROLES = ["后端开发", "全栈开发", "AI 应用"]

_LLM_UNCONFIGURED_MSG = (
    "尚未配置文本大模型，请先在右上角设置中配置（如DeepSeek、OpenAI或本地Ollama），"
    "再由AI读取你的简历和代码证据自动生成。"
)


class LlmNotConfiguredError(ValueError):
    """未配置文本大模型，无法执行纯 AI 生成。"""


class LlmGenerationError(RuntimeError):
    """文本大模型调用失败或未返回有效内容。"""


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _local_day_start_utc() -> datetime:
    now_local = datetime.now().astimezone()
    start_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    return start_local.astimezone(timezone.utc)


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
    row = db.get(AppSetting, _PILOT_TOKEN_SETTING_KEY)
    enc = encrypt_json({"token": token})
    if row is None:
        row = AppSetting(key=_PILOT_TOKEN_SETTING_KEY, value_encrypted=enc)
        db.add(row)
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


def get_or_create_preferences(db: Session) -> JobPreference:
    pref = db.get(JobPreference, "default")
    if pref is not None:
        return pref
    first_resume = db.query(ResumeVersion).order_by(ResumeVersion.is_master.asc(), ResumeVersion.updated_at.desc()).first()
    pref = JobPreference(
        id="default",
        automation_level="L2",
        auto_greet_min_score=75,
        yellow_auto_send_sec=0,
        target_roles_json=list(_DEFAULT_TARGET_ROLES),
        target_cities_json=[],
        salary_min_k=0,
        exclude_keywords_json=list(_DEFAULT_EXCLUDE_KEYWORDS),
        exclude_companies_json=[],
        min_hr_active_days=14,
        availability_text="",
        salary_expectation_text="",
        daily_greet_limit=35,
        hourly_greet_limit=10,
        active_hours_start=9,
        active_hours_end=21,
        default_resume_id=first_resume.id if first_resume else None,
        boss_attachment_map_json={},
    )
    db.add(pref)
    try:
        db.commit()
        db.refresh(pref)
        return pref
    except IntegrityError:
        db.rollback()
        existing = db.get(JobPreference, "default")
        if existing is not None:
            return existing
        raise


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


def compute_quota_status(db: Session, pref: JobPreference, platform: str = "boss") -> PilotQuotaStatus:
    day_start = _local_day_start_utc()
    hour_start = _utcnow() - timedelta(hours=1)
    today_cnt = (
        db.query(OutreachLog)
        .filter(
            OutreachLog.platform == platform,
            OutreachLog.action_type == "greet_sent",
            OutreachLog.created_at >= day_start,
        )
        .count()
    )
    hour_cnt = (
        db.query(OutreachLog)
        .filter(
            OutreachLog.platform == platform,
            OutreachLog.action_type == "greet_sent",
            OutreachLog.created_at >= hour_start,
        )
        .count()
    )
    local_hour = datetime.now().astimezone().hour
    within_hours = pref.active_hours_start <= local_hour < pref.active_hours_end
    can_greet = True
    reason = ""
    if today_cnt >= pref.daily_greet_limit:
        can_greet = False
        reason = f"已达今日打招呼上限（{today_cnt}/{pref.daily_greet_limit}）"
    elif hour_cnt >= pref.hourly_greet_limit:
        can_greet = False
        reason = f"已达本小时打招呼上限（{hour_cnt}/{pref.hourly_greet_limit}）"
    elif not within_hours:
        can_greet = False
        reason = f"当前不在活跃时段（{pref.active_hours_start}:00–{pref.active_hours_end}:00）"

    return PilotQuotaStatus(
        today_greeted=today_cnt,
        daily_limit=pref.daily_greet_limit,
        hour_greeted=hour_cnt,
        hourly_limit=pref.hourly_greet_limit,
        within_active_hours=within_hours,
        can_auto_greet=can_greet,
        block_reason=reason,
    )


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
# L1 规则筛选与去重（文本与薪资工具已拆至 pilot_text.py）
# ---------------------------------------------------------------------------


def _compute_dedup_key(platform: str, external_job_id: str, company: str, title: str, city: str) -> str:
    ext = (external_job_id or "").strip()
    if ext:
        return f"{platform}:{ext}"
    norm = f"{company.strip().lower()}|{title.strip().lower()}|{city.strip().lower()}"
    digest = hashlib.sha256(norm.encode("utf-8")).hexdigest()[:24]
    return f"{platform}:h_{digest}"


def _check_l1_filters(
    pref: JobPreference,
    *,
    company: str,
    title: str,
    city: str,
    salary_raw: str,
    hr_active_text: str,
    extra_text: str = "",
) -> tuple[str, str]:
    blob = f"{company} {title} {extra_text}".lower()
    for kw in pref.exclude_keywords_json or []:
        clean_kw = str(kw).strip()
        if clean_kw and clean_kw.lower() in blob:
            return "filtered_out", f"命中黑名单关键词：{clean_kw}"

    for comp in pref.exclude_companies_json or []:
        clean_comp = str(comp).strip()
        if clean_comp and clean_comp.lower() in company.lower():
            return "filtered_out", f"命中屏蔽公司：{clean_comp}"

    cities = [c.strip() for c in (pref.target_cities_json or []) if c.strip()]
    if cities and city.strip() and not any(c in city or city in c for c in cities):
        return "filtered_out", f"城市不符（期望：{'/'.join(cities)}）"

    sal_min, sal_max = parse_salary_k(salary_raw)
    if pref.salary_min_k and pref.salary_min_k > 0 and sal_max is not None and sal_max < pref.salary_min_k:
        return "filtered_out", f"薪资上限 {sal_max}K 低于底线 {pref.salary_min_k}K"

    active_days = parse_hr_active_days(hr_active_text)
    if active_days is not None and active_days > (pref.min_hr_active_days or 14):
        return "filtered_out", f"HR 长期未活跃（{hr_active_text}）"

    return "passed", ""


def _tier_from_score(score: int, filter_status: str) -> str:
    if filter_status != "passed" or score < 50:
        return "skip"
    if score >= 80:
        return "S"
    if score >= 65:
        return "A"
    return "B"


def _resume_plain_text(row: ResumeVersion) -> str:
    doc = ResumeDocument.model_validate(row.document_json)
    chunks = [doc.basics.target_role, doc.basics.tagline]
    for m in doc.modules:
        if not m.visible:
            continue
        chunks.append(m.title)
        chunks.append(m.content)
        for it in m.items:
            if it.hidden:
                continue
            chunks.extend([it.title, it.role, it.category, it.skills_text, it.summary, it.detail])
            chunks.extend(it.tech_tags or [])
            chunks.extend(b.text for b in it.bullets)
    return "\n".join(c for c in chunks if c)


def _pick_best_resume_lightweight(
    resumes: list[ResumeVersion],
    pref: JobPreference,
    query_text: str,
) -> tuple[ResumeVersion | None, int, list[str]]:
    if not resumes:
        return None, 50, []
    keywords = extract_jd_keywords(query_text, limit=18)
    q_low = query_text.lower()
    best_row = resumes[0]
    best_score = -1
    best_hits: list[str] = []
    for row in resumes:
        txt_low = _resume_plain_text(row).lower()
        hits = [k for k in keywords if k.lower() in txt_low]
        role_bonus = 0
        for tok in re.split(r"[/\s·,，]+", row.target_role or ""):
            if len(tok) >= 2 and tok.lower() in q_low:
                role_bonus = 18
                break
        if keywords:
            sc = int(round((len(hits) / len(keywords)) * 75)) + role_bonus + 15
        else:
            sc = 62 + role_bonus
        if pref.default_resume_id and row.id == pref.default_resume_id:
            sc += 1
        sc = max(25, min(95, sc))
        if sc > best_score:
            best_score = sc
            best_row = row
            best_hits = hits
    return best_row, best_score, best_hits


def evaluate_job_cards_batch(db: Session, payload: EvaluateBatchRequest) -> EvaluateBatchResponse:
    pref = get_or_create_preferences(db)
    resumes = db.query(ResumeVersion).order_by(ResumeVersion.is_master.asc(), ResumeVersion.updated_at.desc()).all()
    apps = db.query(JobApplication).all()
    applied_pairs = {(a.company.strip().lower(), a.role.strip().lower()) for a in apps}

    out_items: list[EvaluateBatchItem] = []
    passed_cnt = 0
    filtered_cnt = 0

    for card in payload.items:
        dedup_key = _compute_dedup_key(payload.platform, card.external_job_id, card.company, card.title, card.city)
        sal_min, sal_max = parse_salary_k(card.salary_raw)
        filter_status, filter_reason = _check_l1_filters(
            pref,
            company=card.company,
            title=card.title,
            city=card.city,
            salary_raw=card.salary_raw,
            hr_active_text=card.hr_active_text,
            extra_text=" ".join(card.tags) + " " + card.jd_text[:200],
        )
        query_blob = f"{card.title} {' '.join(card.tags)} {card.jd_text}"
        best_res, score, hits = _pick_best_resume_lightweight(resumes, pref, query_blob)
        if filter_status != "passed":
            score = min(score, 35)
        tier = _tier_from_score(score, filter_status)

        job = db.query(DiscoveredJob).filter(DiscoveredJob.dedup_key == dedup_key).first()
        if job is None:
            job = DiscoveredJob(
                id=f"job_{uuid.uuid4().hex[:10]}",
                platform=payload.platform,
                source_channel=payload.source_channel,
                external_job_id=card.external_job_id,
                dedup_key=dedup_key,
                company=card.company,
                company_intro=card.company_intro,
                title=card.title,
                city=card.city,
                salary_raw=card.salary_raw,
                salary_min_k=sal_min,
                salary_max_k=sal_max,
                hr_name=card.hr_name,
                hr_title=card.hr_title,
                hr_active_text=card.hr_active_text,
                job_url=card.job_url,
                jd_text=card.jd_text,
                filter_status=filter_status,
                filter_reason=filter_reason,
                tier=tier,
                match_score=score,
                recommended_resume_id=best_res.id if best_res else None,
                recommended_resume_title=best_res.title if best_res else "",
                match_summary_json={"matched_keywords": hits[:8], "stage": "L1"},
                status="ignored" if filter_status != "passed" else "new",
            )
            db.add(job)
        else:
            job.filter_status = filter_status
            job.filter_reason = filter_reason
            if job.match_summary_json.get("stage") != "L2":
                job.tier = tier
                job.match_score = score
                job.recommended_resume_id = best_res.id if best_res else job.recommended_resume_id
                job.recommended_resume_title = best_res.title if best_res else job.recommended_resume_title
            if card.hr_active_text:
                job.hr_active_text = card.hr_active_text
            if card.jd_text and not job.jd_text:
                job.jd_text = card.jd_text
            if card.company_intro and not job.company_intro:
                job.company_intro = card.company_intro

        already_applied = bool(job.application_id) or (
            card.company.strip().lower(),
            card.title.strip().lower(),
        ) in applied_pairs
        if filter_status == "passed":
            passed_cnt += 1
        else:
            filtered_cnt += 1
        out_items.append(
            EvaluateBatchItem(
                job_id=job.id,
                dedup_key=dedup_key,
                company=card.company,
                company_intro=card.company_intro,
                title=card.title,
                filter_status=filter_status,  # type: ignore[arg-type]
                filter_reason=filter_reason,
                tier=job.tier,  # type: ignore[arg-type]
                match_score=job.match_score,
                recommended_resume_id=job.recommended_resume_id,
                recommended_resume_title=job.recommended_resume_title,
                already_applied=already_applied,
                should_inspect_detail=(filter_status == "passed" and not already_applied),
            )
        )

    db.commit()
    return EvaluateBatchResponse(
        total=len(out_items),
        passed_count=passed_cnt,
        filtered_count=filtered_cnt,
        items=out_items,
    )


def analyze_job_deep(db: Session, payload: AnalyzeJobRequest) -> DiscoveredJob:
    pref = get_or_create_preferences(db)
    dedup_key = _compute_dedup_key(payload.platform, payload.external_job_id, payload.company, payload.title, payload.city)
    sal_min, sal_max = parse_salary_k(payload.salary_raw)
    filter_status, filter_reason = _check_l1_filters(
        pref,
        company=payload.company,
        title=payload.title,
        city=payload.city,
        salary_raw=payload.salary_raw,
        hr_active_text=payload.hr_active_text,
        extra_text=payload.jd_text[:400],
    )

    resumes = db.query(ResumeVersion).order_by(ResumeVersion.is_master.asc(), ResumeVersion.updated_at.desc()).all()
    best_res: ResumeVersion | None = None
    best_report = None
    for row in resumes:
        rep = score_jd_match(db, row, payload.jd_text, payload.title, persist=False)
        if best_report is None or rep.overall_score > best_report.overall_score:
            best_report = rep
            best_res = row

    score = best_report.overall_score if best_report else 60
    if filter_status != "passed":
        score = min(score, 40)
    tier = _tier_from_score(score, filter_status)

    summary = {
        "stage": "L2",
        "matched_keywords": best_report.matched_keywords if best_report else [],
        "missing_keywords": best_report.missing_keywords[:8] if best_report else [],
        "highlights": (
            [f"命中核心关键词：{'、'.join(best_report.matched_keywords[:5])}"]
            if best_report and best_report.matched_keywords
            else ["岗位方向与当前档案基础匹配"]
        ),
        "risks": (
            [filter_reason]
            if filter_reason
            else (
                [f"简历暂未体现：{'、'.join(best_report.missing_keywords[:4])}"]
                if best_report and best_report.missing_keywords
                else []
            )
        ),
        "top_projects": [p.model_dump() for p in best_report.top_projects] if best_report else [],
    }

    job = db.query(DiscoveredJob).filter(DiscoveredJob.dedup_key == dedup_key).first()
    if job is None:
        job = DiscoveredJob(
            id=f"job_{uuid.uuid4().hex[:10]}",
            platform=payload.platform,
            source_channel=payload.source_channel,
            external_job_id=payload.external_job_id,
            dedup_key=dedup_key,
            company=payload.company,
            company_intro=payload.company_intro,
            title=payload.title,
            city=payload.city,
            salary_raw=payload.salary_raw,
            salary_min_k=sal_min,
            salary_max_k=sal_max,
            hr_name=payload.hr_name,
            hr_title=payload.hr_title,
            hr_active_text=payload.hr_active_text,
            job_url=payload.job_url,
            jd_text=payload.jd_text,
            filter_status=filter_status,
            filter_reason=filter_reason,
            tier=tier,
            match_score=score,
            recommended_resume_id=best_res.id if best_res else None,
            recommended_resume_title=best_res.title if best_res else "",
            match_summary_json=summary,
            status="ignored" if filter_status != "passed" else ("queued" if score >= pref.auto_greet_min_score else "new"),
        )
        db.add(job)
    else:
        job.company = payload.company or job.company
        job.company_intro = payload.company_intro or job.company_intro
        job.title = payload.title or job.title
        job.city = payload.city or job.city
        job.salary_raw = payload.salary_raw or job.salary_raw
        job.salary_min_k = sal_min if sal_min is not None else job.salary_min_k
        job.salary_max_k = sal_max if sal_max is not None else job.salary_max_k
        job.hr_name = payload.hr_name or job.hr_name
        job.hr_title = payload.hr_title or job.hr_title
        job.hr_active_text = payload.hr_active_text or job.hr_active_text
        job.job_url = payload.job_url or job.job_url
        job.jd_text = payload.jd_text or job.jd_text
        job.filter_status = filter_status
        job.filter_reason = filter_reason
        job.tier = tier
        job.match_score = score
        job.recommended_resume_id = best_res.id if best_res else job.recommended_resume_id
        job.recommended_resume_title = best_res.title if best_res else job.recommended_resume_title
        job.match_summary_json = summary
        if job.status == "new" and filter_status == "passed" and score >= pref.auto_greet_min_score:
            job.status = "queued"

    db.commit()
    db.refresh(job)
    return job


# ---------------------------------------------------------------------------
# 4 档项目讲解话术（纯 AI 读取简历 + 事实库 + Git 证据生成）
# ---------------------------------------------------------------------------


def _build_resume_context(db: Session, resume_id: str | None) -> dict[str, Any]:
    """抽取目标简历的结构化真实资料，供 AI 完整理解候选人背景。"""
    row: ResumeVersion | None = db.get(ResumeVersion, resume_id) if resume_id else None
    if row is None:
        row = (
            db.query(ResumeVersion)
            .order_by(ResumeVersion.is_master.desc(), ResumeVersion.updated_at.desc())
            .first()
        )
    if row is None:
        return {}
    doc = ResumeDocument.model_validate(row.document_json)
    education: list[dict[str, str]] = []
    experiences: list[dict[str, Any]] = []
    skills: list[str] = []
    for mod in doc.modules:
        if not mod.visible:
            continue
        if mod.type == "education":
            for it in mod.items:
                if it.hidden:
                    continue
                education.append(
                    {
                        "school": it.title,
                        "major": it.role,
                        "date": it.date_range,
                        "note": strip_markdown_for_boss(it.summary)[:120],
                    }
                )
        elif mod.type in ("experience", "projects"):
            for it in mod.items:
                if it.hidden or not it.title.strip():
                    continue
                experiences.append(
                    {
                        "section": mod.type,
                        "name": it.title.strip(),
                        "role": it.role.strip(),
                        "date": it.date_range.strip(),
                        "summary": strip_markdown_for_boss(it.summary)[:160],
                        "highlights": [strip_markdown_for_boss(b.text)[:160] for b in it.bullets[:3] if b.text.strip()],
                    }
                )
        elif mod.type == "skills":
            for it in mod.items:
                if it.hidden:
                    continue
                txt = strip_markdown_for_boss(it.summary or " ".join(b.text for b in it.bullets))
                if txt:
                    skills.append(txt[:160])
    return {
        "resume_title": row.title,
        "name": doc.basics.name,
        "target_role": doc.basics.target_role or row.target_role,
        "status_line": doc.basics.status_line,
        "city": doc.basics.location,
        "education": education[:3],
        "experiences_and_projects": experiences[:8],
        "skills": skills[:8],
    }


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
                "仅返回JSON对象：{\"pitch_15s\":\"\",\"pitch_60s\":\"\",\"deep_dive\":\"\",\"honest_boundary\":\"\"}"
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
# 千岗千面开场白 & 同步投递看板
# ---------------------------------------------------------------------------


def _select_top_pitches(db: Session, query_text: str, limit: int = 2) -> list[ProjectPitchCard]:
    pitches = (
        db.query(ProjectPitchCard)
        .filter(ProjectPitchCard.verified_by_user.is_(True))
        .order_by(ProjectPitchCard.updated_at.desc())
        .all()
    )
    if not pitches:
        return []
    q_low = (query_text or "").lower()
    scored: list[tuple[int, ProjectPitchCard]] = []
    for p in pitches:
        hits = sum(1 for kw in (p.tech_keywords_json or []) if kw.lower() in q_low)
        if p.project_name.lower() in q_low:
            hits += 5
        scored.append((hits, p))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in scored[:limit]]


def _select_best_pitch(db: Session, query_text: str) -> ProjectPitchCard | None:
    top = _select_top_pitches(db, query_text, limit=1)
    return top[0] if top else None


def _short_company_focus(company_intro: str) -> str:
    clean = strip_markdown_for_boss(company_intro or "").replace("\n", " ").strip()
    if not clean:
        return ""
    first_sent = re.split(r"[。！？;；]", clean, maxsplit=1)[0].strip()
    first_sent = re.sub(r"^(?:专注于?|致力于|聚焦于?|主要从事|主营|深耕于?)\s*", "", first_sent).strip()
    return first_sent[:36].rstrip("，,、 ")


def _relevant_verified_facts(db: Session, query_text: str, limit: int = 6) -> list[str]:
    facts = (
        db.query(FactItem)
        .filter(FactItem.verification_status == "verified")
        .order_by(FactItem.updated_at.desc())
        .limit(40)
        .all()
    )
    if not facts:
        return []
    q_low = (query_text or "").lower()
    kws = [k.lower() for k in extract_jd_keywords(query_text, limit=10)]
    scored: list[tuple[int, str]] = []
    for f in facts:
        blob = f"{f.title} {f.source_excerpt or ''}".strip()
        if not blob:
            continue
        low = blob.lower()
        hits = sum(1 for k in kws if k in low)
        if f.title and f.title.lower() in q_low:
            hits += 4
        snippet = strip_markdown_for_boss(f"{f.title}：{f.source_excerpt}" if f.source_excerpt else f.title)[:140]
        scored.append((hits, snippet))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [s for _, s in scored[:limit]]


def generate_job_opener(db: Session, job: DiscoveredJob, payload: GenerateOpenerRequest) -> GenerateOpenerResponse:
    llm = LlmClient(db)
    if not llm.is_text_configured():
        raise LlmNotConfiguredError(_LLM_UNCONFIGURED_MSG)

    pref = get_or_create_preferences(db)
    quota = compute_quota_status(db, pref, job.platform)
    res_id = payload.resume_id or job.recommended_resume_id or pref.default_resume_id
    resume = db.get(ResumeVersion, res_id) if res_id else None
    resume_ctx = _build_resume_context(db, res_id)
    pitch = _select_best_pitch(db, f"{job.title} {job.company_intro} {job.jd_text}")
    fact_snippets = _relevant_verified_facts(
        db, f"{job.title} {job.company_intro} {job.jd_text}", limit=6
    )
    matched_kws = list((job.match_summary_json or {}).get("matched_keywords") or [])
    cited: list[str] = []
    if pitch:
        cited.append(f"项目讲解卡：{pitch.project_name}")
    if resume:
        cited.append(f"简历版本：{resume.title}")
    if (job.company_intro or "").strip():
        cited.append("岗位信息：公司简介与业务方向")
    if fact_snippets:
        cited.append(f"已核验事实库：{len(fact_snippets)}条")

    intro_ctx = (job.company_intro or "")[:600]
    jd_ctx = (job.jd_text or "")[:1000]
    cache_input = json.dumps(
        {
            "job_id": job.id,
            "intro": intro_ctx,
            "jd": jd_ctx,
            "tone": payload.tone,
            "max_chars": payload.max_chars,
            "ask": payload.ask_company_question,
            "resume": resume_ctx,
            "pitch": pitch.pitch_15s if pitch else "",
            "avail": pref.availability_text,
            "facts": fact_snippets,
        },
        ensure_ascii=False,
        sort_keys=True,
    ).encode("utf-8")
    ck = build_cache_key("pilot_opener", cache_input, llm.text_model_signature(), "v5")
    hit = None if payload.force_refresh else get_cached_result(db, ck)
    cached = False
    opener = ""
    if hit and hit.get("opener_text"):
        opener = strip_markdown_for_boss(str(hit["opener_text"]))
        cached = True
    else:
        question_rule = (
            "结尾结合公司简介或岗位内容，随口问1个真关心的问题（比如偏业务还是偏底层、团队现阶段重点在哪，别问空话）。"
            if payload.ask_company_question
            else "结尾自然问一句方便先发份简历看看吗。"
        )
        sys_prompt = (
            "你是求职者本人在手机上给Boss直聘HR发第一条消息，必须先读懂候选人的真实简历与事实库、对方公司简介和岗位JD，再写1到2句短促、顺口、像活人随手打的话。"
            "两条死规矩：1)中文和英文、数字之间绝不要加空格；2)第一条打招呼绝对不要堆砌技术栈、算法词或背诵简历评测数据（比如在xx上达xx%），只提一句自己做过类似方向就行。"
            "严禁使用Markdown、直角引号、破折号、冒号分点；严禁出现贵司、高度契合、非常荣幸、赋能、闭环、抓手、护栏、多维、主导/核心参与过等套话；禁止捏造数字或简历里没有的经历；"
            f"{question_rule}"
            f"口吻：{'实在干练、像正常人打招呼' if payload.tone == 'pragmatic' else '克制直接、少客套'}，控制在40到{min(90, payload.max_chars)}字内。"
            "只返回JSON：{\"opener_text\":\"...\"}"
        )
        user_prompt = json.dumps(
            {
                "hr_name": job.hr_name,
                "hr_title": job.hr_title,
                "company": job.company,
                "company_intro": intro_ctx,
                "job_title": job.title,
                "jd_text": jd_ctx,
                "matched_keywords": matched_kws[:6],
                "candidate_resume": resume_ctx,
                "matched_project_pitch": (
                    {
                        "project_name": pitch.project_name,
                        "pitch_15s": pitch.pitch_15s,
                        "pitch_60s": pitch.pitch_60s,
                    }
                    if pitch
                    else None
                ),
                "verified_fact_snippets": fact_snippets,
                "availability": pref.availability_text,
                "ask_company_question": payload.ask_company_question,
            },
            ensure_ascii=False,
        )
        llm_out = llm.chat_json(sys_prompt, user_prompt, temperature=0.35)
        if not isinstance(llm_out, dict) or not str(llm_out.get("opener_text") or "").strip():
            detail = f"（{llm.last_error}）" if getattr(llm, "last_error", "") else ""
            raise LlmGenerationError(f"AI生成开场白失败{detail}，请检查模型配置或稍后重试。")
        opener = strip_markdown_for_boss(str(llm_out["opener_text"]))
        if not opener:
            raise LlmGenerationError("AI返回的开场白为空，请重试。")
        set_cached_result(
            db,
            ck,
            task_type="pilot_opener",
            model_signature=llm.text_model_signature(),
            payload={"opener_text": opener},
        )

    issues = lint_text(opener)
    slop_warnings = [i.message for i in issues if i.category in ("ai_buzzword", "code_leak", "format_issue")]
    bubbles = split_into_boss_bubbles(opener)

    job.opener_draft = opener
    db.commit()

    should_auto = True
    block_reason = ""
    if job.filter_status != "passed":
        should_auto = False
        block_reason = job.filter_reason or "岗位未通过规则筛选"
    elif job.match_score < pref.auto_greet_min_score:
        should_auto = False
        block_reason = f"匹配分 {job.match_score} 低于自动投递线 {pref.auto_greet_min_score}"
    elif pref.automation_level == "L1":
        should_auto = False
        block_reason = "当前处于 L1 纯辅助模式（需人工点击发送）"
    elif not quota.can_auto_greet:
        should_auto = False
        block_reason = quota.block_reason

    return GenerateOpenerResponse(
        opener_text=opener,
        bubbles=bubbles,
        used_resume_id=resume.id if resume else None,
        used_resume_title=resume.title if resume else "",
        cited_sources=cited,
        slop_warnings=slop_warnings,
        should_auto_greet=should_auto,
        auto_greet_block_reason=block_reason,
        generation_mode="llm",
        cached=cached,
    )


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


# ---------------------------------------------------------------------------
# HR 自动对话状态机（核心分类规则已拆至 pilot_fsm.py）
# ---------------------------------------------------------------------------


def _classify_hr_message(
    db: Session,
    message_text: str,
) -> tuple[str, str, str, str, list[str], dict[str, Any]]:
    return _fsm_classify_hr_message(db, message_text, _resume_plain_text)


def handle_incoming_hr_message(db: Session, payload: IncomingHrMessageRequest) -> IncomingHrMessageResponse:
    pref = get_or_create_preferences(db)
    conv: HrConversation | None = None
    if payload.conversation_id:
        conv = db.get(HrConversation, payload.conversation_id)
    if conv is None and payload.external_chat_id:
        conv = (
            db.query(HrConversation)
            .filter(
                HrConversation.platform == payload.platform,
                HrConversation.external_chat_id == payload.external_chat_id,
            )
            .first()
        )
    if conv is None and payload.company and payload.hr_name:
        conv = (
            db.query(HrConversation)
            .filter(
                HrConversation.platform == payload.platform,
                HrConversation.company == payload.company,
                HrConversation.hr_name == payload.hr_name,
            )
            .first()
        )

    persona = _detect_persona(payload.hr_title or (conv.hr_title if conv else ""), payload.message_text)
    intent, next_state, risk_level, risk_reason, ungrounded, extracted_interview = _classify_hr_message(
        db, payload.message_text
    )

    linked_job: DiscoveredJob | None = None
    linked_job_id = payload.discovered_job_id or (conv.discovered_job_id if conv else None)
    if linked_job_id:
        linked_job = db.get(DiscoveredJob, linked_job_id)

    effective_company_intro = (
        payload.company_intro.strip()
        or (conv.company_intro.strip() if conv and conv.company_intro else "")
        or (linked_job.company_intro.strip() if linked_job and linked_job.company_intro else "")
    )
    effective_jd_text = (
        payload.jd_text.strip()
        or (conv.jd_text.strip() if conv and conv.jd_text else "")
        or (linked_job.jd_text.strip() if linked_job and linked_job.jd_text else "")
    )

    recent_history: list[dict[str, str]] = []
    if conv is not None:
        prior_msgs = (
            db.query(HrMessage)
            .filter(HrMessage.conversation_id == conv.id, HrMessage.sender.in_(("hr", "me")))
            .order_by(HrMessage.created_at.desc())
            .limit(10)
            .all()
        )
        for pm in reversed(prior_msgs):
            recent_history.append(
                {
                    "role": "hr" if pm.sender == "hr" else "me",
                    "content": pm.content[:300],
                }
            )

    if conv is None:
        conv = HrConversation(
            id=f"conv_{uuid.uuid4().hex[:10]}",
            platform=payload.platform,
            source_channel=payload.source_channel,
            external_chat_id=payload.external_chat_id,
            discovered_job_id=payload.discovered_job_id,
            company=payload.company or "待补充公司",
            company_intro=effective_company_intro,
            job_title=payload.job_title or "待补充岗位",
            jd_text=effective_jd_text,
            hr_name=payload.hr_name or "HR",
            hr_title=payload.hr_title,
            hr_persona=persona,
            state=next_state,
            risk_level=risk_level,
            risk_reason=risk_reason,
            paused_for_human=(risk_level == "red"),
            extracted_interview_json=extracted_interview,
            unread_count=1,
            last_message_at=_utcnow(),
        )
        db.add(conv)
        db.flush()
    else:
        conv.hr_persona = persona
        conv.state = next_state
        conv.risk_level = risk_level
        conv.risk_reason = risk_reason
        conv.paused_for_human = risk_level == "red"
        if effective_company_intro:
            conv.company_intro = effective_company_intro
        if effective_jd_text:
            conv.jd_text = effective_jd_text
        if extracted_interview:
            conv.extracted_interview_json = extracted_interview
        conv.unread_count = int(conv.unread_count or 0) + 1
        conv.last_message_at = _utcnow()

    hr_msg = HrMessage(
        id=f"msg_{uuid.uuid4().hex[:10]}",
        conversation_id=conv.id,
        sender="hr",
        content=payload.message_text.strip(),
        intent=intent,
        risk_level=risk_level,
        cited_sources_json=[],
        delivery_status="received",
    )
    db.add(hr_msg)

    # 匹配最适合的简历附件名称 & 项目讲解卡
    resume_id = payload.resume_id or conv.resume_id_sent or pref.default_resume_id
    resume = db.get(ResumeVersion, resume_id) if resume_id else None
    att_map = pref.boss_attachment_map_json or {}
    recommended_attachment = ""
    if resume:
        recommended_attachment = att_map.get(resume.id) or f"{resume.title}.pdf"

    query_ctx = f"{conv.job_title} {effective_company_intro} {effective_jd_text} {payload.message_text}"
    top_pitches = _select_top_pitches(db, query_ctx, limit=2)
    fact_snippets = _relevant_verified_facts(db, query_ctx, limit=6)
    resume_ctx = _build_resume_context(db, resume_id)
    cited: list[str] = []
    for p in top_pitches:
        cited.append(f"项目讲解卡：{p.project_name}")
    if resume:
        cited.append(f"简历版本：{resume.title}")
    if effective_company_intro:
        cited.append("岗位信息：公司简介与业务方向")
    if pref.availability_text:
        cited.append("硬约束：到岗与实习时间")

    options: list[ReplyOption] = []
    generation_mode = "unconfigured"
    ai_error = ""
    llm = LlmClient(db)

    if not llm.is_text_configured():
        ai_error = _LLM_UNCONFIGURED_MSG
    else:
        generation_mode = "failed"
        sys_prompt = (
            "你是求职者本人，正在Boss直聘手机聊天窗实时回HR或技术主管。"
            "必须结合候选人的真实简历、已核验事实库、项目讲解卡、对方公司简介、岗位JD和对话历史，针对对方最新一句话生成自然、简短、像活人打字的回复，一般1到2句话就够了。"
            "铁律："
            "1)中文和英文、数字之间绝不要加空格；"
            "2)问啥答啥，对方没明确问技术细节、算法或指标时，绝不主动扯技术栈、绝不背诵在xx上达xx%这类简历指标；"
            "3)严禁使用Markdown、直角引号、破折号或分点1.2.；严禁出现客服腔、三段式总结以及赋能/闭环/抓手/护栏/多维/贵司/高度契合/主导/核心参与过等套话；"
            "4)严禁编造任何数字、经历或事实库里没有的技术；如果ungrounded_skills非空，老实说没用过但上手快；"
            "5)只有tech_deep_dive或对方明确问性能/延迟/并发/架构时才带出真实技术细节和指标；"
            "6)若intent为resume_request，简短说这就发简历并顺口带上附件名；interview_invite表示先核对日程再回准信；salary_negotiation保守引用预期并反问预算范围。"
            "请返回3个不同侧重的候选回复JSON："
            "{\"options\":["
            "{\"label\":\"随手短回版\",\"style\":\"concise\",\"content\":\"...\"},"
            "{\"label\":\"带项目细节版\",\"style\":\"project\",\"content\":\"...\"},"
            "{\"label\":\"顺口推进版\",\"style\":\"polite\",\"content\":\"...\"}"
            "]}"
        )
        user_prompt = json.dumps(
            {
                "company": conv.company,
                "company_intro": effective_company_intro[:600],
                "job_title": conv.job_title,
                "jd_text": effective_jd_text[:1000],
                "hr_name": conv.hr_name,
                "hr_title": conv.hr_title,
                "hr_persona": persona,
                "intent": intent,
                "risk_level": risk_level,
                "latest_hr_message": payload.message_text.strip(),
                "recent_history": recent_history,
                "ungrounded_skills": ungrounded,
                "extracted_interview": extracted_interview,
                "availability_text": pref.availability_text,
                "salary_expectation_text": pref.salary_expectation_text,
                "recommended_attachment": recommended_attachment if intent == "resume_request" else "",
                "candidate_resume": resume_ctx,
                "verified_project_pitches": [
                    {
                        "project_name": p.project_name,
                        "role": p.role,
                        "tech_keywords": p.tech_keywords_json or [],
                        "metrics": p.metrics_json or [],
                        "pitch_15s": p.pitch_15s,
                        "pitch_60s": p.pitch_60s,
                        "deep_dive": p.deep_dive,
                        "honest_boundary": p.honest_boundary,
                    }
                    for p in top_pitches
                ],
                "verified_fact_snippets": fact_snippets,
            },
            ensure_ascii=False,
        )
        llm_out = llm.chat_json(sys_prompt, user_prompt, temperature=0.35)
        raw_opts = llm_out.get("options") if isinstance(llm_out, dict) else None
        if isinstance(raw_opts, list):
            allowed_styles = {"concise", "project", "polite", "boundary"}
            llm_options: list[ReplyOption] = []
            for item in raw_opts[:4]:
                if not isinstance(item, dict):
                    continue
                content = strip_markdown_for_boss(str(item.get("content") or ""))
                if not content:
                    continue
                raw_style = str(item.get("style") or "concise").strip()
                style = (
                    raw_style
                    if raw_style in allowed_styles
                    else ("boundary" if intent in ("ungrounded_skill", "salary_negotiation") else "concise")
                )
                label = str(item.get("label") or "AI回复").strip()[:20]
                llm_options.append(
                    ReplyOption(
                        label=label,
                        content=content,
                        bubbles=split_into_boss_bubbles(content),
                        style=style,  # type: ignore[arg-type]
                    )
                )
            if llm_options:
                options = llm_options
                generation_mode = "llm"
            else:
                ai_error = "AI未返回有效回复建议，请检查模型配置或稍后重试。"
        else:
            detail = f"（{llm.last_error}）" if getattr(llm, "last_error", "") else ""
            ai_error = f"AI回复生成失败{detail}，请检查模型配置或稍后重试。"

    primary_bubbles: list[str] = []
    if options:
        primary = options[0]
        primary_bubbles = primary.bubbles
        draft_msg = HrMessage(
            id=f"msg_{uuid.uuid4().hex[:10]}",
            conversation_id=conv.id,
            sender="ai_draft",
            content=primary.content,
            intent=intent,
            risk_level=risk_level,
            cited_sources_json=cited,
            delivery_status="blocked" if risk_level == "red" else "draft",
        )
        db.add(draft_msg)

    db.commit()
    db.refresh(conv)
    db.refresh(hr_msg)

    auto_allowed = bool(options) and risk_level == "green" and pref.automation_level == "L3"
    delay_sec = random.randint(25, 65) if auto_allowed else 0

    return IncomingHrMessageResponse(
        conversation=HrConversationRead.model_validate(conv),
        hr_message=HrMessageRead.model_validate(hr_msg),
        persona=persona,  # type: ignore[arg-type]
        intent=intent,
        risk_level=risk_level,  # type: ignore[arg-type]
        risk_reason=risk_reason,
        auto_send_allowed=auto_allowed,
        recommended_delay_sec=delay_sec,
        recommended_attachment_label=recommended_attachment if intent == "resume_request" else "",
        bubbles=primary_bubbles,
        reply_options=options,
        cited_sources=cited,
        ungrounded_terms=ungrounded,
        extracted_interview=extracted_interview,
        generation_mode=generation_mode,  # type: ignore[arg-type]
        ai_error=ai_error,
    )


def record_sent_reply(
    db: Session,
    conv: HrConversation,
    content: str,
    *,
    delivery_status: str = "manual_sent",
    resume_id_sent: str | None = None,
) -> HrMessage:
    clean = strip_markdown_for_boss(content)
    msg = HrMessage(
        id=f"msg_{uuid.uuid4().hex[:10]}",
        conversation_id=conv.id,
        sender="me",
        content=clean,
        intent="reply",
        risk_level="green",
        cited_sources_json=[],
        delivery_status=delivery_status,
    )
    db.add(msg)
    conv.paused_for_human = False
    conv.unread_count = 0
    conv.last_message_at = _utcnow()
    if resume_id_sent:
        conv.resume_id_sent = resume_id_sent
    if delivery_status == "auto_sent":
        db.add(
            OutreachLog(
                id=f"out_{uuid.uuid4().hex[:10]}",
                platform=conv.platform,
                source_channel=conv.source_channel,
                discovered_job_id=conv.discovered_job_id,
                action_type="auto_reply_sent",
                resume_id=resume_id_sent or conv.resume_id_sent,
                message_preview=clean[:240],
            )
        )
    db.commit()
    db.refresh(msg)
    return msg
