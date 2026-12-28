"""Stage 3：基于 LangGraph 的 Git 深读 STAR 合成与反 AI 扫描味后置门禁 Agent。"""

from __future__ import annotations

import re
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any, TypedDict

try:
    from langgraph.graph import END, StateGraph
except ImportError:  # pragma: no cover - 精简打包或未安装 langgraph 时自动降级为等价线性管线
    END = "__end__"

    class _CompiledLinearGraph:
        def __init__(self, entry: str, nodes: dict[str, Callable], edges: dict[str, str]) -> None:
            self._entry = entry
            self._nodes = nodes
            self._edges = edges

        def invoke(self, state: dict[str, Any]) -> dict[str, Any]:
            cur = self._entry
            current_state = state
            while cur and cur != END:
                current_state = self._nodes[cur](current_state)
                cur = self._edges.get(cur, END)
            return current_state

    class StateGraph:  # type: ignore[no-redef]
        def __init__(self, _state_type: Any) -> None:
            self._entry = ""
            self._nodes: dict[str, Callable] = {}
            self._edges: dict[str, str] = {}

        def add_node(self, name: str, fn: Callable) -> None:
            self._nodes[name] = fn

        def set_entry_point(self, name: str) -> None:
            self._entry = name

        def add_edge(self, src: str, dst: str) -> None:
            self._edges[src] = dst

        def compile(self) -> _CompiledLinearGraph:
            return _CompiledLinearGraph(self._entry, self._nodes, self._edges)

from app.db.models import FactItem, GitRepository
from app.db.session import SessionLocal
from app.services.anti_slop_guard import lint_text
from app.services.fact_merger import detect_or_record_conflict
from app.services.git_scanner import collect_repo_context
from app.services.llm_client import LlmClient, load_setting_dict, resolve_gh_cli_token

_SANITIZE_REPLACEMENTS: tuple[tuple[str, str], ...] = (
    ("全链路闭环", "完整业务流程"),
    ("白盒溯源", "原文出处回溯"),
    ("五维评估", "多指标量化评估"),
    ("全景大盘", "监控看板"),
    ("赋能", "支撑"),
    ("闭环", "自动流转"),
    ("护栏", "校验拦截"),
    ("多维", "多项"),
    ("颗粒度", "切分粒度"),
    ("抓手", "核心工具"),
    ("组合拳", "协同方案"),
    ("底座", "基础服务"),
)

_EXT_CLEAN_RE = re.compile(
    r"\b[A-Za-z0-9_./-]+\.(?:py|ts|tsx|js|jsx|mjs|cjs|json|csv|yaml|yml|sql|sh|bat|ps1|toml)\b",
    re.IGNORECASE,
)
_FUNC_CLEAN_RE = re.compile(r"\b([a-z][a-z0-9]*_[a-z0-9_]+)\s*\(\)")
_SMALL_FRACTION_CLEAN_RE = re.compile(r"(?<!\d)(\d{1,2})\s*/\s*(\d{1,2})(?!\d)")


class RepoAgentState(TypedDict, total=False):
    repo_id: str
    max_tokens: int
    context: dict[str, Any]
    synthesis: dict[str, Any]
    filtered_count: int
    filtered_notes: list[str]
    created_fact_ids: list[str]


