"""Boss 直聘岗位初筛、多版本匹配打分、L1 过滤与 L2 深度评估模块。"""

from __future__ import annotations

import hashlib
import re
import uuid
from typing import Callable

from sqlalchemy.orm import Session

from app.db.models import DiscoveredJob, JobApplication, JobPreference, ResumeVersion
from app.schemas.pilot import (
    AnalyzeJobRequest,
    EvaluateBatchItem,
    EvaluateBatchRequest,
    EvaluateBatchResponse,
)
from app.schemas.resume import ResumeDocument
from app.services.ats_scorer import extract_jd_keywords, score_jd_match
from app.services.pilot_text import parse_hr_active_days, parse_salary_k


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

    _sal_min, sal_max = parse_salary_k(salary_raw)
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


def evaluate_job_cards_batch(
    db: Session,
    payload: EvaluateBatchRequest,
    *,
    get_prefs: Callable[[Session], JobPreference],
) -> EvaluateBatchResponse:
    pref = get_prefs(db)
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


def analyze_job_deep(
    db: Session,
    payload: AnalyzeJobRequest,
    *,
    get_prefs: Callable[[Session], JobPreference],
) -> DiscoveredJob:
    pref = get_prefs(db)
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
