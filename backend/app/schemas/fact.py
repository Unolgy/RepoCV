"""Layer 1 个人事实档案库与冲突合并 Pydantic 契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

FactType = Literal[
    "profile",
    "education",
    "experience",
    "project",
    "skill",
    "award",
    "certification",
    "metric",
    "id_photo",
]

SourceType = Literal[
    "git_repo",
    "pdf_resume",
    "docx_resume",
    "cert_image",
    "transcript_image",
    "project_screenshot",
    "id_photo",
    "manual",
]

VerificationStatus = Literal["verified", "pending", "ignored"]


class FactItemBase(BaseModel):
    """事实卡片通用字段。"""

    fact_type: FactType
    canonical_key: str = ""
    title: str = Field(min_length=1, max_length=255)
    content_json: dict[str, Any] = Field(default_factory=dict)
    source_type: SourceType = "manual"
    source_ref: str = ""
    source_excerpt: str = ""
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    verification_status: VerificationStatus = "pending"
    has_unconfirmed_metrics: bool = False
    asset_id: str | None = None


class FactItemCreate(FactItemBase):
    """创建原子事实卡片请求。"""


class FactItemUpdate(BaseModel):
    """更新原子事实卡片请求（仅更新显式传入字段）。"""

    fact_type: FactType | None = None
    canonical_key: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    content_json: dict[str, Any] | None = None
    source_type: SourceType | None = None
    source_ref: str | None = None
    source_excerpt: str | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    verification_status: VerificationStatus | None = None
    has_unconfirmed_metrics: bool | None = None


class FactItemRead(FactItemBase):
    """原子事实卡片响应。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    conflict_group_id: str | None = None
    created_at: datetime
    updated_at: datetime


class BatchVerifyRequest(BaseModel):
    """批量核验或忽略事实卡片请求。"""

    fact_ids: list[str] = Field(min_length=1)
    verification_status: VerificationStatus


class BatchDeleteRequest(BaseModel):
    """批量删除事实卡片请求。"""

    fact_ids: list[str] = Field(min_length=1)


class ConflictCandidateView(BaseModel):
    """冲突合并弹窗中的单个候选事实视图。"""

    fact_id: str
    title: str
    value: str
    source_type: SourceType
    source_ref: str
    source_excerpt: str
    confidence: float
    verification_status: VerificationStatus


class FactConflictRead(BaseModel):
    """跨源字段冲突记录响应。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    canonical_key: str
    field_name: str
    candidate_fact_ids_json: list[str]
    diff_summary_json: list[dict[str, Any]]
    status: Literal["open", "resolved"]
    resolved_fact_id: str | None = None
    created_at: datetime
    resolved_at: datetime | None = None
    candidates: list[ConflictCandidateView] = Field(default_factory=list)


class ConflictResolveRequest(BaseModel):
    """提交冲突裁决采信版本。"""

    resolved_fact_id: str = Field(min_length=1)


class PhotoUploadResponse(BaseModel):
    """1 寸证件照上传与自动裁剪响应。"""

    asset_id: str
    fact_id: str
    original_url: str
    cropped_url: str
    width: int
    height: int
