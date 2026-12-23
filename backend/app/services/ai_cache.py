"""SQLite 持久化 AI 识别/解析/翻译缓存辅助模块。"""

from __future__ import annotations

import copy
import hashlib
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import AiResultCache


def build_cache_key(
    task_type: str,
    content_bytes: bytes,
    model_signature: str,
    prompt_version: str = "v1",
) -> str:
    """根据任务类型、输入字节、当前模型签名与提示词版本生成确定性 SHA256 缓存键。"""
    h = hashlib.sha256()
    h.update(task_type.encode("utf-8"))
    h.update(b"\x00")
    h.update(prompt_version.encode("utf-8"))
    h.update(b"\x00")
    h.update((model_signature or "offline").encode("utf-8"))
    h.update(b"\x00")
    h.update(content_bytes)
    return h.hexdigest()


def get_cached_result(db: Session, cache_key: str) -> dict[str, Any] | None:
    """命中缓存时累加命中次数并返回深拷贝载荷。"""
    row = db.get(AiResultCache, cache_key)
    if not row or not isinstance(row.payload_json, dict):
        return None
    row.hit_count = int(row.hit_count or 0) + 1
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    return copy.deepcopy(row.payload_json)


def set_cached_result(
    db: Session,
    cache_key: str,
    *,
    task_type: str,
    model_signature: str,
    payload: dict[str, Any],
) -> None:
    """写入或更新 AI 缓存记录。"""
    now = datetime.now(timezone.utc)
    row = db.get(AiResultCache, cache_key)
    if row is None:
        row = AiResultCache(
            cache_key=cache_key,
            task_type=task_type,
            model_signature=model_signature,
            payload_json=copy.deepcopy(payload),
            hit_count=0,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
    else:
        row.task_type = task_type
        row.model_signature = model_signature
        row.payload_json = copy.deepcopy(payload)
        row.updated_at = now
    db.commit()
