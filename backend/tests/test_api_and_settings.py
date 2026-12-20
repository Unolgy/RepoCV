"""多版本简历 CRUD、快照回滚、防幻觉导出拦截、智能一页与加密配置脱敏测试。"""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_resume_fork_snapshot_and_json_roundtrip(client: TestClient) -> None:
    res_list = client.get("/api/v1/resumes").json()
    assert len(res_list) >= 2

    fork = client.post(
        "/api/v1/resumes/res_one_page_ai/fork",
        json={"title": "某厂后端定制一页版", "target_role": "Go 后端工程师", "target_pages": 1},
    )
    assert fork.status_code == 201
    fork_id = fork.json()["id"]

    snap = client.post(
        f"/api/v1/resumes/{fork_id}/snapshots",
        json={"label": "初稿节点"},
    )
    assert snap.status_code == 201
    snap_id = snap.json()["id"]

    # 修改姓名后验证回滚快照生效
    doc = fork.json()["document_json"]
    doc["basics"]["name"] = "临时改动"
    upd = client.put(f"/api/v1/resumes/{fork_id}", json={"document_json": doc})
    assert upd.status_code == 200
    assert upd.json()["document_json"]["basics"]["name"] == "临时改动"

    restored = client.post(f"/api/v1/resumes/{fork_id}/snapshots/{snap_id}/restore")
    assert restored.status_code == 200
    assert restored.json()["document_json"]["basics"]["name"] == "陈知行"

    # JSON 导出与导入
    exported = client.get(f"/api/v1/resumes/{fork_id}/export/json")
    assert exported.status_code == 200
    imported = client.post("/api/v1/resumes/import/json", json=exported.json())
    assert imported.status_code == 201
    imp_id = imported.json()["id"]

    assert client.delete(f"/api/v1/resumes/{fork_id}").status_code == 204
    assert client.delete(f"/api/v1/resumes/{imp_id}").status_code == 204


def test_pdf_export_blocks_unconfirmed_and_allows_override(client: TestClient) -> None:
    # 母版含 【待确认】 占位符，默认导出必须 409 拦截
    blocked = client.post("/api/v1/resumes/res_master_full/export/pdf-report?allow_unconfirmed=false")
    assert blocked.status_code == 409
    assert blocked.json()["unconfirmed_count"] >= 1

    # 显式放行后可正常导出并返回验页报告
    allowed = client.post("/api/v1/resumes/res_master_full/export/pdf-report?allow_unconfirmed=true")
    assert allowed.status_code == 200
    body = allowed.json()
    assert body["unconfirmed_override"] is True
    assert body["verify"]["total_text_chars"] > 200


def test_smart_one_page_respects_font_floor(client: TestClient) -> None:
    resp = client.post(
        "/api/v1/resumes/res_one_page_ai/smart-one-page/plan",
        json={"content_height_mm": 340.0, "target_pages": 1},
    )
    assert resp.status_code == 200
    plan = resp.json()
    assert plan["overflow_mm"] == 43.0
    assert plan["recommended_style"]["font_size_pt"] >= 8.2
    assert plan["estimated_saved_mm"] > 0
    assert len(plan["adjustments"]) > 0


def test_settings_encrypts_and_masks_secrets(client: TestClient) -> None:
    secret_key = "sk-test-super-secret-value-9876"
    save = client.put(
        "/api/v1/settings/llm_text",
        json={
            "provider_name": "DeepSeek",
            "base_url": "https://api.deepseek.com/v1",
            "model": "deepseek-chat",
            "api_key": secret_key,
            "timeout_seconds": 45,
        },
    )
    assert save.status_code == 200
    resp_text = save.text
    assert secret_key not in resp_text
    assert save.json()["llm_text"]["has_api_key"] is True
    assert save.json()["llm_text"]["api_key_masked"].endswith("9876")
    assert "****" in save.json()["llm_text"]["api_key_masked"]

    # 再次以脱敏值保存不应覆盖真实密钥
    save_again = client.put(
        "/api/v1/settings/llm_text",
        json={
            "provider_name": "DeepSeek",
            "base_url": "https://api.deepseek.com/v1",
            "model": "deepseek-reasoner",
            "api_key": save.json()["llm_text"]["api_key_masked"],
            "timeout_seconds": 60,
        },
    )
    assert save_again.status_code == 200
    assert save_again.json()["llm_text"]["api_key_masked"].endswith("9876")
    assert save_again.json()["llm_text"]["model"] == "deepseek-reasoner"
