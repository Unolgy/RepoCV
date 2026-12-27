"""统一结构化日志与敏感凭据自动脱敏工具。"""

from __future__ import annotations

import logging
import os
import re
from typing import Final

_SECRET_PATTERNS: Final[tuple[re.Pattern[str], ...]] = (
    re.compile(r"\bsk-[A-Za-z0-9_-]{8,}"),
    re.compile(r"\bgh[po]_[A-Za-z0-9_]{8,}"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{8,}"),
    re.compile(r"\brcv_[A-Za-z0-9_-]{8,}"),
    re.compile(r"(?i)(Bearer\s+)[A-Za-z0-9._-]{10,}"),
)


def redact_secrets(text: str) -> str:
    """将日志或错误消息中的 API Key / Token 替换为脱敏占位串。"""
    if not text:
        return ""
    out = text
    for pat in _SECRET_PATTERNS:
        if pat.groups:
            out = pat.sub(r"\1****", out)
        else:
            out = pat.sub(lambda m: f"{m.group(0)[:4]}****", out)
    return out


class _RedactingFilter(logging.Filter):
    """在日志输出前自动脱敏常见凭据格式。"""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            rendered = record.getMessage()
            redacted = redact_secrets(rendered)
            if redacted != rendered:
                record.msg = redacted
                record.args = ()
        except Exception:
            pass
        return True


def setup_logging(level: str | None = None) -> None:
    """幂等初始化 RepoCV 后端日志格式与脱敏过滤器。"""
    root_logger = logging.getLogger("repocv")
    raw_level = (level or os.environ.get("REPOCV_LOG_LEVEL", "INFO")).upper()
    numeric = getattr(logging, raw_level, logging.INFO)
    root_logger.setLevel(numeric)

    if not any(isinstance(f, _RedactingFilter) for f in root_logger.filters):
        root_logger.addFilter(_RedactingFilter())

    if not root_logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(
            logging.Formatter(
                "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
                datefmt="%Y-%m-%d %H:%M:%S",
            )
        )
        handler.addFilter(_RedactingFilter())
        root_logger.addHandler(handler)
    root_logger.propagate = False


def get_logger(name: str) -> logging.Logger:
    """获取挂载在 repocv 命名空间下的子 Logger。"""
    if name.startswith("repocv"):
        return logging.getLogger(name)
    return logging.getLogger(f"repocv.{name}")
