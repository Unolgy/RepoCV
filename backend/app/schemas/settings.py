"""多模型 LLM/VLM 与 Git 凭据加密配置 Pydantic 契约（仅脱敏回显）。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class LlmTextConfigUpdate(BaseModel):
    """OpenAI-Compatible 文本大模型配置更新请求。"""

    provider_name: str = "OpenAI-Compatible"
    base_url: str = "https://api.deepseek.com/v1"
    model: str = "deepseek-chat"
    api_key: str | None = None
    timeout_seconds: int = Field(default=60, ge=5, le=300)


class LlmVisionConfigUpdate(BaseModel):
    """视觉多模态 VLM 配置更新请求。"""

    provider_name: str = "Qwen-VL / OpenAI-Compatible"
    base_url: str = ""
    model: str = "qwen-vl-max"
    api_key: str | None = None
    timeout_seconds: int = Field(default=90, ge=5, le=300)


class GitProviderConfigUpdate(BaseModel):
    """GitHub / Gitee 访问凭据更新请求。"""

    username: str = ""
    token: str | None = None
    use_gh_cli: bool = False


class LlmConfigMasked(BaseModel):
    """脱敏后的 LLM / VLM 配置视图。"""

    provider_name: str
    base_url: str
    model: str
    api_key_masked: str
    has_api_key: bool
    timeout_seconds: int


class GitProviderConfigMasked(BaseModel):
    """脱敏后的 Git 平台凭据视图。"""

    username: str
    token_masked: str
    has_token: bool
    use_gh_cli: bool


class MaskedSettingsResponse(BaseModel):
    """系统配置全量脱敏响应（严禁返回明文密钥）。"""

    llm_text: LlmConfigMasked
    llm_vision: LlmConfigMasked
    git_github: GitProviderConfigMasked
    git_gitee: GitProviderConfigMasked


class ModelDetectRequest(BaseModel):
    """检测可用模型列表请求（支持直接传入未保存的表单字段探测）。"""

    section: Literal["llm_text", "llm_vision"]
    base_url: str | None = None
    api_key: str | None = None
    model: str | None = None


class ModelDetectResponse(BaseModel):
    """可用模型自动检测结果。"""

    section: str
    ok: bool
    message: str
    models: list[str] = Field(default_factory=list)
    current_model_found: bool = False
    latency_ms: int = 0
