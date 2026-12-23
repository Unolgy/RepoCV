"""求职投递追踪看板 API 路由。"""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.models import JobApplication, ResumeVersion
from app.db.session import get_db
from app.schemas.career import (
    ApplicationListResponse,
    ApplicationStats,
    JobApplicationCreate,
    JobApplicationRead,
    JobApplicationUpdate,
)
from app.services.ats_scorer import score_jd_match

router = APIRouter(prefix="/api/v1/applications", tags=["applications"])

ALL_STATUSES = ("wishlist", "applied", "oa", "interview_1", "interview_2", "hr", "offer", "rejected")
INTERVIEW_OR_LATER = {"interview_1", "interview_2", "hr", "offer"}
APPLIED_OR_LATER = {"applied", "oa", "interview_1", "interview_2", "hr", "offer", "rejected"}


def _compute_stats(rows: list[JobApplication]) -> ApplicationStats:
    counts = {s: 0 for s in ALL_STATUSES}
    scores: list[int] = []
    applied_cnt = 0
    interview_cnt = 0
    for r in rows:
        counts[r.status] = counts.get(r.status, 0) + 1
        if r.status in APPLIED_OR_LATER:
            applied_cnt += 1
        if r.status in INTERVIEW_OR_LATER:
            interview_cnt += 1
        if r.match_score is not None:
            scores.append(int(r.match_score))
    interview_rate = round((interview_cnt / applied_cnt) * 100, 1) if applied_cnt > 0 else 0.0
    avg_score = round(sum(scores) / len(scores), 1) if scores else None
    return ApplicationStats(
        total=len(rows),
        by_status=counts,
        interview_rate=interview_rate,
        offer_count=counts.get("offer", 0),
        avg_match_score=avg_score,
    )


def _auto_score(
    db: Session,
    resume_id: str | None,
    jd_text: str,
    role: str,
) -> tuple[str, int | None]:
    """根据关联简历与岗位 JD 自动计算 ATS 匹配分并记录简历名称快照。"""
    if not resume_id:
        return "", None
    resume_row = db.get(ResumeVersion, resume_id)
    if not resume_row:
        return "", None
    score: int | None = None
    if len((jd_text or "").strip()) >= 10:
        try:
            report = score_jd_match(db, resume_row, jd_text.strip(), role, persist=False)
            score = int(report.overall_score)
        except Exception:
            score = None
    return resume_row.title, score


@router.get("", response_model=ApplicationListResponse)
def list_applications(
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> ApplicationListResponse:
    """获取投递列表及全局漏斗统计（统计不受筛选项影响）。"""
    all_rows = db.query(JobApplication).order_by(JobApplication.updated_at.desc()).all()
    stats = _compute_stats(all_rows)

    filtered = all_rows
    if status and status != "all":
        if status == "interviewing":
            filtered = [r for r in filtered if r.status in {"interview_1", "interview_2", "hr"}]
        else:
            filtered = [r for r in filtered if r.status == status]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = [
            r
            for r in filtered
            if needle in (r.company or "").lower()
            or needle in (r.role or "").lower()
            or needle in (r.city or "").lower()
            or needle in (r.notes or "").lower()
        ]

    return ApplicationListResponse(
        items=[JobApplicationRead.model_validate(r) for r in filtered],
        stats=stats,
    )


@router.post("", response_model=JobApplicationRead, status_code=201)
def create_application(
    payload: JobApplicationCreate,
    db: Session = Depends(get_db),
) -> JobApplicationRead:
    """新增一条求职投递记录；若同时提供了简历与 JD，将自动计算匹配分。"""
    resume_title, auto_score = _auto_score(db, payload.resume_id, payload.jd_text, payload.role)
    valid_resume_id = payload.resume_id if resume_title else None

    row = JobApplication(
        id=f"app_{uuid4().hex[:10]}",
        company=payload.company.strip(),
        role=payload.role.strip(),
        city=payload.city.strip(),
        salary_range=payload.salary_range.strip(),
        job_url=payload.job_url.strip(),
        jd_text=payload.jd_text.strip(),
        resume_id=valid_resume_id,
        resume_title_snapshot=resume_title,
        match_score=auto_score,
        status=payload.status,
        next_interview_at=payload.next_interview_at.strip(),
        notes=payload.notes.strip(),
        applied_at=datetime.now(timezone.utc),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return JobApplicationRead.model_validate(row)


@router.patch("/{app_id}", response_model=JobApplicationRead)
def update_application(
    app_id: str,
    payload: JobApplicationUpdate,
    db: Session = Depends(get_db),
) -> JobApplicationRead:
    """更新投递状态、备注、面试时间或关联简历；JD/简历变动时自动重算匹配分。"""
    row = db.get(JobApplication, app_id)
    if not row:
        raise HTTPException(status_code=404, detail="投递记录不存在")

    data = payload.model_dump(exclude_unset=True)
    recalc_needed = False

    if "company" in data and data["company"] is not None:
        row.company = data["company"].strip()
    if "role" in data and data["role"] is not None:
        row.role = data["role"].strip()
    if "city" in data and data["city"] is not None:
        row.city = data["city"].strip()
    if "salary_range" in data and data["salary_range"] is not None:
        row.salary_range = data["salary_range"].strip()
    if "job_url" in data and data["job_url"] is not None:
        row.job_url = data["job_url"].strip()
    if "jd_text" in data and data["jd_text"] is not None:
        row.jd_text = data["jd_text"].strip()
        recalc_needed = True
    if "resume_id" in data:
        if data["resume_id"]:
            res_row = db.get(ResumeVersion, data["resume_id"])
            if res_row:
                row.resume_id = res_row.id
                row.resume_title_snapshot = res_row.title
                recalc_needed = True
        else:
            row.resume_id = None
            row.resume_title_snapshot = ""
            recalc_needed = True
    if "status" in data and data["status"] is not None:
        row.status = data["status"]
    if "next_interview_at" in data and data["next_interview_at"] is not None:
        row.next_interview_at = data["next_interview_at"].strip()
    if "notes" in data and data["notes"] is not None:
        row.notes = data["notes"].strip()

    if "match_score" in data:
        row.match_score = data["match_score"]
    elif recalc_needed:
        _, new_score = _auto_score(db, row.resume_id, row.jd_text, row.role)
        row.match_score = new_score

    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    return JobApplicationRead.model_validate(row)


@router.delete("/{app_id}")
def delete_application(
    app_id: str,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """删除投递记录。"""
    row = db.get(JobApplication, app_id)
    if not row:
        raise HTTPException(status_code=404, detail="投递记录不存在")
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": app_id}
