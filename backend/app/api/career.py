"""求职闭环 API 路由：JD 匹配/ATS 评分、定向 1/2 页派生、HR 开场白、面试防坑题库。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.models import CareerArtifact, MockInterviewSession, ResumeVersion
from app.db.session import get_db
from app.schemas.career import (
    CareerArtifactRead,
    HrOpenerRequest,
    HrOpenerResponse,
    InterviewPrepRequest,
    InterviewPrepResponse,
    JdMatchReport,
    JdMatchRequest,
    MockInterviewAnswerRequest,
    MockInterviewSessionRead,
    MockInterviewStartRequest,
    TailorResumeRequest,
    TailorResumeResponse,
)
from app.services.ats_scorer import score_jd_match
from app.services.career_service import (
    generate_hr_opener,
    generate_interview_prep,
    tailor_resume_for_jd,
)
from app.services.mock_interview_service import (
    finish_mock_interview,
    get_mock_interview,
    list_mock_interviews,
    start_mock_interview,
    submit_mock_answer,
)

router = APIRouter(prefix="/api/v1/career", tags=["career"])


@router.post("/resumes/{resume_id}/jd-match", response_model=JdMatchReport)
def jd_match_endpoint(
    resume_id: str,
    payload: JdMatchRequest,
    db: Session = Depends(get_db),
) -> JdMatchReport:
    """计算目标岗位 JD 与当前简历的四维 ATS 匹配评分及 Top-3 项目推荐。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return score_jd_match(db, row, payload.jd_text, payload.target_role, persist=True)


@router.post("/resumes/{resume_id}/tailor", response_model=TailorResumeResponse)
def tailor_resume_endpoint(
    resume_id: str,
    payload: TailorResumeRequest,
    db: Session = Depends(get_db),
) -> TailorResumeResponse:
    """按 JD 重排核心项目并派生或更新 1/2 页定制版本。"""
    try:
        return tailor_resume_for_jd(db, resume_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/resumes/{resume_id}/hr-opener", response_model=HrOpenerResponse)
def hr_opener_endpoint(
    resume_id: str,
    payload: HrOpenerRequest,
    db: Session = Depends(get_db),
) -> HrOpenerResponse:
    """生成 80–160 字接地气 Boss 直聘 / 微信 HR 破冰开场白。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return generate_hr_opener(db, row, payload)


@router.post("/resumes/{resume_id}/interview-prep", response_model=InterviewPrepResponse)
def interview_prep_endpoint(
    resume_id: str,
    payload: InterviewPrepRequest,
    db: Session = Depends(get_db),
) -> InterviewPrepResponse:
    """结合简历核心项目与仓库真实证据生成每项目 3 道防坑深挖题。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return generate_interview_prep(db, row, payload)


@router.get("/resumes/{resume_id}/artifacts", response_model=list[CareerArtifactRead])
def list_career_artifacts(
    resume_id: str,
    db: Session = Depends(get_db),
) -> list[CareerArtifactRead]:
    """查询指定简历版本历史生成的 JD 评分、开场白与面试题库记录。"""
    if not db.get(ResumeVersion, resume_id):
        raise HTTPException(status_code=404, detail="简历版本不存在")
    rows = (
        db.query(CareerArtifact)
        .filter(CareerArtifact.resume_id == resume_id)
        .order_by(CareerArtifact.created_at.desc())
        .limit(30)
        .all()
    )
    return [CareerArtifactRead.model_validate(r) for r in rows]


@router.post(
    "/resumes/{resume_id}/mock-interview/start",
    response_model=MockInterviewSessionRead,
    status_code=201,
)
def start_mock_interview_endpoint(
    resume_id: str,
    payload: MockInterviewStartRequest,
    db: Session = Depends(get_db),
) -> MockInterviewSessionRead:
    """发起多轮 AI 互动模拟面试（基于简历内容、仓库证据与可选 JD）。"""
    row = db.get(ResumeVersion, resume_id)
    if not row:
        raise HTTPException(status_code=404, detail="简历版本不存在")
    return start_mock_interview(db, row, payload)


@router.get("/mock-interview", response_model=list[MockInterviewSessionRead])
def list_mock_interviews_endpoint(
    resume_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[MockInterviewSessionRead]:
    """查询历史模拟面试会话列表。"""
    return list_mock_interviews(db, resume_id=resume_id)


@router.get("/mock-interview/{session_id}", response_model=MockInterviewSessionRead)
def get_mock_interview_endpoint(
    session_id: str,
    db: Session = Depends(get_db),
) -> MockInterviewSessionRead:
    """获取单场模拟面试详情。"""
    res = get_mock_interview(db, session_id)
    if not res:
        raise HTTPException(status_code=404, detail="模拟面试会话不存在")
    return res


@router.post("/mock-interview/{session_id}/answer", response_model=MockInterviewSessionRead)
def answer_mock_interview_endpoint(
    session_id: str,
    payload: MockInterviewAnswerRequest,
    db: Session = Depends(get_db),
) -> MockInterviewSessionRead:
    """提交当前轮回答并返回三维度评分与下一轮追问/终局报告。"""
    row = db.get(MockInterviewSession, session_id)
    if not row:
        raise HTTPException(status_code=404, detail="模拟面试会话不存在")
    try:
        return submit_mock_answer(db, row, payload.answer)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/mock-interview/{session_id}/finish", response_model=MockInterviewSessionRead)
def finish_mock_interview_endpoint(
    session_id: str,
    db: Session = Depends(get_db),
) -> MockInterviewSessionRead:
    """提前结束模拟面试并生成综合复盘报告。"""
    row = db.get(MockInterviewSession, session_id)
    if not row:
        raise HTTPException(status_code=404, detail="模拟面试会话不存在")
    return finish_mock_interview(db, row)


@router.delete("/mock-interview/{session_id}")
def delete_mock_interview_endpoint(
    session_id: str,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """删除模拟面试会话记录。"""
    row = db.get(MockInterviewSession, session_id)
    if not row:
        raise HTTPException(status_code=404, detail="模拟面试会话不存在")
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": session_id}