def sanitize_resume_bullet(text: str) -> tuple[str, list[str]]:
    """确定性净化简历要点：剔除源码文件名、内部函数名、小样本 100% 与 AI 黑话。"""
    notes: list[str] = []
    cleaned = (text or "").strip()

    for old, new in _SANITIZE_REPLACEMENTS:
        if old in cleaned:
            cleaned = cleaned.replace(old, new)
            notes.append(f"替换黑话「{old}」→「{new}」")

    def _replace_ext(match: re.Match[str]) -> str:
        tok = match.group(0)
        if tok.lower() in {"node.js", "next.js", "vue.js", "nuxt.js", "react.js", "express.js"}:
            return tok
        notes.append(f"移除内部文件名「{tok}」")
        return "核心模块"

    cleaned = _EXT_CLEAN_RE.sub(_replace_ext, cleaned)
    cleaned = re.sub(
        r"\b(?:eval|evals|scripts|utils|internal|tests)/[A-Za-z0-9_./-]*",
        "评估流程",
        cleaned,
        flags=re.IGNORECASE,
    )

    def _replace_func(match: re.Match[str]) -> str:
        notes.append(f"移除内部函数名「{match.group(1)}()」")
        return "核心处理逻辑"

    cleaned = _FUNC_CLEAN_RE.sub(_replace_func, cleaned)

    def _replace_frac(match: re.Match[str]) -> str:
        n, d = int(match.group(1)), int(match.group(2))
        if 2 <= d < 100 and n == d:
            notes.append(f"弱化小样本满分「{n}/{d}」")
            return "关键用例"
        return match.group(0)

    cleaned = _SMALL_FRACTION_CLEAN_RE.sub(_replace_frac, cleaned)
    cleaned = re.sub(r"共\s*\d+\s*个\s*(?:代码文件|源码文件|脚本文件|测试脚本)", "核心服务模块", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned, notes


def _deterministic_synthesis(repo: GitRepository, ctx: dict[str, Any]) -> dict[str, Any]:
    """未配置文本 LLM 或接口异常时的确定性工程证据摘要合成器。"""
    display_name = repo.full_name.split("/")[-1]
    deps = list(ctx.get("dependencies") or [])
    langs = list((repo.languages_json or {}).keys())
    stack = (deps[:6] + [lg for lg in langs if lg not in deps])[:8]
    stack_str = "、".join(f"**{s}**" for s in stack[:4]) if stack else "工程主力语言"

    readme_lines = [
        ln.strip("# ").strip()
        for ln in str(ctx.get("readme") or "").splitlines()
        if ln.strip() and not ln.strip().startswith(("![", "[!", "```"))
    ]
    summary = readme_lines[1] if len(readme_lines) > 1 else (readme_lines[0] if readme_lines else f"围绕 {display_name} 搭建的工程项目。")
    summary = summary[:90]

    bullets: list[str] = [
        f"**核心架构与技术选型**：基于 {stack_str} 组织分层模块与依赖边界，完成核心业务流程与接口封装。"
    ]
    tree = list(ctx.get("tree_summary") or [])
    top_dirs = []
    for p in tree:
        if "/" in p:
            d = p.split("/")[0]
            if d not in top_dirs and d not in ("docs", "assets", "public", "static"):
                top_dirs.append(d)
    if top_dirs:
        bullets.append(
            f"**核心模块实现**：按职责拆分 {'、'.join(top_dirs[:3])} 等功能模块，降低耦合便于独立演进与测试。"
        )
    metrics = list(ctx.get("metric_snippets") or [])
    if metrics:
        clean_m = "，".join(metrics[:3])
        bullets.append(
            f"**性能与实测结果**：依据项目基准结果记录核心指标（{clean_m}），关键延迟与准确率待核对测试环境口径。"
        )
    else:
        bullets.append(
            "**性能与验证指标**：完成主流程联调与边界验证，吞吐或延迟提升幅度为 **【待确认】**。"
        )

    return {
        "project_name": display_name,
        "role": "独立开发者 / 核心贡献者",
        "summary": summary,
        "tech_stack": stack,
        "architecture_tradeoffs": "分层隔离业务逻辑与外部依赖，便于独立测试与后续替换实现。",
        "star_bullets": bullets,
        "metrics": metrics,
        "synthesis_mode": "deterministic_fallback",
    }


def _build_repo_graph(emit: Callable[..., None], max_tokens: int):
    """构建 4 节点 LangGraph 精读工作流。"""

    def read_context_node(state: RepoAgentState) -> RepoAgentState:
        repo_id = state["repo_id"]
        with SessionLocal() as db:
            repo = db.get(GitRepository, repo_id)
            if not repo:
                raise ValueError(f"仓库记录不存在：{repo_id}")
            gh_cfg = load_setting_dict(db, "git_github")
            gh_tok = str(gh_cfg.get("token", "")).strip()
            if not gh_tok and gh_cfg.get("use_gh_cli"):
                gh_tok = resolve_gh_cli_token()
            gt_tok = str(load_setting_dict(db, "git_gitee").get("token", "")).strip()

            repo.deep_read_status = "reading"
            db.commit()

            ctx = collect_repo_context(
                repo,
                max_tokens=state.get("max_tokens", max_tokens),
                github_token=gh_tok,
                gitee_token=gt_tok,
                emit=emit,
            )
            return {**state, "context": ctx}

    def synthesize_star_node(state: RepoAgentState) -> RepoAgentState:
        repo_id = state["repo_id"]
        ctx = state["context"]
        with SessionLocal() as db:
            repo = db.get(GitRepository, repo_id)
            if not repo:
                raise ValueError(f"仓库记录不存在：{repo_id}")
            client = LlmClient(db)
            result: dict[str, Any] | None = None

            if client.is_text_configured():
                emit("stage", {"repo_id": repo_id, "stage": "synthesize", "message": f"正在整理 {repo.full_name} 的项目经历..."})
                sys_prompt = (
                    "你是资深技术面试官与简历写作专家。根据提供的代码仓库证据，"
                    "输出严格的 JSON 对象，字段包括：project_name(中文项目名), role, summary(1句话背景), "
                    "tech_stack(字符串数组), architecture_tradeoffs(1句话), star_bullets(3-4条中文要点，用 **关键词** 加粗)。"
                    "铁律：1) 绝对禁止捏造数字，查不到的量化指标强制写 【待确认】；"
                    "2) 严禁出现 .py/.ts/.json 等内部文件名、内部函数/类名、仓库文件数或小样本 100%；"
                    "3) 禁用 赋能/闭环/护栏/多维/抓手/底座/全景大盘 等汇报黑话。"
                )
                user_prompt = (
                    f"仓库：{repo.full_name}\n"
                    f"依赖：{ctx.get('dependencies')}\n"
                    f"目录树：{ctx.get('tree_summary', [])[:50]}\n"
                    f"实测指标：{ctx.get('metric_snippets')}\n"
                    f"README：{str(ctx.get('readme', ''))[:2400]}\n"
                    f"核心代码片段键名：{list((ctx.get('code_samples') or {}).keys())}"
                )
                parsed = client.chat_json(sys_prompt, user_prompt, temperature=0.2)
                if parsed and isinstance(parsed.get("star_bullets"), list) and parsed["star_bullets"]:
                    parsed["synthesis_mode"] = "llm"
                    result = parsed

            if result is None:
                result = _deterministic_synthesis(repo, ctx)
            return {**state, "synthesis": result}

    def anti_slop_gate_node(state: RepoAgentState) -> RepoAgentState:
        syn = dict(state["synthesis"])
        raw_bullets = [str(b) for b in (syn.get("star_bullets") or []) if str(b).strip()]
        cleaned_bullets: list[str] = []
        notes: list[str] = []

        for bullet in raw_bullets:
            issues = lint_text(bullet)
            needs_fix = any(i.category in ("code_leak", "inflated_metric", "ai_buzzword") for i in issues)
            if needs_fix:
                sanitized, fix_notes = sanitize_resume_bullet(bullet)
                cleaned_bullets.append(sanitized)
                notes.extend(fix_notes)
            else:
                cleaned_bullets.append(bullet)

        syn["star_bullets"] = cleaned_bullets
        if notes:
            emit(
                "slop_filtered",
                {
                    "repo_id": state["repo_id"],
                    "filtered_count": len(notes),
                    "notes": notes[:10],
                },
            )
        return {
            **state,
            "synthesis": syn,
            "filtered_count": len(notes),
            "filtered_notes": notes,
        }

    def persist_vault_node(state: RepoAgentState) -> RepoAgentState:
        repo_id = state["repo_id"]
        ctx = state["context"]
        syn = state["synthesis"]
        created_ids: list[str] = []
        pending_events: list[tuple[str, dict[str, Any]]] = []

        with SessionLocal() as db:
            repo = db.get(GitRepository, repo_id)
            if not repo:
                raise ValueError(f"仓库记录不存在：{repo_id}")
            bullets = list(syn.get("star_bullets") or [])
            has_unconfirmed = any("【待确认】" in b or "[待确认]" in b for b in bullets)
            sha = ctx.get("commit_sha") or repo.default_branch
            source_ref = f"{repo.provider}:{repo.full_name}@{sha}"

            repo.evidence_json = {
                **syn,
                "dependencies": ctx.get("dependencies", []),
                "metric_snippets": ctx.get("metric_snippets", []),
                "files_sampled": list((ctx.get("code_samples") or {}).keys()),
                "filtered_notes": state.get("filtered_notes", []),
            }
            repo.token_budget_used = int(ctx.get("token_budget_used") or 0)
            repo.deep_read_status = "done"
            repo.last_scanned_at = datetime.now(timezone.utc)

            # 写入项目事实卡片（幂等更新或创建）
            proj_key = f"proj.{repo.full_name.lower().replace('/', '.')}"
            existing_proj = (
                db.query(FactItem)
                .filter(FactItem.fact_type == "project", FactItem.canonical_key == proj_key)
                .first()
            )
            content_payload = {
                "name": str(syn.get("project_name") or repo.full_name.split("/")[-1]),
                "role": str(syn.get("role") or "独立开发者"),
                "date_range": "",
                "link_display": repo.remote_url.replace("https://", "").replace("http://", "") if repo.remote_url else "",
                "link_url": repo.remote_url,
                "summary": str(syn.get("summary") or ""),
                "tech_stack": list(syn.get("tech_stack") or []),
                "star_bullets": bullets,
            }
            excerpt = "\n".join(b.replace("**", "") for b in bullets[:2])[:260]
            if existing_proj:
                existing_proj.title = content_payload["name"]
                existing_proj.content_json = content_payload
                existing_proj.source_ref = source_ref
                existing_proj.source_excerpt = excerpt
                existing_proj.has_unconfirmed_metrics = has_unconfirmed
                existing_proj.confidence = 0.9 if syn.get("synthesis_mode") == "llm" else 0.78
                proj_fact = existing_proj
            else:
                proj_fact = FactItem(
                    id=f"fact_git_{uuid.uuid4().hex[:8]}",
                    fact_type="project",
                    canonical_key=proj_key,
                    title=content_payload["name"],
                    content_json=content_payload,
                    source_type="git_repo",
                    source_ref=source_ref,
                    source_excerpt=excerpt,
                    confidence=0.9 if syn.get("synthesis_mode") == "llm" else 0.78,
                    verification_status="pending" if has_unconfirmed else "verified",
                    has_unconfirmed_metrics=has_unconfirmed,
                )
                db.add(proj_fact)
            db.flush()
            created_ids.append(proj_fact.id)

            # 若存在可提取量化指标，独立写入 metric 卡片并检查冲突
            for snippet in (ctx.get("metric_snippets") or [])[:2]:
                metric_key = f"metric.{repo.full_name.lower().replace('/', '.')}.{snippet.split('=')[0]}"[:120]
                m_fact = FactItem(
                    id=f"fact_m_{uuid.uuid4().hex[:8]}",
                    fact_type="metric",
                    canonical_key=metric_key,
                    title=f"{content_payload['name']} 实测：{snippet[:60]}",
                    content_json={"value": snippet, "repo_id": repo.id},
                    source_type="git_repo",
                    source_ref=source_ref,
                    source_excerpt=snippet,
                    confidence=0.88,
                    verification_status="pending",
                    has_unconfirmed_metrics=False,
                )
                db.add(m_fact)
                db.flush()
                created_ids.append(m_fact.id)
                same_group = (
                    db.query(FactItem)
                    .filter(FactItem.canonical_key == metric_key)
                    .all()
                )
                if len(same_group) >= 2:
                    conflict = detect_or_record_conflict(
                        db,
                        canonical_key=metric_key,
                        field_name="value",
                        facts=same_group,
                    )
                    if conflict:
                        pending_events.append(
                            ("conflict_detected", {"conflict_id": conflict.id, "canonical_key": metric_key})
                        )

            db.commit()
            repo_id_val = repo.id
            repo_name_val = repo.full_name
            proj_fact_id = proj_fact.id
            proj_fact_title = proj_fact.title

        for ev_type, ev_payload in pending_events:
            emit(ev_type, ev_payload)
        emit(
            "fact_created",
            {
                "repo_id": repo_id_val,
                "repo_name": repo_name_val,
                "fact_id": proj_fact_id,
                "title": proj_fact_title,
                "has_unconfirmed": has_unconfirmed,
                "bullet_count": len(bullets),
                "synthesis_mode": syn.get("synthesis_mode", "deterministic_fallback"),
            },
        )

        return {**state, "created_fact_ids": created_ids}

    graph = StateGraph(RepoAgentState)
    graph.add_node("read_context", read_context_node)
    graph.add_node("synthesize_star", synthesize_star_node)
    graph.add_node("anti_slop_gate", anti_slop_gate_node)
    graph.add_node("persist_vault", persist_vault_node)
    graph.set_entry_point("read_context")
    graph.add_edge("read_context", "synthesize_star")
    graph.add_edge("synthesize_star", "anti_slop_gate")
    graph.add_edge("anti_slop_gate", "persist_vault")
    graph.add_edge("persist_vault", END)
    return graph.compile()


def execute_git_deep_read_batch(
    repo_ids: list[str],
    max_tokens_per_repo: int,
    emit: Callable[..., None],
) -> dict[str, Any]:
    """顺序执行多仓库 Stage 2 + Stage 3 LangGraph 管线并实时推送进度。"""
    compiled = _build_repo_graph(emit, max_tokens_per_repo)
    total = len(repo_ids)
    all_fact_ids: list[str] = []
    total_filtered = 0
    succeeded = 0

    emit(
        "stage",
        {"stage": "deep_read_start", "message": f"开始解析已选的 {total} 个仓库..."},
        progress_current=0,
        progress_total=total,
    )

    for idx, repo_id in enumerate(repo_ids, start=1):
        with SessionLocal() as db:
            repo = db.get(GitRepository, repo_id)
            repo_name = repo.full_name if repo else repo_id

        emit(
            "repo_progress",
            {"repo_id": repo_id, "repo_name": repo_name, "index": idx, "total": total, "status": "reading"},
            progress_current=idx - 1,
            progress_total=total,
        )
        try:
            final_state = compiled.invoke({"repo_id": repo_id, "max_tokens": max_tokens_per_repo})
            all_fact_ids.extend(final_state.get("created_fact_ids") or [])
            total_filtered += int(final_state.get("filtered_count") or 0)
            succeeded += 1
            emit(
                "repo_progress",
                {"repo_id": repo_id, "repo_name": repo_name, "index": idx, "total": total, "status": "done"},
                progress_current=idx,
                progress_total=total,
            )
        except Exception as exc:
            with SessionLocal() as db:
                repo = db.get(GitRepository, repo_id)
                if repo:
                    repo.deep_read_status = "failed"
                    db.commit()
            emit(
                "warning",
                {"repo_id": repo_id, "repo_name": repo_name, "message": f"仓库 {repo_name} 深读失败：{exc}"},
                progress_current=idx,
                progress_total=total,
            )

    return {
        "repos_total": total,
        "repos_succeeded": succeeded,
        "facts_created": len(all_fact_ids),
        "slop_filtered_total": total_filtered,
    }
