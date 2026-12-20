"""Phase 2 仓库取证、多模态文件夹解析、SSE 任务与连通性测试契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

GitProvider = Literal["github", "gitee", "local"]
GitRepoTier = Literal["S", "A", "skip"]
JobStatus = Literal["pending", "running", "completed", "failed", "cancelled"]
AssetCategory = Literal[
    "pdf_text",
    "pdf_scanned",
    "docx",
    "markdown",
    "id_photo",
    "certificate",
    "transcript",
    "project_screenshot",
    "other",
]


class GitInventoryRequest(BaseModel):
    """Git 仓库全量盘点与分档请求。"""

    provider: GitProvider = "local"
    target: str = Field(min_length=1, description="GitHub/Gitee 用户名或组织名，或本地代码目录路径")
    include_private: bool = True
    use_gh_cli: bool = False


class GitRepoRead(BaseModel):
    """Git 仓库盘点分档与深读证据响应。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    provider: GitProvider
    full_name: str
    local_path: str | None = None
    remote_url: str = ""
    is_private: bool = False
    is_fork: bool = False
    is_empty: bool = False
    default_branch: str = "main"
    last_commit_sha: str = ""
    languages_json: dict[str, Any] = Field(default_factory=dict)
    loc_estimate: int = 0
    readme_excerpt: str = ""
    tier: GitRepoTier = "A"
    tier_reason: str = ""
    selected_for_deep_read: bool = False
    deep_read_status: str = "idle"
    evidence_json: dict[str, Any] = Field(default_factory=dict)
    token_budget_used: int = 0
    last_scanned_at: datetime | None = None


class GitSelectionUpdateRequest(BaseModel):
    """保存用户勾选精读的仓库 ID 集合。"""

    selected_repo_ids: list[str] = Field(default_factory=list)


class GitDeepReadRequest(BaseModel):
    """触发按上下文预算精读与 STAR 事实合成请求。"""

    repo_ids: list[str] | None = None
    max_tokens_per_repo: int = Field(default=12000, ge=2000, le=40000)


class FolderScanPathRequest(BaseModel):
    """本机文件夹路径直扫请求。"""

    folder_path: str = Field(min_length=1)
    recursive: bool = True
    force_rescan: bool = False


class IngestedAssetRead(BaseModel):
    """已识别本地多模态资产响应。"""

    id: str
    file_path: str
    file_name: str
    sha256: str
    mime_type: str
    file_size: int
    asset_category: AssetCategory
    parse_status: str
    extracted_text: str = ""
    vlm_json: dict[str, Any] = Field(default_factory=dict)
    linked_project_fact_id: str | None = None
    preview_url: str = ""
    cropped_url: str | None = None
    scanned_at: datetime


class AssetLinkProjectRequest(BaseModel):
    """将项目截图/附件关联到目标项目事实卡片。"""

    project_fact_id: str | None = None


class ScanJobRead(BaseModel):
    """异步 SSE 扫描任务快照。"""

    id: str
    job_type: str
    status: JobStatus
    progress_current: int
    progress_total: int
    events: list[dict[str, Any]] = Field(default_factory=list)
    created_at: datetime
    finished_at: datetime | None = None


class ConnectionTestRequest(BaseModel):
    """配置分区连通性测试请求（可选携带未保存表单值进行即时测试）。"""

    section: Literal["llm_text", "llm_vision", "git_github", "git_gitee"]
    base_url: str | None = None
    model: str | None = None
    api_key: str | None = None
    token: str | None = None
    use_gh_cli: bool | None = None


class ConnectionTestResponse(BaseModel):
    """配置分区连通性测试结果。"""

    section: str
    ok: bool
    message: str
    latency_ms: int = 0
