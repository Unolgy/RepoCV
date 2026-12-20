"""设置页连通性测试端点验证。"""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_test_connection_unconfigured_returns_friendly_failure(client: TestClient) -> None:
    # 未配置视觉模型 Base URL 时应返回 ok=False 且给出清晰提示，不抛 500
    resp = client.post("/api/v1/settings/test-connection", json={"section": "llm_vision"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is False
    assert body["section"] == "llm_vision"
    assert len(body["message"]) > 0

    gh = client.post("/api/v1/settings/test-connection", json={"section": "git_github"})
    assert gh.status_code == 200
    assert gh.json()["section"] == "git_github"
