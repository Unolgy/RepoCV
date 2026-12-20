"""设置页连通性测试、可用模型自动检测与 SQLite 持久化验证。"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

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


def test_detect_models_openai_ollama_and_db_persistence(client: TestClient) -> None:
    # 1. 保存文本模型到 SQLite 加密表并确认再次读取保持脱敏回显
    save_resp = client.put(
        "/api/v1/settings/llm_text",
        json={
            "provider_name": "DeepSeek",
            "base_url": "https://api.deepseek.com/v1",
            "model": "deepseek-chat",
            "api_key": "sk-test-secret-123456",
        },
    )
    assert save_resp.status_code == 200
    saved = save_resp.json()["llm_text"]
    assert saved["has_api_key"] is True
    assert "3456" in saved["api_key_masked"]
    assert "secret-123456" not in saved["api_key_masked"]

    # 2. Mock OpenAI /models（携带脱敏占位应自动回退使用数据库保存的真实密钥）
    fake_openai = MagicMock()
    fake_openai.status_code = 200
    fake_openai.json.return_value = {
        "data": [{"id": "deepseek-reasoner"}, {"id": "deepseek-chat"}]
    }
    mock_client_inst = MagicMock()
    mock_client_inst.__enter__.return_value = mock_client_inst
    mock_client_inst.get.return_value = fake_openai

    with patch("app.services.llm_client.httpx.Client", return_value=mock_client_inst):
        det = client.post(
            "/api/v1/settings/detect-models",
            json={
                "section": "llm_text",
                "base_url": "https://api.deepseek.com/v1",
                "api_key": saved["api_key_masked"],
                "model": "deepseek-chat",
            },
        )
    assert det.status_code == 200
    d_body = det.json()
    assert d_body["ok"] is True
    assert d_body["current_model_found"] is True
    assert set(d_body["models"]) == {"deepseek-chat", "deepseek-reasoner"}
    # 校验确实回退使用了数据库解密后的明文密钥
    called_headers = mock_client_inst.get.call_args.kwargs["headers"]
    assert called_headers["Authorization"] == "Bearer sk-test-secret-123456"

    # 3. 视觉模型优先排序验证
    fake_vision = MagicMock()
    fake_vision.status_code = 200
    fake_vision.json.return_value = {
        "data": [{"id": "qwen-plus"}, {"id": "qwen-vl-max"}, {"id": "text-embedding-v3"}]
    }
    mock_vis_inst = MagicMock()
    mock_vis_inst.__enter__.return_value = mock_vis_inst
    mock_vis_inst.get.return_value = fake_vision

    with patch("app.services.llm_client.httpx.Client", return_value=mock_vis_inst):
        vdet = client.post(
            "/api/v1/settings/detect-models",
            json={
                "section": "llm_vision",
                "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
                "api_key": "sk-vis-key-9999",
                "model": "qwen-missing",
            },
        )
    assert vdet.status_code == 200
    vb = vdet.json()
    assert vb["ok"] is True
    assert vb["models"][0] == "qwen-vl-max"
    assert vb["current_model_found"] is False

    # 4. 本地 Ollama /models 404 时兜底探测 /api/tags
    resp_404 = MagicMock(status_code=404)
    resp_tags = MagicMock(status_code=200)
    resp_tags.json.return_value = {"models": [{"name": "qwen2.5:7b"}, {"name": "llava:latest"}]}
    mock_ollama = MagicMock()
    mock_ollama.__enter__.return_value = mock_ollama
    mock_ollama.get.side_effect = [resp_404, resp_tags]

    with patch("app.services.llm_client.httpx.Client", return_value=mock_ollama):
        odet = client.post(
            "/api/v1/settings/detect-models",
            json={
                "section": "llm_text",
                "base_url": "http://127.0.0.1:11434/v1",
                "model": "qwen2.5:7b",
            },
        )
    assert odet.status_code == 200
    ob = odet.json()
    assert ob["ok"] is True
    assert ob["current_model_found"] is True
    assert "qwen2.5:7b" in ob["models"]
    assert "llava:latest" in ob["models"]
