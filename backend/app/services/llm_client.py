"""统一 OpenAI-Compatible 文本 LLM 与视觉 VLM 客户端及连通性测试。"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import subprocess
import threading
import time
from collections.abc import Iterator
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.db.models import AppSetting
from app.logging_config import get_logger, redact_secrets
from app.schemas.ingestion import ConnectionTestResponse
from app.schemas.settings import ModelDetectResponse
from app.services.crypto import decrypt_json, is_masked_value

logger = get_logger("llm_client")

_ERR_LOCK = threading.Lock()
_LAST_LLM_ERROR: dict[str, Any] | None = None


def _record_llm_error(
    *,
    section: str,
    model: str,
    reason: str,
    status_code: int | None = None,
) -> str:
    """记录最近一次大模型调用错误（自动脱敏），便于界面诊断与排查。"""
    safe_reason = redact_secrets((reason or "").strip())[:280]
    entry: dict[str, Any] = {
        "section": section,
        "model": model,
        "status_code": status_code,
        "reason": safe_reason,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    global _LAST_LLM_ERROR
    with _ERR_LOCK:
        _LAST_LLM_ERROR = entry
    logger.warning(
        "LLM 调用失败 [%s/%s] status=%s reason=%s",
        section,
        model or "-",
        status_code,
        safe_reason,
    )
    return f"HTTP {status_code}: {safe_reason}" if status_code else safe_reason


def get_last_llm_error() -> dict[str, Any] | None:
    """获取最近一次记录的大模型错误摘要（副本）。"""
    with _ERR_LOCK:
        return dict(_LAST_LLM_ERROR) if _LAST_LLM_ERROR else None


def clear_last_llm_error() -> None:
    """清除最近一次大模型错误记录。"""
    global _LAST_LLM_ERROR
    with _ERR_LOCK:
        _LAST_LLM_ERROR = None


def _extract_http_error_message(resp: httpx.Response) -> str:
    """尝试从 OpenAI 兼容错误响应体提取可读 error.message。"""
    try:
        body = resp.json()
        if isinstance(body, dict):
            err = body.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])
            if body.get("detail"):
                return str(body["detail"])
            if body.get("message"):
                return str(body["message"])
    except Exception:
        pass
    return (resp.text or "").strip()[:200] or resp.reason_phrase or "请求失败"

_VISION_MODEL_HINTS = ("vl", "vision", "gpt-4o", "gemini", "claude-3", "claude-4", "qvq")

_JSON_BLOCK_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)```", re.IGNORECASE)


def load_setting_dict(db: Session, key: str) -> dict[str, Any]:
    """从 SQLite 解密读取指定配置分区字典。"""
    row = db.get(AppSetting, key)
    if not row or not row.value_encrypted:
        return {}
    return decrypt_json(row.value_encrypted)


def _normalize_base_url(raw: str) -> str:
    base = (raw or "").strip().rstrip("/")
    if not base:
        return ""
    if base.endswith("/chat/completions"):
        base = base[: -len("/chat/completions")]
    return base


def _extract_json_object(content: str) -> dict[str, Any] | None:
    """容错解析模型返回的 JSON 或 ```json 代码块。"""
    text = (content or "").strip()
    if not text:
        return None
    for candidate in (
        text,
        *(m.group(1).strip() for m in _JSON_BLOCK_RE.finditer(text)),
    ):
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            return None
    return None


class LlmClient:
    """支持重试与未配置静默降级的文本 LLM / 视觉 VLM 适配客户端。"""

    def __init__(self, db: Session) -> None:
        self.text_cfg = load_setting_dict(db, "llm_text")
        self.vision_cfg = load_setting_dict(db, "llm_vision")
        self.last_error: str = ""

    def is_text_configured(self) -> bool:
        base = _normalize_base_url(str(self.text_cfg.get("base_url", "")))
        model = str(self.text_cfg.get("model", "")).strip()
        api_key = str(self.text_cfg.get("api_key", "")).strip()
        # 本地 Ollama 允许不填 api_key
        is_local = "localhost" in base or "127.0.0.1" in base
        return bool(base and model and (api_key or is_local))

    def is_vision_configured(self) -> bool:
        base = _normalize_base_url(str(self.vision_cfg.get("base_url", "")))
        model = str(self.vision_cfg.get("model", "")).strip()
        api_key = str(self.vision_cfg.get("api_key", "")).strip()
        is_local = "localhost" in base or "127.0.0.1" in base
        return bool(base and model and (api_key or is_local))

    def text_model_signature(self) -> str:
        if not self.is_text_configured():
            return "offline"
        base = _normalize_base_url(str(self.text_cfg.get("base_url", "")))
        model = str(self.text_cfg.get("model", "")).strip()
        return f"{base}|{model}"[:160]

    def vision_model_signature(self) -> str:
        if not self.is_vision_configured():
            return "offline"
        base = _normalize_base_url(str(self.vision_cfg.get("base_url", "")))
        model = str(self.vision_cfg.get("model", "")).strip()
        return f"{base}|{model}"[:160]

    def _post_chat(
        self,
        cfg: dict[str, Any],
        messages: list[dict[str, Any]],
        *,
        temperature: float = 0.2,
        section: str = "llm_text",
    ) -> str | None:
        self.last_error = ""
        base = _normalize_base_url(str(cfg.get("base_url", "")))
        model = str(cfg.get("model", "")).strip()
        api_key = str(cfg.get("api_key", "")).strip() or "ollama"
        timeout = float(cfg.get("timeout_seconds", 60))
        if not base or not model:
            self.last_error = "未配置 base_url 或 model"
            return None

        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
        }
        url = f"{base}/chat/completions"

        for attempt in range(2):
            try:
                with httpx.Client(timeout=timeout) as client:
                    resp = client.post(url, headers=headers, json=payload)
                if resp.status_code >= 500 and attempt == 0:
                    time.sleep(0.8)
                    continue
                if resp.status_code != 200:
                    msg = _extract_http_error_message(resp)
                    self.last_error = _record_llm_error(
                        section=section,
                        model=model,
                        status_code=resp.status_code,
                        reason=msg,
                    )
                    return None
                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    self.last_error = _record_llm_error(
                        section=section,
                        model=model,
                        reason="模型返回空的 choices 列表",
                    )
                    return None
                msg_obj = choices[0].get("message") or {}
                return str(msg_obj.get("content") or "").strip()
            except httpx.TimeoutException:
                if attempt == 0:
                    time.sleep(0.6)
                    continue
                self.last_error = _record_llm_error(
                    section=section,
                    model=model,
                    reason=f"请求超时（>{int(timeout)}s）",
                )
                return None
            except Exception as exc:
                if attempt == 0:
                    time.sleep(0.6)
                    continue
                self.last_error = _record_llm_error(
                    section=section,
                    model=model,
                    reason=f"{type(exc).__name__}: {exc}",
                )
                return None
        return None

    def chat_json(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        temperature: float = 0.2,
    ) -> dict[str, Any] | None:
        if not self.is_text_configured():
            return None
        raw = self._post_chat(
            self.text_cfg,
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=temperature,
            section="llm_text",
        )
        if not raw:
            return None
        parsed = _extract_json_object(raw)
        if parsed is None:
            model = str(self.text_cfg.get("model", "")).strip()
            self.last_error = _record_llm_error(
                section="llm_text",
                model=model,
                reason=f"模型输出不是合法 JSON：{raw[:120]}",
            )
        return parsed

    def vision_json(
        self,
        system_prompt: str,
        user_prompt: str,
        image_bytes: bytes,
        *,
        mime_type: str = "image/jpeg",
        temperature: float = 0.0,
    ) -> dict[str, Any] | None:
        if not self.is_vision_configured():
            return None
        b64 = base64.b64encode(image_bytes).decode("ascii")
        raw = self._post_chat(
            self.vision_cfg,
            [
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": user_prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                        },
                    ],
                },
            ],
            temperature=temperature,
            section="llm_vision",
        )
        if not raw:
            return None
        parsed = _extract_json_object(raw)
        if parsed is None:
            model = str(self.vision_cfg.get("model", "")).strip()
            self.last_error = _record_llm_error(
                section="llm_vision",
                model=model,
                reason=f"视觉模型输出不是合法 JSON：{raw[:120]}",
            )
        return parsed

    def stream_chat(
        self,
        messages: list[dict[str, Any]],
        *,
        temperature: float = 0.25,
    ) -> Iterator[str]:
        """真正 SSE 流式调用 OpenAI 兼容 /chat/completions（stream=True）并逐 delta 产出文本。"""
        if not self.is_text_configured():
            return
        base = _normalize_base_url(str(self.text_cfg.get("base_url", "")))
        model = str(self.text_cfg.get("model", "")).strip()
        api_key = str(self.text_cfg.get("api_key", "")).strip() or "ollama"
        timeout = float(self.text_cfg.get("timeout_seconds", 60))
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "stream": True,
        }
        url = f"{base}/chat/completions"
        try:
            with httpx.Client(timeout=timeout) as client:
                with client.stream("POST", url, headers=headers, json=payload) as resp:
                    if resp.status_code != 200:
                        body_txt = resp.read().decode("utf-8", errors="ignore")[:200]
                        self.last_error = _record_llm_error(
                            section="llm_text",
                            model=model,
                            status_code=resp.status_code,
                            reason=body_txt or resp.reason_phrase or "流式请求失败",
                        )
                        return
                    ctype = (resp.headers.get("content-type") or "").lower()
                    if "text/event-stream" not in ctype and "application/json" in ctype:
                        data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                        choices = data.get("choices") or []
                        if choices:
                            txt = str((choices[0].get("message") or {}).get("content") or "")
                            if txt:
                                yield txt
                        return
                    for line in resp.iter_lines():
                        if not line:
                            continue
                        if not line.startswith("data:"):
                            continue
                        chunk = line[5:].strip()
                        if chunk == "[DONE]":
                            break
                        try:
                            obj = json.loads(chunk)
                        except json.JSONDecodeError:
                            continue
                        choices = obj.get("choices") or []
                        if not choices:
                            continue
                        delta = (choices[0].get("delta") or {}).get("content")
                        if isinstance(delta, str) and delta:
                            yield delta
        except Exception as exc:
            self.last_error = _record_llm_error(
                section="llm_text",
                model=model,
                reason=f"流式请求异常：{type(exc).__name__}: {exc}",
            )
            return


def resolve_gh_cli_token() -> str:
    """尝试读取本机 gh CLI 登录态 Token（不存在或未登录返回空串）。"""
    gh_bin = shutil.which("gh")
    if not gh_bin:
        return ""
    try:
        res = subprocess.run(
            [gh_bin, "auth", "token"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=(getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0),
        )
        return res.stdout.strip() if res.returncode == 0 else ""
    except Exception:
        return ""


def _resolve_llm_probe_fields(
    db: Session,
    section: str,
    *,
    base_url: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
) -> tuple[str, str, str]:
    """合并未保存表单值与 SQLite 已保存配置，脱敏占位自动回退到数据库密钥。"""
    cfg = load_setting_dict(db, section)
    raw_base = base_url if base_url is not None else str(cfg.get("base_url", ""))
    resolved_base = _normalize_base_url(raw_base)
    resolved_model = (model if model is not None else str(cfg.get("model", ""))).strip()
    if api_key is not None and api_key.strip() and not is_masked_value(api_key):
        resolved_key = api_key.strip()
    else:
        resolved_key = str(cfg.get("api_key", "")).strip()
    return resolved_base, resolved_key, resolved_model


def _parse_models_payload(payload: Any) -> list[str]:
    """解析 OpenAI /models 或 Ollama /api/tags 返回的模型 ID 列表。"""
    raw_items: list[Any] = []
    if isinstance(payload, dict):
        if isinstance(payload.get("data"), list):
            raw_items = payload["data"]
        elif isinstance(payload.get("models"), list):
            raw_items = payload["models"]
    elif isinstance(payload, list):
        raw_items = payload

    out: list[str] = []
    seen: set[str] = set()
    for item in raw_items:
        mid = ""
        if isinstance(item, str):
            mid = item.strip()
        elif isinstance(item, dict):
            mid = str(item.get("id") or item.get("name") or "").strip()
        if mid and mid not in seen:
            seen.add(mid)
            out.append(mid)
    return out


def _origin_url(base_url: str) -> str:
    m = re.match(r"^(https?://[^/]+)", base_url or "")
    return m.group(1) if m else base_url


def detect_section_models(
    db: Session,
    *,
    section: str,
    base_url: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
) -> ModelDetectResponse:
    """探测指定端点可用模型列表（兼容 OpenAI /models 与本地 Ollama /api/tags）。"""
    t0 = time.perf_counter()

    def _done(
        ok: bool,
        message: str,
        models: list[str] | None = None,
        found: bool = False,
    ) -> ModelDetectResponse:
        return ModelDetectResponse(
            section=section,
            ok=ok,
            message=message,
            models=models or [],
            current_model_found=found,
            latency_ms=int((time.perf_counter() - t0) * 1000),
        )

    if section not in ("llm_text", "llm_vision"):
        return _done(False, f"不支持检测的配置分区：{section}")

    resolved_base, resolved_key, resolved_model = _resolve_llm_probe_fields(
        db, section, base_url=base_url, api_key=api_key, model=model
    )
    if not resolved_base:
        return _done(False, "请先填写 Base URL。")

    is_local = "localhost" in resolved_base or "127.0.0.1" in resolved_base
    if not resolved_key and not is_local:
        return _done(False, "尚未填写 API Key，请先填入后再检测模型。")

    headers = {"Authorization": f"Bearer {resolved_key or 'ollama'}"}
    models: list[str] = []
    status_code: int | None = None
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(f"{resolved_base}/models", headers=headers)
            status_code = resp.status_code
            if resp.status_code == 200:
                models = _parse_models_payload(resp.json())
            elif resp.status_code in (401, 403):
                return _done(False, f"鉴权失败（HTTP {resp.status_code}），请核对 API Key。")

            # 本地服务（如 Ollama）兜底探测原生 /api/tags
            if not models and is_local and status_code in (404, 200, 400):
                origin = _origin_url(resolved_base)
                tag_resp = client.get(f"{origin}/api/tags")
                if tag_resp.status_code == 200:
                    models = _parse_models_payload(tag_resp.json())
                    status_code = 200
    except Exception as exc:
        return _done(False, f"连接失败：{exc}")

    if status_code not in (200, None):
        return _done(False, f"端点返回 HTTP {status_code}，未能获取模型列表。")

    if not models:
        return _done(True, "接口连通正常，但未返回可用模型列表。", [], False)

    if section == "llm_vision":
        models.sort(
            key=lambda m: (
                0 if any(h in m.lower() for h in _VISION_MODEL_HINTS) else 1,
                m.lower(),
            )
        )
    else:
        models.sort(key=lambda m: m.lower())

    found = bool(resolved_model and resolved_model in models)
    if resolved_model:
        msg = (
            f"检测到 {len(models)} 个可用模型，当前模型「{resolved_model}」可用。"
            if found
            else f"检测到 {len(models)} 个可用模型，但当前填写的「{resolved_model}」不在列表中，请点击下方选用。"
        )
    else:
        msg = f"检测到 {len(models)} 个可用模型，点击下方列表即可快速填入。"
    return _done(True, msg, models, found)


def test_section_connection(
    db: Session,
    section: str,
    *,
    overrides: dict[str, Any] | None = None,
) -> ConnectionTestResponse:
    """测试模型接口或 Git 平台凭据连通性（支持传入未保存的表单字段）。"""
    t0 = time.perf_counter()
    ov = overrides or {}

    def _done(ok: bool, message: str) -> ConnectionTestResponse:
        return ConnectionTestResponse(
            section=section,
            ok=ok,
            message=message,
            latency_ms=int((time.perf_counter() - t0) * 1000),
        )

    if section in ("llm_text", "llm_vision"):
        base, api_key, model = _resolve_llm_probe_fields(
            db,
            section,
            base_url=ov.get("base_url"),
            api_key=ov.get("api_key"),
            model=ov.get("model"),
        )
        if not base or not model:
            return _done(False, "请先填写 Base URL 与模型名称。")
        is_local = "localhost" in base or "127.0.0.1" in base
        if not api_key and not is_local:
            return _done(False, "尚未填写 API Key。")
        headers = {"Authorization": f"Bearer {api_key or 'ollama'}"}
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.get(f"{base}/models", headers=headers)
            if resp.status_code == 200:
                models = _parse_models_payload(resp.json())
                if models and model not in models:
                    return _done(
                        True,
                        f"接口连通正常（共 {len(models)} 个模型），但未找到「{model}」，建议点击「检测可用模型」切换。",
                    )
                return _done(True, f"接口连通正常（模型：{model}）。")
            if resp.status_code in (401, 403):
                return _done(False, f"鉴权失败（HTTP {resp.status_code}），请核对 API Key。")
            return _done(False, f"端点返回 HTTP {resp.status_code}。")
        except Exception as exc:
            return _done(False, f"连接失败：{exc}")

    if section == "git_github":
        cfg = load_setting_dict(db, "git_github")
        raw_tok = ov.get("token")
        if raw_tok is not None and str(raw_tok).strip() and not is_masked_value(str(raw_tok)):
            token = str(raw_tok).strip()
        else:
            token = str(cfg.get("token", "")).strip()
        use_cli = ov.get("use_gh_cli") if ov.get("use_gh_cli") is not None else bool(cfg.get("use_gh_cli"))
        if not token and use_cli:
            token = resolve_gh_cli_token()
        if not token:
            return _done(False, "未配置 GitHub Token，且未检测到已登录的 gh CLI。")
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.get(
                    "https://api.github.com/user",
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Accept": "application/vnd.github+json",
                    },
                )
            if resp.status_code == 200:
                login = resp.json().get("login", "")
                return _done(True, f"GitHub 鉴权通过（账号：{login}）。")
            return _done(False, f"GitHub 返回 HTTP {resp.status_code}。")
        except Exception as exc:
            return _done(False, f"连接 GitHub 失败：{exc}")

    if section == "git_gitee":
        cfg = load_setting_dict(db, "git_gitee")
        raw_tok = ov.get("token")
        if raw_tok is not None and str(raw_tok).strip() and not is_masked_value(str(raw_tok)):
            token = str(raw_tok).strip()
        else:
            token = str(cfg.get("token", "")).strip()
        if not token:
            return _done(False, "尚未填写 Gitee 私人令牌。")
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.get("https://gitee.com/api/v5/user", params={"access_token": token})
            if resp.status_code == 200:
                login = resp.json().get("login", "")
                return _done(True, f"Gitee 鉴权通过（账号：{login}）。")
            return _done(False, f"Gitee 返回 HTTP {resp.status_code}。")
        except Exception as exc:
            return _done(False, f"连接 Gitee 失败：{exc}")

    return _done(False, f"未知配置分区：{section}")
