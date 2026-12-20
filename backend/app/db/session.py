"""SQLAlchemy 2.0 引擎与 SQLite WAL 会话管理。"""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import config


class Base(DeclarativeBase):
    """全部 ORM 模型的声明式基类。"""


def build_engine(db_path: Path | None = None) -> Engine:
    """创建启用 WAL、外键约束与忙等待超时的 SQLite 引擎。"""
    target = db_path or config.db_path
    target.parent.mkdir(parents=True, exist_ok=True)
    eng = create_engine(
        f"sqlite:///{target.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(eng, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.execute("PRAGMA busy_timeout=5000;")
        cursor.close()

    return eng


engine = build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_db(target_engine: Engine | None = None) -> None:
    """创建全部核心数据表（幂等）。"""
    # 延迟导入确保模型元数据注册到 Base.metadata
    from app.db import models  # noqa: F401

    Base.metadata.create_all(bind=target_engine or engine)


def get_db() -> Generator[Session, None, None]:
    """FastAPI 请求级数据库会话依赖。"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
