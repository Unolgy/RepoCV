"""RepoCV 三层分离核心数据表 ORM 模型（9 张表）。"""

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
