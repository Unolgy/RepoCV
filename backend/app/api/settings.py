"""加密模型与 Git 凭据配置路由（严格禁止向前端回显明文密钥）。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.models import AppSetting
from app.db.session import get_db
from app.schemas.ingestion import ConnectionTestRequest, ConnectionTestResponse
from app.schemas.settings import (
    GitProviderConfigMasked,
    GitProviderConfigUpdate,
    LlmConfigMasked,
    LlmTextConfigUpdate,
    LlmVisionConfigUpdate,
    MaskedSettingsResponse,
    ModelDetectRequest,
    ModelDetectResponse,
)
from app.services.crypto import decrypt_json, encrypt_json, is_masked_value, mask_secret
from app.services.llm_client import detect_section_models, test_section_connection

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])

VALID_SECTIONS = ("llm_text", "llm_vision", "git_github", "git_gitee")


def _load_section(db: Session, key: str) -> dict[str, Any]:
    row = db.get(AppSetting, key)
    if not row or not row.value_encrypted:
        return {}
    return decrypt_json(row.value_encrypted)


def _save_section(db: Session, key: str, data: dict[str, Any]) -> None:
    encrypted = encrypt_json(data)
    row = db.get(AppSetting, key)
    if row:
        row.value_encrypted = encrypted
    else:
        db.add(AppSetting(key=key, value_encrypted=encrypted))
    db.commit()


def _build_masked_response(db: Session) -> MaskedSettingsResponse:
    lt = _load_section(db, "llm_text")
    lv = _load_section(db, "llm_vision")
    gh = _load_section(db, "git_github")
    gt = _load_section(db, "git_gitee")

    return MaskedSettingsResponse(
        llm_text=LlmConfigMasked(
            provider_name=str(lt.get("provider_name", "OpenAI-Compatible")),
            base_url=str(lt.get("base_url", "https://api.deepseek.com/v1")),
            model=str(lt.get("model", "deepseek-chat")),
            api_key_masked=mask_secret(lt.get("api_key")),
            has_api_key=bool(lt.get("api_key")),
            timeout_seconds=int(lt.get("timeout_seconds", 60)),
        ),
        llm_vision=LlmConfigMasked(
            provider_name=str(lv.get("provider_name", "Qwen-VL / OpenAI-Compatible")),
            base_url=str(lv.get("base_url", "")),
            model=str(lv.get("model", "qwen-vl-max")),
            api_key_masked=mask_secret(lv.get("api_key")),
            has_api_key=bool(lv.get("api_key")),
            timeout_seconds=int(lv.get("timeout_seconds", 90)),
        ),
        git_github=GitProviderConfigMasked(
            username=str(gh.get("username", "")),
            token_masked=mask_secret(gh.get("token")),
            has_token=bool(gh.get("token")),
            use_gh_cli=bool(gh.get("use_gh_cli", False)),
        ),
        git_gitee=GitProviderConfigMasked(
            username=str(gt.get("username", "")),
            token_masked=mask_secret(gt.get("token")),
            has_token=bool(gt.get("token")),
            use_gh_cli=False,
        ),
    )


@router.get("", response_model=MaskedSettingsResponse)
def get_settings(db: Session = Depends(get_db)) -> MaskedSettingsResponse:
    """读取所有配置项的脱敏视图。"""
    return _build_masked_response(db)


@router.put("/{section}", response_model=MaskedSettingsResponse)
def update_settings_section(
    section: str,
    payload: dict[str, Any],
    db: Session = Depends(get_db),
) -> MaskedSettingsResponse:
    """Fernet 加密保存指定配置分区；提交值若仍为脱敏占位则保留原密钥。"""
    if section not in VALID_SECTIONS:
        raise HTTPException(status_code=400, detail=f"不支持的配置分区: {section}")

    existing = _load_section(db, section)

    if section == "llm_text":
        parsed = LlmTextConfigUpdate.model_validate(payload)
        new_data = parsed.model_dump()
        if parsed.api_key is None or is_masked_value(parsed.api_key):
            new_data["api_key"] = existing.get("api_key", "")
        _save_section(db, section, new_data)
    elif section == "llm_vision":
        parsed_v = LlmVisionConfigUpdate.model_validate(payload)
        new_data = parsed_v.model_dump()
        if parsed_v.api_key is None or is_masked_value(parsed_v.api_key):
            new_data["api_key"] = existing.get("api_key", "")
        _save_section(db, section, new_data)
    else:
        parsed_g = GitProviderConfigUpdate.model_validate(payload)
        new_data = parsed_g.model_dump()
        if parsed_g.token is None or is_masked_value(parsed_g.token):
            new_data["token"] = existing.get("token", "")
        _save_section(db, section, new_data)

    return _build_masked_response(db)


@router.post("/test-connection", response_model=ConnectionTestResponse)
def test_connection(
    payload: ConnectionTestRequest,
    db: Session = Depends(get_db),
) -> ConnectionTestResponse:
    """测试当前已保存（或临时传入未保存）的模型接口或 Git 平台凭据连通性。"""
    return test_section_connection(
        db,
        payload.section,
        overrides=payload.model_dump(exclude={"section"}, exclude_none=True),
    )


@router.post("/detect-models", response_model=ModelDetectResponse)
def detect_models(
    payload: ModelDetectRequest,
    db: Session = Depends(get_db),
) -> ModelDetectResponse:
    """探测 OpenAI 兼容端点或本地 Ollama 的可用模型列表。"""
    return detect_section_models(
        db,
        section=payload.section,
        base_url=payload.base_url,
        api_key=payload.api_key,
        model=payload.model,
    )
