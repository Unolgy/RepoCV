"""RepoCV 三层分离核心数据表 ORM 模型。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base


def _utcnow() -> datetime:
    """返回 UTC 当前时间戳。"""
    return datetime.now(timezone.utc)


class IngestedAsset(Base):
    """Layer 1：本地多模态导入资产（PDF/DOCX/证书/成绩单/证件照）。"""

    __tablename__ = "ingested_assets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    file_path: Mapped[str] = mapped_column(Text, default="")
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    mime_type: Mapped[str] = mapped_column(String(128), default="application/octet-stream")
    file_size: Mapped[int] = mapped_column(Integer, default=0)
    asset_category: Mapped[str] = mapped_column(String(64), default="other", index=True)
    stored_path: Mapped[str] = mapped_column(Text, default="")
    cropped_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    extracted_text: Mapped[str] = mapped_column(Text, default="")
    vlm_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    parse_status: Mapped[str] = mapped_column(String(32), default="done")
    linked_project_fact_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    scanned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class FactItem(Base):
    """Layer 1：带溯源与核验状态的原子事实卡片。"""

    __tablename__ = "fact_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    fact_type: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    canonical_key: Mapped[str] = mapped_column(String(128), index=True, default="")
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    source_type: Mapped[str] = mapped_column(String(32), default="manual", index=True)
    source_ref: Mapped[str] = mapped_column(Text, default="")
    source_excerpt: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[float] = mapped_column(Float, default=1.0)
    verification_status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    has_unconfirmed_metrics: Mapped[bool] = mapped_column(Boolean, default=False)
    conflict_group_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    asset_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("ingested_assets.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )



class FactConflict(Base):
    """Layer 1：跨源信息冲突记录与 Diff 合并队列。"""

    __tablename__ = "fact_conflicts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    canonical_key: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    field_name: Mapped[str] = mapped_column(String(64), nullable=False)
    candidate_fact_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    diff_summary_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    resolved_fact_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GitRepository(Base):
    """Layer 1：已绑定的 Git 仓库盘点分档与深读取证台账。"""

    __tablename__ = "git_repositories"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    provider: Mapped[str] = mapped_column(String(16), default="github", index=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    local_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    remote_url: Mapped[str] = mapped_column(Text, default="")
    is_private: Mapped[bool] = mapped_column(Boolean, default=False)
    is_fork: Mapped[bool] = mapped_column(Boolean, default=False)
    is_empty: Mapped[bool] = mapped_column(Boolean, default=False)
    default_branch: Mapped[str] = mapped_column(String(64), default="main")
    last_commit_sha: Mapped[str] = mapped_column(String(64), default="")
    languages_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    loc_estimate: Mapped[int] = mapped_column(Integer, default=0)
    readme_excerpt: Mapped[str] = mapped_column(Text, default="")
    tier: Mapped[str] = mapped_column(String(8), default="A")
    tier_reason: Mapped[str] = mapped_column(Text, default="")
    selected_for_deep_read: Mapped[bool] = mapped_column(Boolean, default=False)
    deep_read_status: Mapped[str] = mapped_column(String(24), default="idle")
    evidence_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    token_budget_used: Mapped[int] = mapped_column(Integer, default=0)
    last_scanned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ResumeVersion(Base):
    """Layer 2：一库多版岗位定制简历文档。"""

    __tablename__ = "resume_versions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(160), unique=True, index=True, nullable=False)
    parent_version_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    target_role: Mapped[str] = mapped_column(String(160), default="")
    target_pages: Mapped[int] = mapped_column(Integer, default=1)
    is_master: Mapped[bool] = mapped_column(Boolean, default=False)
    template_id: Mapped[str] = mapped_column(String(64), default="classic-blue")
    style_config_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    document_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    unconfirmed_count: Mapped[int] = mapped_column(Integer, default=0)
    anti_slop_score: Mapped[int] = mapped_column(Integer, default=100)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


    snapshots: Mapped[list[ResumeSnapshot]] = relationship(
        back_populates="resume", cascade="all, delete-orphan"
    )
    career_artifacts: Mapped[list[CareerArtifact]] = relationship(
        back_populates="resume", cascade="all, delete-orphan"
    )


class ResumeSnapshot(Base):
    """Layer 2：持久化简历历史快照（配合前端 Undo/Redo 构成双层历史）。"""

    __tablename__ = "resume_snapshots"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    resume_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("resume_versions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    label: Mapped[str] = mapped_column(String(120), default="手动快照")
    template_id: Mapped[str] = mapped_column(String(64), default="classic-blue")
    style_config_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    document_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    resume: Mapped[ResumeVersion] = relationship(back_populates="snapshots")


class CareerArtifact(Base):
    """求职衍生结果：JD 匹配报告、HR 开场白与面试深挖题库。"""

    __tablename__ = "career_artifacts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    resume_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("resume_versions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    artifact_type: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    jd_text: Mapped[str] = mapped_column(Text, default="")
    payload_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    resume: Mapped[ResumeVersion] = relationship(back_populates="career_artifacts")


class ScanJob(Base):
    """异步 SSE 扫描与解析任务记录。"""

    __tablename__ = "scan_jobs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    job_type: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending", index=True)
    progress_current: Mapped[int] = mapped_column(Integer, default=0)
    progress_total: Mapped[int] = mapped_column(Integer, default=0)
    events_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AppSetting(Base):
    """服务端加密存储的模型与 Git 凭据配置。"""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value_encrypted: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class JobApplication(Base):
    """求职投递追踪看板记录（关联简历版本、JD 匹配分与面试阶段）。"""

    __tablename__ = "job_applications"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    company: Mapped[str] = mapped_column(String(160), nullable=False)
    role: Mapped[str] = mapped_column(String(160), nullable=False)
    city: Mapped[str] = mapped_column(String(80), default="")
    salary_range: Mapped[str] = mapped_column(String(80), default="")
    job_url: Mapped[str] = mapped_column(String(500), default="")
    jd_text: Mapped[str] = mapped_column(Text, default="")
    resume_id: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("resume_versions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    resume_title_snapshot: Mapped[str] = mapped_column(String(160), default="")
    match_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="applied", index=True)
    next_interview_at: Mapped[str] = mapped_column(String(64), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    applied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )



class MockInterviewSession(Base):
    """AI 互动模拟面试会话记录（多轮追问、三维度评分与综合报告）。"""

    __tablename__ = "mock_interview_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    resume_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("resume_versions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    company: Mapped[str] = mapped_column(String(160), default="")
    target_role: Mapped[str] = mapped_column(String(160), default="")
    jd_text: Mapped[str] = mapped_column(Text, default="")
    difficulty: Mapped[str] = mapped_column(String(24), default="normal")
    status: Mapped[str] = mapped_column(String(24), default="in_progress", index=True)
    current_round: Mapped[int] = mapped_column(Integer, default=1)
    max_rounds: Mapped[int] = mapped_column(Integer, default=4)
    messages_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    report_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class AiResultCache(Base):
    """SQLite 持久化 AI 识别与翻译结果缓存（按任务+内容哈希+模型签名命中）。"""

    __tablename__ = "ai_result_cache"

    cache_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    task_type: Mapped[str] = mapped_column(String(48), index=True, nullable=False)
    model_signature: Mapped[str] = mapped_column(String(160), default="")
    payload_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    hit_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class JobPreference(Base):
    """Boss 求职自动化策略、硬约束与限频配置（单用户单例 id='default'）。"""

    __tablename__ = "job_preferences"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    automation_level: Mapped[str] = mapped_column(String(16), default="L2")
    auto_greet_min_score: Mapped[int] = mapped_column(Integer, default=75)
    yellow_auto_send_sec: Mapped[int] = mapped_column(Integer, default=0)
    target_roles_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    target_cities_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    salary_min_k: Mapped[int] = mapped_column(Integer, default=0)
    exclude_keywords_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    exclude_companies_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    min_hr_active_days: Mapped[int] = mapped_column(Integer, default=14)
    availability_text: Mapped[str] = mapped_column(String(160), default="")
    salary_expectation_text: Mapped[str] = mapped_column(String(120), default="")
    daily_greet_limit: Mapped[int] = mapped_column(Integer, default=35)
    hourly_greet_limit: Mapped[int] = mapped_column(Integer, default=10)
    active_hours_start: Mapped[int] = mapped_column(Integer, default=9)
    active_hours_end: Mapped[int] = mapped_column(Integer, default=21)
    default_resume_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("resume_versions.id", ondelete="SET NULL"), nullable=True
    )
    boss_attachment_map_json: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class ProjectPitchCard(Base):
    """基于 Git 真源码与已核验事实库预生成的项目讲解话术卡。"""

    __tablename__ = "project_pitch_cards"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    repo_full_name: Mapped[str] = mapped_column(String(200), default="")
    role: Mapped[str] = mapped_column(String(120), default="")
    tech_keywords_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    metrics_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    pitch_15s: Mapped[str] = mapped_column(Text, default="")
    pitch_60s: Mapped[str] = mapped_column(Text, default="")
    deep_dive: Mapped[str] = mapped_column(Text, default="")
    honest_boundary: Mapped[str] = mapped_column(Text, default="")
    source_fact_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    verified_by_user: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class DiscoveredJob(Base):
    """Boss 跨端去重岗位池（PC 网页扩展 / 安卓 App 共享去重与匹配分）。"""

    __tablename__ = "discovered_jobs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    platform: Mapped[str] = mapped_column(String(24), default="boss", index=True)
    source_channel: Mapped[str] = mapped_column(String(24), default="web")
    external_job_id: Mapped[str] = mapped_column(String(128), default="", index=True)
    dedup_key: Mapped[str] = mapped_column(String(160), unique=True, index=True, nullable=False)
    company: Mapped[str] = mapped_column(String(160), default="")
    company_intro: Mapped[str] = mapped_column(Text, default="")
    title: Mapped[str] = mapped_column(String(160), default="")
    city: Mapped[str] = mapped_column(String(80), default="")
    salary_raw: Mapped[str] = mapped_column(String(80), default="")
    salary_min_k: Mapped[int | None] = mapped_column(Integer, nullable=True)
    salary_max_k: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hr_name: Mapped[str] = mapped_column(String(80), default="")
    hr_title: Mapped[str] = mapped_column(String(120), default="")
    hr_active_text: Mapped[str] = mapped_column(String(80), default="")
    job_url: Mapped[str] = mapped_column(String(500), default="")
    jd_text: Mapped[str] = mapped_column(Text, default="")
    filter_status: Mapped[str] = mapped_column(String(24), default="passed", index=True)
    filter_reason: Mapped[str] = mapped_column(String(200), default="")
    tier: Mapped[str] = mapped_column(String(8), default="B", index=True)
    match_score: Mapped[int] = mapped_column(Integer, default=0)
    recommended_resume_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    recommended_resume_title: Mapped[str] = mapped_column(String(160), default="")
    match_summary_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    opener_draft: Mapped[str] = mapped_column(Text, default="")
    application_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("job_applications.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(24), default="new", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class OutreachLog(Base):
    """打招呼、自动回复与风控暂停的频控审计日志。"""

    __tablename__ = "outreach_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    platform: Mapped[str] = mapped_column(String(24), default="boss", index=True)
    source_channel: Mapped[str] = mapped_column(String(24), default="web")
    discovered_job_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("discovered_jobs.id", ondelete="SET NULL"), nullable=True
    )
    action_type: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    resume_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    message_preview: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class HrConversation(Base):
    """Boss HR 对话有限状态机（角色识别、风险路由与约面信息提取）。"""

    __tablename__ = "hr_conversations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    platform: Mapped[str] = mapped_column(String(24), default="boss", index=True)
    source_channel: Mapped[str] = mapped_column(String(24), default="web")
    external_chat_id: Mapped[str] = mapped_column(String(128), default="", index=True)
    discovered_job_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("discovered_jobs.id", ondelete="SET NULL"), nullable=True
    )
    company: Mapped[str] = mapped_column(String(160), default="")
    company_intro: Mapped[str] = mapped_column(Text, default="")
    job_title: Mapped[str] = mapped_column(String(160), default="")
    jd_text: Mapped[str] = mapped_column(Text, default="")
    hr_name: Mapped[str] = mapped_column(String(80), default="")
    hr_title: Mapped[str] = mapped_column(String(120), default="")
    hr_persona: Mapped[str] = mapped_column(String(24), default="hr")
    state: Mapped[str] = mapped_column(String(32), default="greeted", index=True)
    risk_level: Mapped[str] = mapped_column(String(16), default="green", index=True)
    risk_reason: Mapped[str] = mapped_column(String(240), default="")
    paused_for_human: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    resume_id_sent: Mapped[str | None] = mapped_column(String(64), nullable=True)
    extracted_interview_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    unread_count: Mapped[int] = mapped_column(Integer, default=0)
    last_message_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    messages: Mapped[list[HrMessage]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan"
    )


class HrMessage(Base):
    """HR 对话消息流水（含 AI 草稿、来源引用与发送状态）。"""

    __tablename__ = "hr_messages"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    conversation_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("hr_conversations.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sender: Mapped[str] = mapped_column(String(16), default="hr")
    content: Mapped[str] = mapped_column(Text, default="")
    intent: Mapped[str] = mapped_column(String(48), default="")
    risk_level: Mapped[str] = mapped_column(String(16), default="green")
    cited_sources_json: Mapped[list[str]] = mapped_column(JSON, default=list)
    delivery_status: Mapped[str] = mapped_column(String(24), default="received")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    conversation: Mapped[HrConversation] = relationship(back_populates="messages")


class CustomTemplate(Base):
    """用户保存的自定义模板风格（如通过 PDF/图片识别后保存，随 SQLite 备份与迁移）。"""

    __tablename__ = "custom_templates"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    style_config_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
