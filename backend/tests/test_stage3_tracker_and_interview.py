"""阶段 3 自动化测试：投递追踪看板 CRUD/自动匹配分 与 AI 互动模拟面试多轮评分/报告。"""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient


def _first_resume_id(client: TestClient) -> str:
    resp = client.get("/api/v1/resumes")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) >= 1
    return items[0]["id"]


def test_job_application_tracker_crud_and_stats(client: TestClient) -> None:
    resume_id = _first_resume_id(client)

    # 创建两条投递记录（带 JD 的自动计算匹配分）
    create_1 = client.post(
        "/api/v1/applications",
        json={
            "company": "测试科技A",
            "role": "AI 应用后端工程师",
            "city": "北京",
            "salary_range": "25k-40k",
            "resume_id": resume_id,
            "jd_text": "熟悉 Python、FastAPI、PostgreSQL、Redis、Docker，有 RAG 或 Agent 检索增强实战经验优先。",
            "status": "applied",
            "notes": "官网内推",
        },
    )
    assert create_1.status_code == 201
    app1 = create_1.json()
    assert app1["company"] == "测试科技A"
    assert app1["resume_id"] == resume_id
    assert app1["resume_title_snapshot"]
    assert isinstance(app1["match_score"], int)
    assert 0 <= app1["match_score"] <= 100

    create_2 = client.post(
        "/api/v1/applications",
        json={
            "company": "测试科技B",
            "role": "全栈研发工程师",
            "status": "wishlist",
        },
    )
    assert create_2.status_code == 201
    app2 = create_2.json()
    assert app2["match_score"] is None

    # 更新状态到一面并检查统计漏斗
    patch_1 = client.patch(
        f"/api/v1/applications/{app1['id']}",
        json={"status": "interview_1", "next_interview_at": "周四 15:00"},
    )
    assert patch_1.status_code == 200
    assert patch_1.json()["status"] == "interview_1"

    patch_2 = client.patch(f"/api/v1/applications/{app2['id']}", json={"status": "offer"})
    assert patch_2.status_code == 200

    listed = client.get("/api/v1/applications")
    assert listed.status_code == 200
    body = listed.json()
    assert body["stats"]["total"] >= 2
    assert body["stats"]["offer_count"] >= 1
    assert body["stats"]["by_status"]["interview_1"] >= 1
    assert body["stats"]["interview_rate"] > 0

    # 按状态筛选仍然保留全局统计
    filtered = client.get("/api/v1/applications", params={"status": "interviewing"})
    assert filtered.status_code == 200
    f_body = filtered.json()
    assert all(it["status"] in {"interview_1", "interview_2", "hr"} for it in f_body["items"])
    assert f_body["stats"]["total"] == body["stats"]["total"]

    # 删除清理
    assert client.delete(f"/api/v1/applications/{app1['id']}").status_code == 200
    assert client.delete(f"/api/v1/applications/{app2['id']}").status_code == 200


