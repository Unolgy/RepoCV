"""Boss 直聘自动求职助手、项目讲解话术与 HR 对话状态机 Pydantic 契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

AutomationLevel = Literal["L1", "L2", "L3"]
JobTier = Literal["S", "A", "B", "skip"]
FilterStatus = Literal["passed", "filtered_out"]
JobPoolStatus = Literal["new", "queued", "greeted", "ignored"]
SourceChannel = Literal["web", "android", "manual"]
HrPersona = Literal["hr", "tech_lead", "headhunter"]
RiskLevel = Literal["green", "yellow", "red"]
ConversationState = Literal[
    "greeted",
    "icebreak",
    "resume_requested",
    "tech_check",
    "logistics_check",
    "interview_invited",
    "closed",
]
DeliveryStatus = Literal["received", "draft", "auto_sent", "manual_sent", "blocked"]


class JobPreferenceRead(BaseModel):
    """求职偏好、筛选规则与限频配置。"""

    model_config = ConfigDict(from_attributes=True)

    id: str = "default"
    automation_level: AutomationLevel = "L2"
    auto_greet_min_score: int = 75
    yellow_auto_send_sec: int = 0
    target_roles_json: list[str] = Field(default_factory=list)
    target_cities_json: list[str] = Field(default_factory=list)
    salary_min_k: int = 0
    exclude_keywords_json: list[str] = Field(default_factory=list)
    exclude_companies_json: list[str] = Field(default_factory=list)
    min_hr_active_days: int = 14
    availability_text: str = ""
    salary_expectation_text: str = ""
    daily_greet_limit: int = 35
    hourly_greet_limit: int = 10
    active_hours_start: int = 9
    active_hours_end: int = 21
    default_resume_id: str | None = None
    boss_attachment_map_json: dict[str, str] = Field(default_factory=dict)
    updated_at: datetime | None = None


class JobPreferenceUpdate(BaseModel):
    """局部或全量更新求职策略配置。"""

    automation_level: AutomationLevel | None = None
    auto_greet_min_score: int | None = Field(default=None, ge=40, le=98)
    yellow_auto_send_sec: int | None = Field(default=None, ge=0, le=600)
    target_roles_json: list[str] | None = None
    target_cities_json: list[str] | None = None
    salary_min_k: int | None = Field(default=None, ge=0, le=200)
    exclude_keywords_json: list[str] | None = None
    exclude_companies_json: list[str] | None = None
    min_hr_active_days: int | None = Field(default=None, ge=1, le=365)
    availability_text: str | None = None
    salary_expectation_text: str | None = None
    daily_greet_limit: int | None = Field(default=None, ge=1, le=80)
    hourly_greet_limit: int | None = Field(default=None, ge=1, le=30)
    active_hours_start: int | None = Field(default=None, ge=0, le=23)
    active_hours_end: int | None = Field(default=None, ge=1, le=24)
    default_resume_id: str | None = None
    boss_attachment_map_json: dict[str, str] | None = None


class PilotQuotaStatus(BaseModel):
    """当前平台频控配额状态。"""

    today_greeted: int = 0
    daily_limit: int = 35
    hour_greeted: int = 0
    hourly_limit: int = 10
    within_active_hours: bool = True
    can_auto_greet: bool = True
    block_reason: str = ""


class PilotStatusResponse(BaseModel):
    """扩展/控制台心跳与概览状态。"""

    connected: bool = True
    platform: str = "boss"
    automation_level: AutomationLevel = "L2"
    quota: PilotQuotaStatus
    resume_count: int = 0
    pitch_count: int = 0
    discovered_job_count: int = 0
    paused_conversation_count: int = 0
    llm_configured: bool = False
    llm_model: str = ""


class PilotTokenResponse(BaseModel):
    """本地配对 Token 响应。"""

    token: str


class ProjectPitchCardRead(BaseModel):
    """项目讲解话术卡。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    project_name: str
    repo_full_name: str = ""
    role: str = ""
    tech_keywords_json: list[str] = Field(default_factory=list)
    metrics_json: list[str] = Field(default_factory=list)
    pitch_15s: str = ""
    pitch_60s: str = ""
    deep_dive: str = ""
    honest_boundary: str = ""
    source_fact_ids_json: list[str] = Field(default_factory=list)
    verified_by_user: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ProjectPitchCardUpdate(BaseModel):
    """编辑项目讲解卡任意字段。"""

    project_name: str | None = None
    role: str | None = None
    tech_keywords_json: list[str] | None = None
    metrics_json: list[str] | None = None
    pitch_15s: str | None = None
    pitch_60s: str | None = None
    deep_dive: str | None = None
    honest_boundary: str | None = None
    verified_by_user: bool | None = None


