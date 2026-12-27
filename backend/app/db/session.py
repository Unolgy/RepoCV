"""SQLAlchemy 2.0 引擎与 SQLite WAL 会话管理。"""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import config
from app.logging_config import get_logger

logger = get_logger("db.session")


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


def _ensure_sqlite_columns(eng: Engine) -> None:
    """幂等补齐已有 SQLite 库新增的文本列并记录 schema_meta 版本号。"""
    migrations: dict[str, tuple[str, ...]] = {
        "discovered_jobs": ("company_intro",),
        "hr_conversations": ("company_intro", "jd_text"),
    }
    with eng.begin() as conn:
        conn.execute(
            text("CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        )
        for table, cols in migrations.items():
            existing = {
                row[1]
                for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()
            }
            for col in cols:
                if col not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} TEXT DEFAULT ''"))
        conn.execute(
            text(
                "INSERT INTO schema_meta (key, value) VALUES ('schema_version', '2') "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value"
            )
        )


def checkpoint_db(target_engine: Engine | None = None) -> None:
    """执行 SQLite WAL checkpoint(TRUNCATE)，确保主库文件包含全部最新提交。"""
    eng = target_engine or engine
    if eng.dialect.name != "sqlite":
        return
    try:
        with eng.connect() as conn:
            conn.execute(text("PRAGMA wal_checkpoint(TRUNCATE);"))
    except Exception as exc:
        logger.warning("SQLite WAL checkpoint 跳过或失败：%s", exc)


def init_db(target_engine: Engine | None = None) -> None:
    """创建全部核心数据表（幂等）并补齐增量列。"""
    # 延迟导入确保模型元数据注册到 Base.metadata
    from app.db import models  # noqa: F401

    eng = target_engine or engine
    Base.metadata.create_all(bind=eng)
    if eng.dialect.name == "sqlite":
        _ensure_sqlite_columns(eng)


def get_db() -> Generator[Session, None, None]:
    """FastAPI 请求级数据库会话依赖。"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