def test_mock_interview_offline_flow_and_early_finish(client: TestClient) -> None:
    resume_id = _first_resume_id(client)

    start_resp = client.post(
        f"/api/v1/career/resumes/{resume_id}/mock-interview/start",
        json={
            "company": "示例大厂",
            "target_role": "后端与 AI 应用开发",
            "jd_text": "负责 Python FastAPI 接口开发与向量检索优化，关注高并发与超时降级。",
            "difficulty": "hard",
            "max_rounds": 3,
        },
    )
    assert start_resp.status_code == 201
    session = start_resp.json()
    session_id = session["id"]
    assert session["status"] == "in_progress"
    assert session["current_round"] == 1
    assert len(session["messages"]) == 1
    assert session["messages"][0]["role"] == "interviewer"

    # 提交第 1 轮高质量回答
    ans_resp = client.post(
        f"/api/v1/career/mock-interview/{session_id}/answer",
        json={
            "answer": (
                "背景是当时高并发查询经常超时。首先我用 FastAPI 异步接口配合 Redis 缓存热点数据，"
                "对比了全量实时计算后在延迟和一致性之间做了权衡；其次补充了超时降级和异常重试。"
                "结果 P99 延迟降低了 45%，稳定性明显提升。"
            )
        },
    )
    assert ans_resp.status_code == 200
    after_r1 = ans_resp.json()
    assert after_r1["current_round"] == 2
    assert after_r1["status"] == "in_progress"
    cand_msg = next(m for m in after_r1["messages"] if m["role"] == "candidate")
    ev = cand_msg["evaluation"]
    assert ev is not None
    assert 0 <= ev["tech_depth"] <= 100
    assert 0 <= ev["structure"] <= 100
    assert 0 <= ev["evidence_match"] <= 100
    assert ev["overall"] >= 65
    assert len(ev["strengths"]) >= 1
    assert len(ev["improved_answer"]) >= 20
    # 下一轮追问已生成
    assert after_r1["messages"][-1]["role"] == "interviewer"
    assert after_r1["messages"][-1]["round"] == 2

    # 提前结束并生成报告
    finish_resp = client.post(f"/api/v1/career/mock-interview/{session_id}/finish")
    assert finish_resp.status_code == 200
    finished = finish_resp.json()
    assert finished["status"] == "completed"
    report = finished["report"]
    assert report is not None
    assert report["answered_rounds"] == 1
    assert report["overall_score"] == ev["overall"]
    assert report["verdict"]

    # 历史列表可查到并删除
    hist = client.get("/api/v1/career/mock-interview", params={"resume_id": resume_id})
    assert hist.status_code == 200
    assert any(s["id"] == session_id for s in hist.json())
    assert client.delete(f"/api/v1/career/mock-interview/{session_id}").status_code == 200


def test_mock_interview_with_mocked_llm(client: TestClient, monkeypatch: Any) -> None:
    from app.services import mock_interview_service

    class FakeLlm:
        def __init__(self, _db: Any) -> None:
            pass

        def is_text_configured(self) -> bool:
            return True

        def chat_json(self, _sys: str, _user: str, *, temperature: float = 0.2) -> dict[str, Any]:
            if "开场问题" in _user:
                return {
                    "greeting": "你好，欢迎参加模拟面试。",
                    "question": "请重点拆解你在 **核心项目** 中如何设计缓存一致性？",
                }
            return {
                "evaluation": {
                    "tech_depth": 88,
                    "structure": 84,
                    "evidence_match": 86,
                    "overall": 86,
                    "strengths": ["准确说明了缓存失效策略"],
                    "gaps": ["可补充缓存击穿下的互斥锁细节"],
                    "improved_answer": "先更新数据库再删缓存，并对热点 Key 增加 **逻辑过期** 与异步回源。",
                    "follow_up_hint": "下轮追问分布式锁。",
                },
                "next_question": "",
            }

    monkeypatch.setattr(mock_interview_service, "LlmClient", FakeLlm)
    resume_id = _first_resume_id(client)
    start = client.post(
        f"/api/v1/career/resumes/{resume_id}/mock-interview/start",
        json={"target_role": "服务端研发", "max_rounds": 2},
    )
    assert start.status_code == 201
    sid = start.json()["id"]
    assert "缓存一致性" in start.json()["messages"][0]["content"]

    r1 = client.post(
        f"/api/v1/career/mock-interview/{sid}/answer",
        json={"answer": "我采用了先更新数据库再删除缓存，配合延迟双删降低脏读窗口。"},
    )
    assert r1.status_code == 200
    ev = next(m for m in r1.json()["messages"] if m["role"] == "candidate")["evaluation"]
    assert ev["overall"] == 86
    assert "缓存失效策略" in ev["strengths"][0]

    # 最后一轮自动结项生成报告
    r2 = client.post(
        f"/api/v1/career/mock-interview/{sid}/answer",
        json={"answer": "通过互斥锁和逻辑过期防止热点 Key 击穿，线上无雪崩。"},
    )
    assert r2.status_code == 200
    assert r2.json()["status"] == "completed"
    assert r2.json()["report"]["answered_rounds"] == 2
    assert r2.json()["report"]["overall_score"] == 86

    client.delete(f"/api/v1/career/mock-interview/{sid}")
