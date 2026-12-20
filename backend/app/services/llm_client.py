"""统一 OpenAI-Compatible 文本 LLM 与视觉 VLM 客户端及连通性测试。"""

from __future__ import annotations

import base64
import json
import re
import shutil
import subprocess
import time
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.db.models import AppSetting
from app.schemas.ingestion import ConnectionTestResponse
from app.services.crypto import decrypt_json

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

    def _post_chat(
        self,
        cfg: dict[str, Any],
        messages: list[dict[str, Any]],
        *,
        temperature: float = 0.2,
    ) -> str | None:
        base = _normalize_base_url(str(cfg.get("base_url", "")))
        model = str(cfg.get("model", "")).strip()
        api_key = str(cfg.get("api_key", "")).strip() or "ollama"
        timeout = float(cfg.get("timeout_seconds", 60))
        if not base or not model:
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
                    return None
                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    return None
                msg = choices[0].get("message") or {}
                return str(msg.get("content") or "").strip()
            except Exception:
                if attempt == 0:
                    time.sleep(0.6)
                    continue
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
        )
        return _extract_json_object(raw) if raw else None

    def vision_json(
        self,
        system_prompt: str,
        user_prompt: str,
        image_bytes: bytes,
        *,
        mime_type: str = "image/jpeg",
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
            temperature=0.1,
        )
        return _extract_json_object(raw) if raw else None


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
        )
        return res.stdout.strip() if res.returncode == 0 else ""
    except Exception:
        return ""


def test_section_connection(db: Session, section: str) -> ConnectionTestResponse:
    """测试模型接口或 Git 平台凭据连通性。"""
    t0 = time.perf_counter()

    def _done(ok: bool, message: str) -> ConnectionTestResponse:
        return ConnectionTestResponse(
            section=section,
            ok=ok,
            message=message,
            latency_ms=int((time.perf_counter() - t0) * 1000),
        )

    if section in ("llm_text", "llm_vision"):
        cfg = load_setting_dict(db, section)
        base = _normalize_base_url(str(cfg.get("base_url", "")))
        api_key = str(cfg.get("api_key", "")).strip()
        model = str(cfg.get("model", "")).strip()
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
                return _done(True, f"接口连通正常（模型：{model}）。")
            if resp.status_code in (401, 403):
                return _done(False, f"鉴权失败（HTTP {resp.status_code}），请核对 API Key。")
            return _done(False, f"端点返回 HTTP {resp.status_code}。")
        except Exception as exc:
            return _done(False, f"连接失败：{exc}")

    if section == "git_github":
        cfg = load_setting_dict(db, "git_github")
        token = str(cfg.get("token", "")).strip()
        if not token and cfg.get("use_gh_cli"):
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
