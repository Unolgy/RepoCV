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


def test_custom_templates_crud(client: TestClient) -> None:
    created = client.post(
        "/api/v1/templates/custom",
        json={
            "name": "测试自定义蓝",
            "style_config": {"template_id": "classic-blue", "accent_color": "#0d7a72"},
        },
    )
    assert created.status_code == 201
    item = created.json()
    assert item["name"] == "测试自定义蓝"
    assert item["style_config"]["accent_color"] == "#0d7a72"

    listing = client.get("/api/v1/templates/custom")
    assert listing.status_code == 200
    assert any(x["id"] == item["id"] for x in listing.json())

    deleted = client.delete(f"/api/v1/templates/custom/{item['id']}")
    assert deleted.status_code == 204
    listing_after = client.get("/api/v1/templates/custom")
    assert all(x["id"] != item["id"] for x in listing_after.json())


def test_pdf_export_previews_custom_name_and_query_token(client: TestClient, monkeypatch) -> None:
    resp = client.post(
        "/api/v1/resumes/res_one_page_ai/export/pdf-report?allow_unconfirmed=true&download_name=测试投递版&include_previews=true"
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "download_name=" in data["download_url"]
    assert len(data["preview_urls"]) >= 1
    preview_url = data["preview_urls"][0]
    png_resp = client.get(preview_url)
    assert png_resp.status_code == 200
    assert png_resp.headers["content-type"].startswith("image/png")

    # 开启 access_token 时支持 ?access_token= 读取导出预览图
    fake_cfg = replace(app_config, access_token="preview-query-secret")
    monkeypatch.setattr("app.main.config", fake_cfg)
    guarded = create_app()
    with TestClient(guarded) as tc:
        assert tc.get(preview_url).status_code == 401
        assert tc.get(f"{preview_url}?access_token=wrong").status_code == 401
        assert tc.get(f"{preview_url}?access_token=preview-query-secret").status_code == 200


def test_system_maintenance_cleans_exports(client: TestClient) -> None:
    dummy = app_config.exports_dir / "temp_cleanup_check.png"
    dummy.write_bytes(b"png-bytes")
    assert dummy.is_file()

    res = client.post(
        "/api/v1/system/maintenance",
        json={"clean_exports": True, "checkpoint_wal": True},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["removed_exports_count"] >= 1
    assert body["freed_bytes"] >= 9
    assert not dummy.exists()
    assert body["diagnostics"]["exports_count"] == 0


def test_system_restore_validation_and_isolated_roundtrip(tmp_path: Path, monkeypatch) -> None:
    import sqlite3

    # 1. 构造隔离目标目录与库
    target_dir = tmp_path / "restore_target"
    target_dir.mkdir()
    target_db = target_dir / "repocv.db"
    target_vault = target_dir / "vault_files"
    target_vault.mkdir()
    target_exports = target_dir / "exports"
    target_exports.mkdir()

    fake_engine = create_engine(
        f"sqlite:///{target_db.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(fake_engine)
    TestSession = sessionmaker(bind=fake_engine, autoflush=False, autocommit=False)

    fake_cfg = replace(
        app_config,
        data_dir=target_dir,
        db_path=target_db,
        vault_files_dir=target_vault,
        exports_dir=target_exports,
    )
    monkeypatch.setattr(system_api, "config", fake_cfg)
    monkeypatch.setattr(system_api, "engine", fake_engine)

    # 2. 构造合法备份 zip（包含 1 份简历和 1 个附件）
    src_db = tmp_path / "src.db"
    src_engine = create_engine(f"sqlite:///{src_db.as_posix()}")
    Base.metadata.create_all(src_engine)
    SrcSession = sessionmaker(bind=src_engine)
    with SrcSession() as sdb:
        sdb.add(
            ResumeVersion(
                id="res_restored_1",
                title="恢复后简历",
                slug="restored-1",
                target_role="",
                target_pages=1,
                is_master=True,
                template_id="classic-blue",
                style_config_json={},
                document_json={"basics": {}, "modules": [], "style": {"template_id": "classic-blue"}},
            )
        )
        sdb.commit()
    src_engine.dispose()

    valid_buf = io.BytesIO()
    with zipfile.ZipFile(valid_buf, "w") as zf:
        zf.write(src_db, arcname="repocv.db")
        zf.writestr("vault_files/avatar.txt", "avatar-ok")
    valid_bytes = valid_buf.getvalue()

    # 3. 构造越界路径 zip 和假 SQLite zip
    traversal_buf = io.BytesIO()
    with zipfile.ZipFile(traversal_buf, "w") as zf:
        zf.write(src_db, arcname="repocv.db")
        zf.writestr("../evil.txt", "boom")

    bad_db_buf = io.BytesIO()
    with zipfile.ZipFile(bad_db_buf, "w") as zf:
        zf.writestr("repocv.db", b"not-a-sqlite-file-at-all")

    iso_app = FastAPI()
    iso_app.include_router(system_api.router)

    def _override_db():
        with TestSession() as db:
            yield db

    iso_app.dependency_overrides[get_db] = _override_db

    try:
        with TestClient(iso_app) as tc:
            r_bad_path = tc.post(
                "/api/v1/system/restore",
                files={"file": ("bad.zip", traversal_buf.getvalue(), "application/zip")},
            )
            assert r_bad_path.status_code == 400

            r_bad_db = tc.post(
                "/api/v1/system/restore",
                files={"file": ("bad_db.zip", bad_db_buf.getvalue(), "application/zip")},
            )
            assert r_bad_db.status_code == 400

            r_ok = tc.post(
                "/api/v1/system/restore",
                files={"file": ("ok.zip", valid_bytes, "application/zip")},
            )
            assert r_ok.status_code == 200
            body = r_ok.json()
            assert body["restored"] is True
            assert body["resume_count"] == 1
            assert body["vault_files_count"] == 1

        assert (target_vault / "avatar.txt").read_text(encoding="utf-8") == "avatar-ok"
        conn = sqlite3.connect(str(target_db))
        try:
            row = conn.execute("SELECT title FROM resume_versions WHERE id='res_restored_1'").fetchone()
            assert row is not None and row[0] == "恢复后简历"
        finally:
            conn.close()
    finally:
        fake_engine.dispose()


def test_git_inventory_respects_allowed_scan_roots(tmp_path: Path, monkeypatch) -> None:
    from app.api import git_ingest as git_ingest_api
    from app.services import git_scanner

    allowed_dir = tmp_path / "allowed_repos"
    blocked_dir = tmp_path / "blocked_repos"
    allowed_dir.mkdir()
    blocked_dir.mkdir()

    monkeypatch.setattr(
        git_scanner,
        "config",
        replace(app_config, allowed_scan_roots=(allowed_dir.resolve(),)),
    )

    app = FastAPI()
    app.include_router(git_ingest_api.router)
    with TestClient(app) as tc:
        r_blocked = tc.post(
            "/api/v1/ingest/git/inventory",
            json={"provider": "local", "target": str(blocked_dir)},
        )
        assert r_blocked.status_code == 403

        r_allowed = tc.post(
            "/api/v1/ingest/git/inventory",
            json={"provider": "local", "target": str(allowed_dir)},
        )
        assert r_allowed.status_code != 403


def test_pilot_scorer_exports_compatibility() -> None:
    from app.services import pilot_scorer, pilot_service

    for symbol in (
        "_compute_dedup_key",
        "_check_l1_filters",
        "_tier_from_score",
        "evaluate_job_cards_batch",
        "analyze_job_deep",
    ):
        assert hasattr(pilot_scorer, symbol)
        assert hasattr(pilot_service, symbol)


def test_pilot_dialogue_exports_and_dockerfile_hardening() -> None:
    from app.services import pilot_dialogue, pilot_service

    for symbol in (
        "LlmNotConfiguredError",
        "LlmGenerationError",
        "get_or_create_preferences",
        "compute_quota_status",
        "_build_resume_context",
        "_select_top_pitches",
        "_select_best_pitch",
        "_short_company_focus",
        "_relevant_verified_facts",
        "generate_job_opener",
        "_classify_hr_message",
        "handle_incoming_hr_message",
        "record_sent_reply",
    ):
        assert hasattr(pilot_dialogue, symbol)
        assert getattr(pilot_service, symbol) is getattr(pilot_dialogue, symbol)

    dockerfile = (app_config.project_root / "Dockerfile").read_text(encoding="utf-8")
    assert "HEALTHCHECK" in dockerfile
    assert "PLAYWRIGHT_BROWSERS_PATH=/ms-playwright" in dockerfile
    assert "USER repocv" in dockerfile


def test_frozen_config_uses_meipass_and_localappdata(monkeypatch, tmp_path: Path) -> None:
    import sys
    from app import config as cfg_mod

    meipass = tmp_path / "meipass"
    local_app = tmp_path / "local_app"
    meipass.mkdir()
    local_app.mkdir()

    monkeypatch.delenv("REPOCV_RESOURCE_DIR", raising=False)
    monkeypatch.delenv("REPOCV_DATA_DIR", raising=False)
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(meipass), raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(local_app))

    frozen_cfg = cfg_mod.load_config()
    assert frozen_cfg.project_root == meipass.resolve()
    assert frozen_cfg.templates_dir == meipass.resolve() / "shared" / "templates"
    if sys.platform == "win32":
        assert frozen_cfg.data_dir == local_app.resolve() / "RepoCV" / "data"
    assert frozen_cfg.data_dir.is_dir()


def test_sample_document_and_create_modes(client: TestClient) -> None:
    # 1. 标准示例文档接口：含完整示例内容且不含悬空 fact_refs
    sample_resp = client.get("/api/v1/resumes/sample-document")
    assert sample_resp.status_code == 200
    sample = sample_resp.json()
    assert sample["basics"]["name"] == "周屿安"
    assert sample["basics"]["fact_refs"] == []
    titles = [m["title"] for m in sample["modules"]]
    assert "教育背景" in titles and "核心项目经历" in titles
    for mod in sample["modules"]:
        assert mod["fact_refs"] == []
        for it in mod["items"]:
            assert it["fact_refs"] == []
            for b in it["bullets"]:
                assert b["fact_refs"] == []

    # 2. 纯空白新建：不包含默认他人资料，且保存样式时不覆盖已有 profile.basics
    blank_resp = client.post(
        "/api/v1/resumes",
        json={"title": "纯空白测试", "template_id": "minimal-ats"},
    )
    assert blank_resp.status_code == 201
    blank = blank_resp.json()
    assert blank["document_json"]["basics"]["name"] == ""
    assert blank["document_json"]["modules"] == []

    save_blank = client.put(
        f"/api/v1/resumes/{blank['id']}",
        json={"document_json": blank["document_json"]},
    )
    assert save_blank.status_code == 200
    facts_after = client.get("/api/v1/facts").json()
    prof = next(f for f in facts_after if f["canonical_key"] == "profile.basics")
    assert prof["content_json"]["name"] == "周屿安"

    # 3. 预填标准示例 + 保留所选模板
    sample_ver_resp = client.post(
        "/api/v1/resumes",
        json={
            "title": "示例青绿版",
            "template_id": "fresh-teal",
            "use_sample": True,
        },
    )
    assert sample_ver_resp.status_code == 201
    sample_ver = sample_ver_resp.json()
    assert sample_ver["template_id"] == "fresh-teal"
    assert sample_ver["document_json"]["style"]["template_id"] == "fresh-teal"
    assert sample_ver["document_json"]["basics"]["name"] == "周屿安"
    assert len(sample_ver["document_json"]["modules"]) >= 4

    # 4. 按勾选资料组装：仅包含所选的 profile / education / project
    vault_ver_resp = client.post(
        "/api/v1/resumes",
        json={
            "title": "自选资料版",
            "template_id": "classic-blue",
            "fact_ids": ["fact_profile_01", "fact_edu_transcript", "fact_git_pulsetrace"],
        },
    )
    assert vault_ver_resp.status_code == 201
    vault_ver = vault_ver_resp.json()
    vdoc = vault_ver["document_json"]
    assert vdoc["basics"]["name"] == "周屿安"
    assert "fact_profile_01" in vdoc["basics"]["fact_refs"]
    mod_types = [m["type"] for m in vdoc["modules"]]
    assert mod_types == ["education", "projects"]
    assert vdoc["modules"][1]["items"][0]["fact_refs"] == ["fact_git_pulsetrace"]
