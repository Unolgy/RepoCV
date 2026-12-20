"""Pytest 测试夹具：隔离临时 SQLite 数据库与加密密钥路径。"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

_TEST_TMP = Path(tempfile.mkdtemp(prefix="repocv_pytest_"))
os.environ["REPOCV_DATA_DIR"] = str(_TEST_TMP)
os.environ["REPOCV_SECRET_KEY_PATH"] = str(_TEST_TMP / ".secret_key")

from app.config import config  # noqa: E402
from app.db.seed import seed_if_empty  # noqa: E402
from app.db.session import SessionLocal, init_db  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _bootstrap_test_db():
    config.ensure_dirs()
    init_db()
    with SessionLocal() as db:
        seed_if_empty(db)
    yield


@pytest.fixture()
def client() -> TestClient:
    app = create_app()
    with TestClient(app) as tc:
        yield tc


@pytest.fixture()
def db_session():
    with SessionLocal() as db:
        yield db
