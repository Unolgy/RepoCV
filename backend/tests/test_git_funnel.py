"""模块 1：Git 仓库三段式漏斗盘点、按预算读码、LangGraph 门禁净化与 SSE 事件流测试。"""

from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.services.git_agent import sanitize_resume_bullet


def _init_git_repo(repo_dir: Path, files: dict[str, str]) -> None:
    repo_dir.mkdir(parents=True, exist_ok=True)
    for rel, content in files.items():
        fp = repo_dir / rel
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text(content, encoding="utf-8")
    subprocess.run(["git", "init", str(repo_dir)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo_dir), "config", "user.name", "Test"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo_dir), "config", "user.email", "test@example.com"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo_dir), "add", "."], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo_dir), "commit", "-m", "init"], check=True, capture_output=True)


def _wait_job_done(client: TestClient, job_id: str, timeout_s: float = 20.0) -> dict:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        data = client.get(f"/api/v1/ingest/jobs/{job_id}").json()
        if data["status"] in ("completed", "failed"):
            return data
        time.sleep(0.15)
    raise AssertionError(f"任务 {job_id} 超时未完成")


def test_git_three_stage_funnel_and_sse(client: TestClient, tmp_path: Path) -> None:
    workspace = tmp_path / "repos"
    # S 级核心项目仓（含工程清单、README、实质源码与实测结果 JSON）
    big_code = "\n".join(f"def handle_step_{i}(x: int) -> int:\n    return x + {i}\n" for i in range(360))
    _init_git_repo(
        workspace / "search-engine-pro",
        {
            "README.md": "# Search Engine Pro\n面向研发文档的混合检索与重排后端服务，支持增量索引与低延迟流式问答。\n",
            "requirements.txt": "fastapi>=0.115.0\nrank-bm25>=0.2.2\nsqlalchemy>=2.0\n",
            "app/core/retriever.py": big_code,
            "results/bench.json": json.dumps({"top5_recall": "89%", "ttft_ms": 410}),
        },
    )
    # 练习小仓（应分档为 skip）
    _init_git_repo(
        workspace / "leetcode-demo",
        {
            "README.md": "notes",
            "sol.py": "print(1)\n",
        },
    )

    inv_resp = client.post(
        "/api/v1/ingest/git/inventory",
        json={"provider": "local", "target": str(workspace)},
    )
    assert inv_resp.status_code == 200
    repos = inv_resp.json()
    by_name = {r["full_name"]: r for r in repos}
    core_repo = by_name["local/search-engine-pro"]
    demo_repo = by_name["local/leetcode-demo"]
    assert core_repo["tier"] == "S"
    assert demo_repo["tier"] == "skip"

    # 仅勾选核心仓启动 Stage 2 + 3 深读
    sel = client.patch(
        "/api/v1/ingest/git/selection",
        json={"selected_repo_ids": [core_repo["id"]]},
    )
    assert sel.status_code == 200

    job_resp = client.post(
        "/api/v1/ingest/git/deep-read",
        json={"repo_ids": [core_repo["id"]], "max_tokens_per_repo": 4000},
    )
    assert job_resp.status_code == 202
    job_id = job_resp.json()["id"]

    job_final = _wait_job_done(client, job_id)
    assert job_final["status"] == "completed"
    event_types = {ev["event"] for ev in job_final["events"]}
    assert "stage" in event_types
    assert "file_read" in event_types
    assert "fact_created" in event_types
    assert "done" in event_types

    # 校验 SSE 流端回放完整
    sse_resp = client.get(f"/api/v1/ingest/jobs/{job_id}/stream")
    assert sse_resp.status_code == 200
    assert "event: fact_created" in sse_resp.text
    assert "event: done" in sse_resp.text

    # 校验 token 预算控制与 Fact Vault 落库
    refreshed = client.get("/api/v1/ingest/git/repos").json()
    core_after = next(r for r in refreshed if r["id"] == core_repo["id"])
    assert core_after["deep_read_status"] == "done"
    assert 0 < core_after["token_budget_used"] <= 4000
    assert len(core_after["evidence_json"].get("star_bullets", [])) >= 2

    facts = client.get("/api/v1/facts?fact_type=project").json()
    assert any(f["source_type"] == "git_repo" and "search-engine-pro" in f["source_ref"] for f in facts)


def test_sanitize_resume_bullet_removes_leaks_and_slop() -> None:
    raw = "通过闭环护栏赋能业务底座，在 retriever.py 中调用 rank_docs()，共 15 个代码文件，10/10 全部通过。"
    cleaned, notes = sanitize_resume_bullet(raw)
    assert len(notes) >= 4
    assert "retriever.py" not in cleaned
    assert "rank_docs()" not in cleaned
    assert "闭环" not in cleaned
    assert "护栏" not in cleaned
    assert "赋能" not in cleaned
    assert "底座" not in cleaned
    assert "10/10" not in cleaned