class ProjectPitchGenerateRequest(BaseModel):
    """一键从简历与 Git 仓库证据生成 4 层项目讲解卡。"""

    resume_id: str | None = None
    use_llm: bool = True
    force_refresh: bool = False


class RawBossJobCard(BaseModel):
    """列表页被动读取到的单张 Boss 岗位卡片。"""

    external_job_id: str = ""
    company: str = ""
    company_intro: str = ""
    title: str = ""
    city: str = ""
    salary_raw: str = ""
    hr_name: str = ""
    hr_title: str = ""
    hr_active_text: str = ""
    tags: list[str] = Field(default_factory=list)
    job_url: str = ""
    jd_text: str = ""


class EvaluateBatchRequest(BaseModel):
    """列表页批量 L1 筛选请求（0 Token）。"""

    platform: str = "boss"
    source_channel: SourceChannel = "web"
    items: list[RawBossJobCard] = Field(default_factory=list, max_length=40)


class EvaluateBatchItem(BaseModel):
    """批量筛选单条结果。"""

    job_id: str
    dedup_key: str
    company: str
    company_intro: str = ""
    title: str
    filter_status: FilterStatus
    filter_reason: str = ""
    tier: JobTier
    match_score: int
    recommended_resume_id: str | None = None
    recommended_resume_title: str = ""
    already_applied: bool = False
    should_inspect_detail: bool = False


class EvaluateBatchResponse(BaseModel):
    """批量筛选汇总响应。"""

    total: int
    passed_count: int
    filtered_count: int
    items: list[EvaluateBatchItem]


class AnalyzeJobRequest(BaseModel):
    """详情页 L2 深度语义匹配请求。"""

    platform: str = "boss"
    source_channel: SourceChannel = "web"
    external_job_id: str = ""
    company: str = ""
    company_intro: str = ""
    title: str = ""
    city: str = ""
    salary_raw: str = ""
    hr_name: str = ""
    hr_title: str = ""
    hr_active_text: str = ""
    job_url: str = ""
    jd_text: str = ""


class DiscoveredJobRead(BaseModel):
    """已发现岗位池详情。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    platform: str
    source_channel: str
    external_job_id: str
    dedup_key: str
    company: str
    company_intro: str = ""
    title: str
    city: str
    salary_raw: str
    salary_min_k: int | None = None
    salary_max_k: int | None = None
    hr_name: str
    hr_title: str
    hr_active_text: str
    job_url: str
    jd_text: str
    filter_status: FilterStatus
    filter_reason: str = ""
    tier: JobTier
    match_score: int
    recommended_resume_id: str | None = None
    recommended_resume_title: str = ""
    match_summary_json: dict[str, Any] = Field(default_factory=dict)
    opener_draft: str = ""
    application_id: str | None = None
    status: JobPoolStatus
    created_at: datetime | None = None
    updated_at: datetime | None = None


class DiscoveredJobUpdate(BaseModel):
    """更新岗位状态或开场白草稿。"""

    status: JobPoolStatus | None = None
    opener_draft: str | None = None
    recommended_resume_id: str | None = None


class DiscoveredJobListResponse(BaseModel):
    """岗位池列表与分档统计。"""

    total: int
    counts_by_tier: dict[str, int]
    items: list[DiscoveredJobRead]


class GenerateOpenerRequest(BaseModel):
    """生成千岗千面真人开场白请求。"""

    resume_id: str | None = None
    tone: Literal["pragmatic", "bigtech"] = "pragmatic"
    max_chars: int = Field(default=130, ge=60, le=220)
    ask_company_question: bool = True
    use_llm: bool = True
    force_refresh: bool = False


class GenerateOpenerResponse(BaseModel):
    """开场白生成结果（含无 Markdown 短句拆分与自动投递判定）。"""

    opener_text: str
    bubbles: list[str]
    used_resume_id: str | None = None
    used_resume_title: str = ""
    cited_sources: list[str] = Field(default_factory=list)
    slop_warnings: list[str] = Field(default_factory=list)
    should_auto_greet: bool = False
    auto_greet_block_reason: str = ""
    generation_mode: Literal["llm"] = "llm"
    cached: bool = False


class SyncApplicationRequest(BaseModel):
    """将岗位一键同步到投递追踪看板并记录频控日志。"""

    status: str = "applied"
    resume_id: str | None = None
    action_type: Literal["greet_copied", "greet_filled", "greet_sent"] = "greet_sent"
    opener_text: str | None = None
    notes: str = ""


class SyncApplicationResponse(BaseModel):
    """同步看板与最新配额状态。"""

    application_id: str
    job: DiscoveredJobRead
    quota: PilotQuotaStatus


class ReplyOption(BaseModel):
    """候选回复方案。"""

    label: str
    content: str
    bubbles: list[str]
    style: Literal["concise", "project", "polite", "boundary"] = "concise"


class HrMessageRead(BaseModel):
    """单条聊天消息。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str
    sender: Literal["hr", "me", "ai_draft"]
    content: str
    intent: str = ""
    risk_level: RiskLevel = "green"
    cited_sources_json: list[str] = Field(default_factory=list)
    delivery_status: DeliveryStatus = "received"
    created_at: datetime | None = None


