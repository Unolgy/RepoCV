"""Phase 3 求职衍生工具箱（JD 匹配/ATS、定向派生、HR 开场白、面试题库）与副驾驶契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class JdMatchRequest(BaseModel):
    """JD 匹配与 ATS 评分请求。"""

    jd_text: str = Field(min_length=10, description="目标岗位 JD 原文")
    target_role: str = ""


class AtsDimensionScore(BaseModel):
    """ATS 多维评分明细（0-100）。"""

    keyword_coverage: int = Field(ge=0, le=100)
    quantification_ratio: int = Field(ge=0, le=100)
    layout_norm: int = Field(ge=0, le=100)
    role_relevance: int = Field(ge=0, le=100)
    overall: int = Field(ge=0, le=100)


class RecommendedProjectRank(BaseModel):
    """从事实档案库推荐的 JD 最对口项目。"""

    fact_id: str
    title: str
    relevance_score: int = Field(ge=0, le=100)
    matched_keywords: list[str] = Field(default_factory=list)
    reason: str
    source_ref: str = ""


class JdMatchReport(BaseModel):
    """JD 匹配与 ATS 诊断完整报告。"""

    overall_score: int = Field(ge=0, le=100)
    dimensions: AtsDimensionScore
    matched_keywords: list[str] = Field(default_factory=list)
    missing_keywords: list[str] = Field(default_factory=list)
    top_projects: list[RecommendedProjectRank] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    artifact_id: str = ""


class TailorResumeRequest(BaseModel):
    """按目标岗位 JD 派生或改写 1/2 页简历请求。"""

    jd_text: str = Field(min_length=10)
    target_role: str = ""
    target_pages: int = Field(default=1, ge=1, le=2)
    title: str = ""
    create_new_version: bool = True


class TailorResumeResponse(BaseModel):
    """JD 定向派生改写结果。"""

    resume_id: str
    title: str
    target_pages: int
    jd_match: JdMatchReport
    reordered_projects: list[str] = Field(default_factory=list)
    summary_note: str = ""


class HrOpenerRequest(BaseModel):
    """Boss 直聘 / 微信 HR 开场白生成请求。"""

    jd_text: str = ""
    company_style: Literal["startup", "bigtech"] = "bigtech"
    channel: Literal["boss", "wechat"] = "boss"


class HrOpenerResponse(BaseModel):
    """HR 破冰开场白与备选自我介绍。"""

    opener_text: str
    char_count: int
    company_style: str
    channel: str
    self_intro_backup: str
    artifact_id: str = ""


class InterviewQuestion(BaseModel):
    """单道面试深挖防坑题与应答思路。"""

    question: str
    category: str
    why_asked: str
    answer_framework: str
    repo_evidence_ref: str = ""


class ProjectInterviewGroup(BaseModel):
    """单个核心项目的 3 道深挖防坑题分组。"""

    project_title: str
    repo_source_ref: str = ""
    questions: list[InterviewQuestion] = Field(default_factory=list)


class InterviewPrepRequest(BaseModel):
    """面试深挖防坑题库生成请求。"""

    project_titles: list[str] | None = None


class InterviewPrepResponse(BaseModel):
    """面试深挖防坑题库响应。"""

    groups: list[ProjectInterviewGroup] = Field(default_factory=list)
    artifact_id: str = ""


BulletRewriteMode = Literal["polish", "compress", "stronger_verb", "star"]


class BulletRewriteRequest(BaseModel):
    """行内单条要点改写请求。"""

    text: str = Field(min_length=2)
    mode: BulletRewriteMode = "polish"
    context_title: str = ""
    jd_hint: str = ""


class BulletRewriteResponse(BaseModel):
    """行内单条要点改写响应（必过反 AI 味门禁）。"""

    original_text: str
    rewritten_text: str
    mode: BulletRewriteMode
    slop_fixed_count: int = 0
    slop_notes: list[str] = Field(default_factory=list)
    has_unconfirmed: bool = False


class L2TrimDiffItem(BaseModel):
    """L2 智能压行单个 Diff 精简建议。"""

    module_id: str
    entry_id: str
    bullet_id: str
    original_text: str
    suggested_text: str
    chars_saved: int
    reason: str


class L2TrimDiffResponse(BaseModel):
    """L2 智能压行 Diff 建议列表。"""

    diffs: list[L2TrimDiffItem] = Field(default_factory=list)


class CopilotMessage(BaseModel):
    """副驾驶对话历史消息。"""

    role: Literal["user", "assistant"]
    content: str


class CopilotChatRequest(BaseModel):
    """右栏副驾驶流式对话请求。"""

    resume_id: str
    message: str = Field(min_length=1)
    history: list[CopilotMessage] = Field(default_factory=list)


class CareerArtifactRead(BaseModel):
    """已持久化的求职衍生结果视图。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    resume_id: str
    artifact_type: str
    jd_text: str
    payload_json: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
