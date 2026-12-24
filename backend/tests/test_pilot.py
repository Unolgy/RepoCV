"""Boss 直聘自动求职助手 API、纯 AI 话术生成与 HR 对话状态机测试。"""

from __future__ import annotations

import json
import re

from fastapi.testclient import TestClient

from app.services.llm_client import LlmClient
from app.services.pilot_service import _METRIC_RE, _natural_project_name, strip_markdown_for_boss


def test_pilot_token_and_preferences(client: TestClient) -> None:
    tok_resp = client.get("/api/v1/pilot/token")
    assert tok_resp.status_code == 200
    token = tok_resp.json()["token"]
    assert token.startswith("rcv_")

    # 错误 Token 必须返回 401
    bad = client.get("/api/v1/pilot/status", headers={"X-RepoCV-Pilot-Token": "wrong_token"})
    assert bad.status_code == 401

    # 正确 Token 放行，并返回 llm_configured 字段
    ok = client.get("/api/v1/pilot/status", headers={"X-RepoCV-Pilot-Token": token})
    assert ok.status_code == 200
    assert ok.json()["platform"] == "boss"
    assert isinstance(ok.json()["llm_configured"], bool)

    # 更新偏好
    upd = client.put(
        "/api/v1/pilot/preferences",
        json={
            "automation_level": "L3",
            "auto_greet_min_score": 70,
            "availability_text": "2026届本科，随时到岗，可实习6个月",
            "daily_greet_limit": 20,
        },
    )
    assert upd.status_code == 200
    assert upd.json()["automation_level"] == "L3"
    assert upd.json()["daily_greet_limit"] == 20

    # 重置 Token 后旧 Token 失效
    rot = client.post("/api/v1/pilot/token/rotate")
    assert rot.status_code == 200
    new_token = rot.json()["token"]
    assert new_token != token
    assert client.get("/api/v1/pilot/status", headers={"X-RepoCV-Pilot-Token": token}).status_code == 401
    assert client.get("/api/v1/pilot/status", headers={"X-RepoCV-Pilot-Token": new_token}).status_code == 200


def test_pilot_unconfigured_llm_returns_clear_error_without_templates(
    client: TestClient, monkeypatch
) -> None:
    monkeypatch.setattr(LlmClient, "is_text_configured", lambda self: False)

    status = client.get("/api/v1/pilot/status")
    assert status.status_code == 200
    assert status.json()["llm_configured"] is False

    # 1. 项目讲解话术必须返回 400 并提示配置模型
    p_resp = client.post("/api/v1/pilot/pitches/generate", json={"force_refresh": True})
    assert p_resp.status_code == 400
    assert "设置" in p_resp.json()["detail"]

    # 2. 筛选去重仍正常工作（规则初筛不依赖模型）
    batch = client.post(
        "/api/v1/pilot/jobs/evaluate-batch",
        json={
            "platform": "boss",
            "items": [
                {
                    "external_job_id": "job_outsource_1",
                    "company": "某外包公司",
                    "title": "Python后端外包",
                    "city": "杭州",
                    "salary_raw": "18-25K",
                    "hr_active_text": "刚刚活跃",
                },
                {
                    "external_job_id": "job_stale_1",
                    "company": "僵尸科技",
                    "title": "Go后端开发",
                    "city": "上海",
                    "salary_raw": "20-30K",
                    "hr_active_text": "半年前活跃",
                },
                {
                    "external_job_id": "job_good_1",
                    "company": "星辰AI",
                    "title": "AI应用与后端开发",
                    "city": "杭州",
                    "salary_raw": "20-35K",
                    "hr_name": "林女士",
                    "hr_active_text": "刚刚活跃",
                    "tags": ["Python", "FastAPI", "LangGraph", "React"],
                },
            ],
        },
    )
    assert batch.status_code == 200
    assert batch.json()["filtered_count"] == 2
    assert batch.json()["passed_count"] == 1
    good_item = next(x for x in batch.json()["items"] if x["company"] == "星辰AI")

    analyzed = client.post(
        "/api/v1/pilot/jobs/analyze",
        json={
            "platform": "boss",
            "external_job_id": "job_good_1",
            "company": "星辰AI",
            "title": "AI应用与后端开发",
            "city": "杭州",
            "salary_raw": "20-35K",
            "hr_name": "林女士",
            "hr_active_text": "刚刚活跃",
            "jd_text": "负责Python FastAPI后端与LangGraph编排，熟悉Redis与ClickHouse。",
        },
    )
    assert analyzed.status_code == 200
    job_id = analyzed.json()["id"]
    assert job_id == good_item["job_id"]

    # 3. 开场白未配模型时返回 400（不再吐出离线模板）
    opener_resp = client.post(f"/api/v1/pilot/jobs/{job_id}/opener", json={"tone": "pragmatic"})
    assert opener_resp.status_code == 400
    assert "设置" in opener_resp.json()["detail"]

    # 4. HR 消息仍做确定性风险与约面识别，但不再返回假模板气泡
    r_inv = client.post(
        "/api/v1/pilot/conversations/incoming",
        json={
            "company": "星辰AI",
            "job_title": "AI应用开发",
            "hr_name": "林女士",
            "hr_title": "招聘专员",
            "message_text": "周四下午3点腾讯会议一面方便吗？",
        },
    )
    assert r_inv.status_code == 200
    inv_data = r_inv.json()
    assert inv_data["generation_mode"] == "unconfigured"
    assert inv_data["reply_options"] == []
    assert inv_data["bubbles"] == []
    assert inv_data["auto_send_allowed"] is False
    assert inv_data["ai_error"]
    assert inv_data["intent"] == "interview_invite"
    assert inv_data["risk_level"] == "red"
    assert "周四下午3点" in inv_data["extracted_interview"]["raw_time_hint"]
    assert "腾讯会议" in inv_data["extracted_interview"]["meeting_tool"]


