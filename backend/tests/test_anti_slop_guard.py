"""反 AI 扫描味与防幻觉【待确认】校验器单元测试。"""

from __future__ import annotations

from app.services.anti_slop_guard import lint_text


def test_detects_internal_code_leaks_and_allows_tech_names() -> None:
    text = (
        "基于 Node.js 与 Next.js 构建服务，但在 rag_pipeline.py 与 eval/bench.json 中运行 "
        "build_index() 完成检索评估。"
    )
    issues = lint_text(text)
    matched = {i.matched_text for i in issues if i.category == "code_leak"}
    assert "rag_pipeline.py" in matched
    assert "eval/bench.json" in matched
    assert "build_index()" in matched
    assert "Node.js" not in matched
    assert "Next.js" not in matched


def test_detects_small_sample_and_repo_count_inflation() -> None:
    text = "共 42 个代码文件，在 20 条自建测试集中达到 100%，回归用例 10/10 全部通过。"
    issues = lint_text(text)
    inflated = [i for i in issues if i.category == "inflated_metric"]
    assert len(inflated) >= 2


def test_detects_ai_buzzwords_and_unconfirmed_marker() -> None:
    text = "通过全链路闭环与护栏机制赋能业务底座，吞吐提升【待确认】%。"
    issues = lint_text(text)
    cats = {i.category for i in issues}
    assert "unconfirmed" in cats
    assert "ai_buzzword" in cats
    buzz = {i.matched_text for i in issues if i.category == "ai_buzzword"}
    assert "全链路闭环" in buzz
    assert "护栏" in buzz
    assert "赋能" in buzz
    assert "底座" in buzz


def test_clean_engineering_sentence_passes() -> None:
    text = (
        "**配置下发优化**：引入 Redis 多级缓存与版本号增量订阅，使数据库查询 QPS 下降 **74%**，"
        "P99 延迟从 1.8s 降至 **210ms**。"
    )
    issues = lint_text(text)
    assert all(i.severity != "error" for i in issues)
    assert all(i.category not in ("code_leak", "inflated_metric", "ai_buzzword") for i in issues)
