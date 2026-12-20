"""求职闭环与简历助手测试：JD 匹配/ATS 四维评分、定向 1/2 页派生、HR 开场白、面试题库、行内改写、L2 Diff 与流式 SSE。"""

from __future__ import annotations

from fastapi.testclient import TestClient

SAMPLE_JD = """
招聘岗位：后端与全栈开发 / AI 应用工程师
岗位职责：
1. 负责研发文档智能检索与流式问答后端开发，熟悉 Python、FastAPI、LangGraph。
2. 负责日志观测与链路追踪系统性能调优，熟悉 Go、ClickHouse、Redis 与 Docker 部署。
3. 加分项：熟悉 Kubernetes、gRPC、React 19 与 Playwright 自动化验收经验。
"""


def test_jd_match_and_tailor_one_and_two_pages(client: TestClient) -> None:
    match_resp = client.post(
        "/api/v1/career/resumes/res_one_page_ai/jd-match",
        json={"jd_text": SAMPLE_JD, "target_role": "AI 应用后端工程师"},
    )
    assert match_resp.status_code == 200
    report = match_resp.json()
    assert 0 <= report["overall_score"] <= 100
    dims = report["dimensions"]
    assert set(dims.keys()) == {
        "keyword_coverage",
        "quantification_ratio",
        "layout_norm",
        "role_relevance",
        "overall",
    }
    assert "FastAPI" in report["matched_keywords"]
    assert "ClickHouse" in report["matched_keywords"]
    assert any(k in report["missing_keywords"] for k in ("Kubernetes", "gRPC"))
    assert len(report["top_projects"]) >= 1
    assert report["artifact_id"]

    # 派生 1 页定向版
    tailor_1 = client.post(
        "/api/v1/career/resumes/res_master_full/tailor",
        json={
            "jd_text": SAMPLE_JD,
            "target_role": "AI 应用后端工程师",
            "target_pages": 1,
            "title": "测试-JD定制一页版",
            "create_new_version": True,
        },
    )
    assert tailor_1.status_code == 200
    t1 = tailor_1.json()
    assert t1["target_pages"] == 1
    assert len(t1["reordered_projects"]) <= 2

    # 派生 2 页完整版
    tailor_2 = client.post(
        "/api/v1/career/resumes/res_one_page_ai/tailor",
        json={
            "jd_text": SAMPLE_JD,
            "target_role": "后端 / AI 平台工程师",
            "target_pages": 2,
            "title": "测试-JD定制两页版",
            "create_new_version": True,
        },
    )
    assert tailor_2.status_code == 200
    assert tailor_2.json()["target_pages"] == 2

    # 清理派生测试版本
    client.delete(f"/api/v1/resumes/{t1['resume_id']}")
    client.delete(f"/api/v1/resumes/{tailor_2.json()['resume_id']}")


def test_hr_opener_and_interview_prep(client: TestClient) -> None:
    for style in ("bigtech", "startup"):
        r = client.post(
            "/api/v1/career/resumes/res_one_page_ai/hr-opener",
            json={"jd_text": SAMPLE_JD, "company_style": style, "channel": "boss"},
        )
        assert r.status_code == 200
        body = r.json()
        assert 60 <= body["char_count"] <= 170
        assert body["company_style"] == style
        assert body["self_intro_backup"]

    iv = client.post(
        "/api/v1/career/resumes/res_one_page_ai/interview-prep",
        json={},
    )
    assert iv.status_code == 200
    groups = iv.json()["groups"]
    assert len(groups) >= 2
    for grp in groups:
        assert len(grp["questions"]) == 3
        for q in grp["questions"]:
            assert q["question"]
            assert q["answer_framework"]

    arts = client.get("/api/v1/career/resumes/res_one_page_ai/artifacts")
    assert arts.status_code == 200
    assert len(arts.json()) >= 3


def test_copilot_rewrite_l2_diff_and_sse_stream(client: TestClient) -> None:
    # 测试 4 种行内改写模式及反 AI 味净化
    for mode in ("polish", "compress", "stronger_verb", "star"):
        rw = client.post(
            "/api/v1/copilot/rewrite-bullet",
            json={
                "text": "参与了通过闭环护栏赋能业务底座，并且成功地实现了相关的检索流程，在 retriever.py 中调用 rank_docs()。",
                "mode": mode,
            },
        )
        assert rw.status_code == 200
        body = rw.json()
        assert "闭环" not in body["rewritten_text"]
        assert "护栏" not in body["rewritten_text"]
        assert "赋能" not in body["rewritten_text"]
        assert "retriever.py" not in body["rewritten_text"]
        assert body["slop_fixed_count"] >= 3

    # L2 压行 Diff
    l2 = client.post("/api/v1/copilot/resumes/res_one_page_ai/l2-trim-diffs")
    assert l2.status_code == 200
    assert isinstance(l2.json()["diffs"], list)

    # 简历助手 POST SSE 流式对话
    with client.stream(
        "POST",
        "/api/v1/copilot/chat/stream",
        json={"resume_id": "res_one_page_ai", "message": "帮我检查当前简历如何压缩为一页"},
    ) as resp:
        assert resp.status_code == 200
        full_text = "".join(resp.iter_text())
    assert "event: evidence_citation" in full_text
    assert "event: token" in full_text
    assert "event: done" in full_text


def test_copilot_reads_local_repo_and_writes_to_resume(client: TestClient, tmp_path) -> None:
    import subprocess

    repo_dir = tmp_path / "MiniAgentDemo"
    (repo_dir / "src").mkdir(parents=True)
    (repo_dir / "README.md").write_text(
        "# MiniAgentDemo\n基于 FastAPI 与 Redis 的轻量任务调度与检索服务。\n",
        encoding="utf-8",
    )
    (repo_dir / "package.json").write_text(
        '{"name": "mini-agent-demo", "dependencies": {"react": "^19.0.0", "vite": "^6.0.0"}}',
        encoding="utf-8",
    )
    (repo_dir / "src" / "main.py").write_text(
        "def run_pipeline():\n    return 'ok'\n" * 40,
        encoding="utf-8",
    )
    subprocess.run(["git", "init", str(repo_dir)], check=True, capture_output=True)

    # 备份原始简历以便测试后无损还原
    original = client.get("/api/v1/resumes/res_one_page_ai").json()["document_json"]
    try:
        with client.stream(
            "POST",
            "/api/v1/copilot/chat/stream",
            json={
                "resume_id": "res_one_page_ai",
                "message": f"帮我读取本地仓库 {repo_dir} 并自动写入项目经历",
            },
        ) as resp:
            assert resp.status_code == 200
            stream_body = "".join(resp.iter_text())

        assert "event: document_updated" in stream_body
        assert "MiniAgentDemo" in stream_body
        assert "event: done" in stream_body

        updated = client.get("/api/v1/resumes/res_one_page_ai").json()["document_json"]
        proj_mod = next(m for m in updated["modules"] if m["type"] == "projects")
        assert any(it["title"] == "MiniAgentDemo" for it in proj_mod["items"])
    finally:
        client.put("/api/v1/resumes/res_one_page_ai", json={"document_json": original})
        from app.db.models import FactItem, GitRepository
        from app.db.session import SessionLocal

        with SessionLocal() as db:
            db.query(FactItem).filter(FactItem.title.contains("MiniAgentDemo")).delete(synchronize_session=False)
            db.query(GitRepository).filter(GitRepository.full_name.contains("MiniAgentDemo")).delete(synchronize_session=False)
            db.commit()
