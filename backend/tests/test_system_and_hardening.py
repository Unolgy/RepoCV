"""系统诊断、备份、重置、安全护栏与凭据脱敏测试。"""

from __future__ import annotations

import io
import zipfile
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api import folder_ingest as folder_ingest_api
from app.api import system as system_api
from app.config import config as app_config
from app.db.models import AppSetting, FactItem, ResumeVersion
from app.db.session import Base, get_db
from app.logging_config import redact_secrets
from app.main import create_app
from app.services import folder_ingestor
from app.services import llm_client as llm_mod


def test_diagnostics_and_backup_excludes_secret_key(client: TestClient) -> None:
    resp = client.get("/api/v1/system/diagnostics")
    assert resp.status_code == 200
    data = resp.json()
    assert data["db_size_bytes"] > 0
    assert data["resume_count"] >= 1
    assert data["fact_count"] >= 1
    assert "last_llm_error" in data
    assert "access_token_enabled" in data
    assert "allowed_scan_roots_count" in data

    stray_secret = app_config.vault_files_dir / ".secret_key"
    stray_secret.write_text("do-not-backup", encoding="utf-8")
    sample_asset = app_config.vault_files_dir / "sample_avatar.txt"
    sample_asset.write_text("ok", encoding="utf-8")
    try:
        backup = client.get("/api/v1/system/backup")
        assert backup.status_code == 200
        assert backup.headers["content-type"].startswith("application/zip")
        with zipfile.ZipFile(io.BytesIO(backup.content)) as zf:
            names = set(zf.namelist())
        assert "repocv.db" in names
        assert "vault_files/sample_avatar.txt" in names
        assert all(".secret_key" not in name for name in names)
    finally:
        stray_secret.unlink(missing_ok=True)
        sample_asset.unlink(missing_ok=True)


def test_reset_demo_preserves_app_setting_in_isolated_db(tmp_path: Path) -> None:
    db_file = tmp_path / "isolated.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with TestSession() as db:
        db.add(AppSetting(key="llm_provider", value_encrypted="enc_keep_me"))
        db.add(
            FactItem(
                id="fact_tmp_1",
                fact_type="project",
                title="旧事实",
                source_type="manual",
                source_ref="manual",
                source_excerpt="",
            )
        )
        db.add(
            ResumeVersion(
                id="res_tmp_1",
                title="旧演示简历",
                slug="old-demo",
                target_role="",
                target_pages=1,
                is_master=True,
                template_id="classic-blue",
                style_config_json={},
                document_json={"basics": {}, "modules": [], "style": {"template_id": "classic-blue"}},
            )
        )
        db.commit()

    isolated_app = FastAPI()
    isolated_app.include_router(system_api.router)

    def _override_get_db():
        with TestSession() as db:
            yield db

    isolated_app.dependency_overrides[get_db] = _override_get_db

    try:
        with TestClient(isolated_app) as tc:
            res = tc.post("/api/v1/system/reset-demo")
        assert res.status_code == 200
        body = res.json()
        assert body["reset"] is True
        assert body["title"] == "我的简历"

        with TestSession() as db:
            assert db.query(FactItem).count() == 0
            resumes = db.query(ResumeVersion).all()
            assert len(resumes) == 1
            assert resumes[0].id == body["resume_id"]
            assert resumes[0].is_master is True
            setting = db.query(AppSetting).filter(AppSetting.key == "llm_provider").first()
            assert setting is not None
            assert setting.value_encrypted == "enc_keep_me"
    finally:
        engine.dispose()


def test_access_token_middleware_guard(monkeypatch) -> None:
    fake_cfg = replace(app_config, access_token="unit-test-secret-token")
    monkeypatch.setattr("app.main.config", fake_cfg)
    guarded_app = create_app()

    with TestClient(guarded_app) as tc:
        assert tc.get("/api/v1/health").status_code == 200
        assert tc.get("/api/v1/system/diagnostics").status_code == 401
        assert (
            tc.get(
                "/api/v1/system/diagnostics",
                headers={"Authorization": "Bearer wrong-token"},
            ).status_code
            == 401
        )
        assert (
            tc.get(
                "/api/v1/system/diagnostics",
                headers={"Authorization": "Bearer unit-test-secret-token"},
            ).status_code
            == 200
        )
        assert (
            tc.get(
                "/api/v1/system/diagnostics",
                headers={"X-RepoCV-Access-Token": "unit-test-secret-token"},
            ).status_code
            == 200
        )
        # /api/v1/pilot/* keeps its own pairing token mechanism
        pilot_resp = tc.get("/api/v1/pilot/status")
        assert pilot_resp.status_code != 401


def test_allowed_scan_roots_whitelist(tmp_path: Path, monkeypatch) -> None:
    allowed_dir = tmp_path / "allowed"
    blocked_dir = tmp_path / "blocked"
    allowed_dir.mkdir()
    blocked_dir.mkdir()
    (allowed_dir / "note.md").write_text("# ok", encoding="utf-8")
    (blocked_dir / "secret.md").write_text("# nope", encoding="utf-8")

    monkeypatch.setattr(
        folder_ingestor,
        "config",
        SimpleNamespace(allowed_scan_roots=(allowed_dir.resolve(),)),
    )

    # Service-level check
    files = folder_ingestor.collect_files_from_path(str(allowed_dir))
    assert len(files) == 1
    try:
        folder_ingestor.collect_files_from_path(str(blocked_dir))
        raise AssertionError("Expected PermissionError for disallowed root")
    except PermissionError:
        pass

    # API-level 403 check
    app = FastAPI()
    app.include_router(folder_ingest_api.router)
    with TestClient(app) as tc:
        resp = tc.post("/api/v1/ingest/folder/scan-path", json={"folder_path": str(blocked_dir)})
        assert resp.status_code == 403


def test_redact_secrets_and_llm_error_capture(monkeypatch, db_session) -> None:
    raw = "auth failed for sk-1234567890abcdef and ghp_abcdefghij1234 and Bearer mysecrettoken123 and rcv_token123456"
    redacted = redact_secrets(raw)
    assert "1234567890abcdef" not in redacted
    assert "abcdefghij1234" not in redacted
    assert "mysecrettoken123" not in redacted
    assert "token123456" not in redacted
    assert "****" in redacted

    llm_mod.clear_last_llm_error()

    class _FakeResp:
        status_code = 401
        reason_phrase = "Unauthorized"
        text = '{"error":{"message":"Invalid API key sk-supersecret123456"}}'

        def json(self):
            return {"error": {"message": "Invalid API key sk-supersecret123456"}}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            return _FakeResp()

    monkeypatch.setattr(httpx, "Client", _FakeClient)
    client = llm_mod.LlmClient(db_session)
    client.text_cfg = {
        "base_url": "https://example.invalid/v1",
        "api_key": "sk-supersecret123456",
        "model": "demo",
    }
    out = client.chat_json("sys", "hi")
    assert out is None
    assert client.last_error
    assert "401" in client.last_error
    assert "supersecret123456" not in client.last_error
    last = llm_mod.get_last_llm_error()
    assert last is not None and last["status_code"] == 401
    assert "supersecret123456" not in last["reason"]