class HrConversationRead(BaseModel):
    """HR 会话摘要。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    platform: str
    source_channel: str
    external_chat_id: str
    discovered_job_id: str | None = None
    company: str
    company_intro: str = ""
    job_title: str
    jd_text: str = ""
    hr_name: str
    hr_title: str
    hr_persona: HrPersona
    state: ConversationState
    risk_level: RiskLevel
    risk_reason: str = ""
    paused_for_human: bool = False
    resume_id_sent: str | None = None
    extracted_interview_json: dict[str, Any] = Field(default_factory=dict)
    unread_count: int = 0
    last_message_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class HrConversationDetail(BaseModel):
    """会话详情与消息列表。"""

    conversation: HrConversationRead
    messages: list[HrMessageRead]


class IncomingHrMessageRequest(BaseModel):
    """接收 HR 新消息（支持真实执行器上报与控制台内置模拟器）。"""

    conversation_id: str | None = None
    external_chat_id: str = ""
    platform: str = "boss"
    source_channel: SourceChannel = "web"
    discovered_job_id: str | None = None
    company: str = ""
    company_intro: str = ""
    job_title: str = ""
    hr_name: str = ""
    hr_title: str = ""
    jd_text: str = ""
    resume_id: str | None = None
    message_text: str = Field(min_length=1, max_length=2000)
    use_llm: bool = True


class IncomingHrMessageResponse(BaseModel):
    """HR 消息 FSM 决策与多风格草稿结果。"""

    conversation: HrConversationRead
    hr_message: HrMessageRead
    persona: HrPersona
    intent: str
    risk_level: RiskLevel
    risk_reason: str
    auto_send_allowed: bool
    recommended_delay_sec: int = 0
    recommended_attachment_label: str = ""
    bubbles: list[str]
    reply_options: list[ReplyOption]
    cited_sources: list[str] = Field(default_factory=list)
    ungrounded_terms: list[str] = Field(default_factory=list)
    extracted_interview: dict[str, Any] = Field(default_factory=dict)
    generation_mode: Literal["llm", "unconfigured", "failed"] = "llm"
    ai_error: str = ""


class SendReplyRequest(BaseModel):
    """记录已发送回复（自动或人工确认）。"""

    content: str = Field(min_length=1, max_length=2000)
    delivery_status: Literal["auto_sent", "manual_sent"] = "manual_sent"
    resume_id_sent: str | None = None


class CaptchaEventRequest(BaseModel):
    """上报安全验证暂停事件。"""

    platform: str = "boss"
    source_channel: SourceChannel = "web"
    page_url: str = ""
    note: str = ""