def test_sanitizer_and_metric_helpers() -> None:
    assert _natural_project_name("DocuLens 研发规范与接口文档智能检索助手") == "DocuLens"
    assert _natural_project_name("PulseTrace 轻量级微服务链路追踪与告警看板") == "PulseTrace"
    assert (
        strip_markdown_for_boss("我之前做过 DocuLens，在 200 条评测集上达 91%，用的是 ring buffer。")
        == "我之前做过DocuLens，在200条评测集上达91%，用的是ring buffer。"
    )
    hits = _METRIC_RE.findall("本地 4 核压测下稳定写入 18,000 spans/s，存储体积下降 65%。")
    assert "18,000 spans/s" in hits
    assert "65%" in hits


def test_pilot_pure_llm_pitches_opener_and_hr_chat(client: TestClient, monkeypatch) -> None:
    captured_prompts: list[tuple[str, str]] = []

    def fake_is_configured(self) -> bool:
        return True

    def fake_sig(self) -> str:
        return "mock-llm|v1"

    def fake_chat_json(self, system_prompt: str, user_prompt: str, *, temperature: float = 0.2):
        captured_prompts.append((system_prompt, user_prompt))
        payload = json.loads(user_prompt)
        if "project_name" in payload and "bullets" in payload:
            return {
                "pitch_15s": "我之前做过 DocuLens，主要是文档检索相关的项目。",
                "pitch_60s": "这个项目叫 DocuLens，我主要负责后端开发，平时资料检索和问答流程都跟过。",
                "deep_dive": "DocuLens 当时用双路召回和异步缓存把延迟降了下来。",
                "honest_boundary": "我平时主力用 FastAPI 和 Go，换组件上手也挺快。",
            }
        if "ask_company_question" in payload:
            return {
                "opener_text": "**林女士你好**，看到贵司在做「企业知识库检索 Agent」——我之前主导/核心参与过类似方向，方便问下团队目前更偏业务落地还是底层优化吗？"
            }
        return {
            "options": [
                {
                    "label": "随手短回版",
                    "style": "concise",
                    "content": "1. **收到**——我先对一下周四下午 3 点的时间，马上回你。",
                },
                {
                    "label": "带项目细节版",
                    "style": "project",
                    "content": "看到贵司做「企业知识库检索 Agent」，我之前也做过类似文档检索项目。",
                },
            ]
        }

    monkeypatch.setattr(LlmClient, "is_text_configured", fake_is_configured)
    monkeypatch.setattr(LlmClient, "text_model_signature", fake_sig)
    monkeypatch.setattr(LlmClient, "chat_json", fake_chat_json)

    # 1. 纯 AI 生成项目讲解话术
    pitches_resp = client.post("/api/v1/pilot/pitches/generate", json={"force_refresh": True})
    assert pitches_resp.status_code == 200
    pitches = pitches_resp.json()
    assert len(pitches) >= 1
    assert not re.search(
        r"[\u4e00-\u9fff][ \t]+[A-Za-z0-9]|[A-Za-z0-9%][ \t]+[\u4e00-\u9fff]", pitches[0]["pitch_15s"]
    )

    # 2. 创建含公司简介的岗位并生成纯 AI 开场白（验证完整简历 + 公司简介 + JD 传入）
    analyzed = client.post(
        "/api/v1/pilot/jobs/analyze",
        json={
            "platform": "boss",
            "external_job_id": "job_llm_intro_1",
            "company": "知行智能",
            "company_intro": "专注企业级知识库检索Agent与多源文档理解平台，服务中大型研发团队。",
            "title": "AI应用工程师",
            "city": "杭州",
            "salary_raw": "25-35K",
            "hr_name": "林女士",
            "hr_active_text": "刚刚活跃",
            "jd_text": "负责企业知识库检索与Agent编排，要求熟悉Python与FastAPI。",
        },
    )
    assert analyzed.status_code == 200
    job_id = analyzed.json()["id"]

    opener_resp = client.post(
        f"/api/v1/pilot/jobs/{job_id}/opener",
        json={"tone": "pragmatic", "ask_company_question": True, "force_refresh": True},
    )
    assert opener_resp.status_code == 200
    op_data = opener_resp.json()
    assert op_data["generation_mode"] == "llm"
    for bad in ("**", "「", "」", "『", "』", "——", "贵司", "主导/核心参与"):
        assert bad not in op_data["opener_text"]
    assert not re.search(
        r"[\u4e00-\u9fff][ \t]+[A-Za-z0-9]|[A-Za-z0-9%][ \t]+[\u4e00-\u9fff]", op_data["opener_text"]
    )
    opener_payload = json.loads(captured_prompts[-1][1])
    assert opener_payload["candidate_resume"]["name"]
    assert "企业级知识库检索Agent" in opener_payload["company_intro"]
    assert "Agent编排" in opener_payload["jd_text"]
    assert opener_payload["ask_company_question"] is True

    # 3. 同步投递看板并计入配额
    sync_resp = client.post(
        f"/api/v1/pilot/jobs/{job_id}/sync-application",
        json={"action_type": "greet_sent", "opener_text": op_data["opener_text"]},
    )
    assert sync_resp.status_code == 200
    assert sync_resp.json()["quota"]["today_greeted"] >= 1

    # 4. 多轮 HR 对话 + 红灯门禁校验
    r1 = client.post(
        "/api/v1/pilot/conversations/incoming",
        json={
            "company": "知行智能",
            "company_intro": "专注企业级知识库检索Agent与多源文档理解平台。",
            "job_title": "AI应用工程师",
            "jd_text": "负责企业知识库检索与Agent编排。",
            "hr_name": "周总监",
            "hr_title": "技术总监",
            "message_text": "你之前做的检索系统首字延迟大概多少？",
        },
    )
    assert r1.status_code == 200
    assert r1.json()["generation_mode"] == "llm"
    assert r1.json()["persona"] == "tech_lead"
    cleaned_r1 = r1.json()["reply_options"][0]["content"]
    assert not cleaned_r1.startswith("1.")
    for bad in ("**", "「", "」", "『", "』", "——", "贵司", "主导/核心参与"):
        assert bad not in cleaned_r1
    assert not re.search(
        r"[\u4e00-\u9fff][ \t]+[A-Za-z0-9]|[A-Za-z0-9%][ \t]+[\u4e00-\u9fff]", cleaned_r1
    )
    conv_id = r1.json()["conversation"]["id"]

    # 第二轮：红灯约面 + 历史上下文透传 + 完整简历注入
    r2 = client.post(
        "/api/v1/pilot/conversations/incoming",
        json={
            "conversation_id": conv_id,
            "message_text": "周四下午3点腾讯会议一面方便吗？",
        },
    )
    assert r2.status_code == 200
    r2_data = r2.json()
    assert r2_data["generation_mode"] == "llm"
    assert r2_data["risk_level"] == "red"
    assert r2_data["conversation"]["paused_for_human"] is True
    assert r2_data["auto_send_allowed"] is False
    assert "周四下午3点" in r2_data["extracted_interview"]["raw_time_hint"]

    hr_r2_payload = json.loads(captured_prompts[-1][1])
    assert hr_r2_payload["candidate_resume"]["name"]
    assert any("首字延迟" in h["content"] for h in hr_r2_payload["recent_history"])
    assert "企业级知识库检索Agent" in hr_r2_payload["company_intro"]
    assert "Agent编排" in hr_r2_payload["jd_text"]
    assert hr_r2_payload["ungrounded_skills"] == []

    # 第三轮：未记录技能强停手
    r3 = client.post(
        "/api/v1/pilot/conversations/incoming",
        json={
            "company": "链上实验室",
            "job_title": "全栈开发",
            "hr_name": "李先生",
            "hr_title": "HRBP",
            "message_text": "请问你之前做过Solidity和Flutter吗？",
        },
    )
    assert r3.status_code == 200
    assert r3.json()["risk_level"] == "red"
    assert r3.json()["conversation"]["paused_for_human"] is True
    assert "Solidity" in r3.json()["ungrounded_terms"]
