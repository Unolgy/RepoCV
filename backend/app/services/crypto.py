"""本地 Fernet 对称加解密与敏感凭据脱敏工具。"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from app.config import config

MASK_MARKER = "****"


def _load_or_create_key(key_path: Path) -> bytes:
    """加载本地主密钥；若不存在则自动生成并尝试收紧权限。"""
    key_path.parent.mkdir(parents=True, exist_ok=True)
    if key_path.is_file():
        data = key_path.read_bytes().strip()
        if data:
            return data
    key = Fernet.generate_key()
    key_path.write_bytes(key)
    try:
        os.chmod(key_path, 0o600)
    except OSError:
        # Windows 文件系统下跳过 POSIX chmod
        pass
    return key


def get_fernet(key_path: Path | None = None) -> Fernet:
    """获取绑定本地主密钥的 Fernet 实例。"""
    target = key_path or config.secret_key_path
    return Fernet(_load_or_create_key(target))


def encrypt_json(payload: dict[str, Any], key_path: Path | None = None) -> str:
    """将配置字典序列化并加密为 UTF-8 密文字符串。"""
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    return get_fernet(key_path).encrypt(raw).decode("utf-8")


def decrypt_json(token: str, key_path: Path | None = None) -> dict[str, Any]:
    """解密 Fernet 密文并反序列化为字典；密钥失效时返回空字典。"""
    if not token:
        return {}
    try:
        raw = get_fernet(key_path).decrypt(token.encode("utf-8"))
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except (InvalidToken, json.JSONDecodeError, ValueError):
        return {}


def mask_secret(raw: str | None) -> str:
    """将 API Key 或 Token 脱敏为仅保留前缀与后 4 位尾号。"""
    value = (raw or "").strip()
    if not value:
        return ""
    if len(value) <= 6:
        return f"{MASK_MARKER}{value[-2:]}" if len(value) >= 2 else MASK_MARKER
    prefix = ""
    if value.startswith(("sk-", "ghp_", "gho_", "github_pat_")):
        dash_idx = value.find("-") if value.startswith("sk-") else value.find("_")
        if 0 < dash_idx <= 10:
            prefix = value[: dash_idx + 1]
    return f"{prefix}{MASK_MARKER}{value[-4:]}"


def is_masked_value(value: str | None) -> bool:
    """判断前端回传的字符串是否仍是脱敏占位值。"""
    return bool(value) and MASK_MARKER in value
