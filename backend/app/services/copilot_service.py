"""简历助手核心服务：行内润色/压缩/换动词、L2 压行 Diff 与流式 SSE 对话。"""

from __future__ import annotations

import json
import re
import uuid
from collections.abc import Iterator
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import FactItem, GitRepository, ResumeVersion
from app.schemas.career import (
    BulletRewriteRequest,
    BulletRewriteResponse,
    CopilotChatRequest,
    L2TrimDiffItem,
    L2TrimDiffResponse,
)
from app.schemas.resume import BulletItem, ResumeDocument, ResumeEntryItem, ResumeModule
from app.services.anti_slop_guard import enrich_document_diagnostics, lint_document, lint_text
from app.services.git_agent import execute_git_deep_read_batch, sanitize_resume_bullet
from app.services.git_scanner import run_git_inventory, sort_repos
from app.services.llm_client import LlmClient
from app.services.smart_one_page import build_smart_one_page_plan

_GH_URL_RE = re.compile(r"https?://(?:www\.)?github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", re.I)
_GT_URL_RE = re.compile(r"https?://(?:www\.)?gitee\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", re.I)
_WIN_PATH_RE = re.compile(r"([A-Za-z]:\\[^\s\"'，。；！？,;!]+)")
_POSIX_PATH_RE = re.compile(r"(/(?:mnt/[a-zA-Z]|home|Users|tmp|var|opt|root|data)/[^\s\"'，。；！？,;!]+)")
_REPO_ACTION_HINTS = ("仓库", "repo", "github", "gitee", "git", "读取", "扫描", "写入", "添加项目", "导入")

_WEAK_VERB_MAP: tuple[tuple[str, str], ...] = (
    ("参与了", "核心实现"),
    ("参与", "协作实现"),
    ("协助", "协同完成"),
    ("负责了", "主导落地"),
    ("负责", "主导"),
    ("做了", "实现"),
    ("弄了", "搭建"),
    ("进行了", "完成"),
    ("帮助团队", "推动团队"),
)

_FILLER_REPLACEMENTS: tuple[tuple[str, str], ...] = (
    ("并且成功地", "并"),
    ("有效地", ""),
    ("成功地", ""),
    ("显著地", ""),
    ("极大地", ""),
    ("实现了相关的", "实现"),
    ("进行了相关的", "完成"),
    ("从而达到了", "使"),
    ("的问题，", "，"),
    ("的能力。", "。"),
    ("的工作，", "，"),
    ("等方面", ""),
    ("以及", "与"),
)


def _deterministic_rewrite(text: str, mode: str) -> str:
    out = (text or "").strip()
    if mode in ("stronger_verb", "polish", "star"):
        for old, new in _WEAK_VERB_MAP:
            if old in out:
                out = out.replace(old, new, 1)
                break
    if mode in ("compress", "polish"):
        for old, new in _FILLER_REPLACEMENTS:
            out = out.replace(old, new)
    if mode == "star":
        if "：" not in out and ":" not in out and len(out) >= 12:
            out = f"**关键动作与结果**：{out}"
        if not re.search(r"\d+(?:\.\d+)?\s*(?:%|ms|s|QPS|倍|万)", out, re.I) and "【待确认】" not in out:
            out = out.rstrip("。") + "，量化效果提升为 **【待确认】**。"
    out = re.sub(r"\s{2,}", " ", out).strip()
    return out


def rewrite_bullet(db: Session, req: BulletRewriteRequest) -> BulletRewriteResponse:
    """行内单条 bullet 润色/压缩/换动词/STAR 化（必过反 AI 扫描味净化门禁）。"""
    mode_desc = {
        "polish": "润色表达使其更像资深工程师自述，保留全部真实数字与加粗关键词",
        "compress": "精简冗长虚词压缩 15%-25% 字数，保留全部核心技术词与量化结果",
        "stronger_verb": "将弱动词（参与/负责/协助）替换为更精准主动的工程动词",
        "star": "按「问题/动作 + 技术方案 + 可验证结果」结构重写，缺少数字时标【待确认】绝不捏造",
    }[req.mode]

    rewritten = ""
    llm = LlmClient(db)
    if llm.is_text_configured():
        parsed = llm.chat_json(
            f"你是资深中文技术简历编辑。任务：{mode_desc}。"
            "严格禁令：严禁编造新数字；严禁出现 .py/.json 等文件名、内部函数名、小样本 100% 或「赋能/闭环/护栏/多维/底座」黑话。"
            '只输出 JSON：{"rewritten_text":"..."}。',
            f"条目背景：{req.context_title}\nJD 提示：{req.jd_hint}\n原句：{req.text}",
            temperature=0.25,
        )
        if parsed and isinstance(parsed.get("rewritten_text"), str) and parsed["rewritten_text"].strip():
            rewritten = parsed["rewritten_text"].strip()

    if not rewritten:
        rewritten = _deterministic_rewrite(req.text, req.mode)

    sanitized, notes = sanitize_resume_bullet(rewritten)
    has_unconfirmed = "【待确认】" in sanitized or "[待确认]" in sanitized

    return BulletRewriteResponse(
        original_text=req.text,
        rewritten_text=sanitized,
        mode=req.mode,
        slop_fixed_count=len(notes),
        slop_notes=notes,
        has_unconfirmed=has_unconfirmed,
    )


def generate_l2_trim_diffs(db: Session, resume_row: ResumeVersion) -> L2TrimDiffResponse:
    """扫描孤字折行与冗长 bullet，生成保留关键数字与加粗词的 L2 精简 Diff。"""
    doc = ResumeDocument.model_validate(resume_row.document_json)
    plan = build_smart_one_page_plan(doc, content_height_mm=310.0, target_pages=1)
    diffs: list[L2TrimDiffItem] = []

    for cand in plan.l2_candidates:
        resp = rewrite_bullet(
            db,
            BulletRewriteRequest(text=cand.current_text, mode="compress"),
        )
        suggested = resp.rewritten_text
        if suggested == cand.current_text:
            # 兜底去掉括号补充或尾巴语气词，确保给出实质精简方案
            suggested = re.sub(r"（[^）]{1,10}）", "", suggested).strip()
            suggested = suggested.replace("并且", "并").replace("进行", "")
        saved = max(0, len(cand.current_text) - len(suggested))
        if saved >= 2:
            diffs.append(
                L2TrimDiffItem(
                    module_id=cand.module_id,
                    entry_id=cand.entry_id,
                    bullet_id=cand.bullet_id,
                    original_text=cand.current_text,
                    suggested_text=suggested,
                    chars_saved=saved,
                    reason=cand.reason,
                )
            )

    return L2TrimDiffResponse(diffs=diffs)


def _sse(event_type: str, payload: dict[str, Any]) -> str:
    return f"event: {event_type}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _extract_repo_request(message: str) -> tuple[str, str] | None:
    """从自然语言消息中识别仓库来源（返回 (provider, target) 或 ('existing', '')）。"""
    text = (message or "").strip()
    if not text:
        return None
    gh = _GH_URL_RE.search(text)
    if gh:
        slug = re.sub(r"\.git$", "", gh.group(1), flags=re.I)
        return ("github", f"https://github.com/{slug}")
    gt = _GT_URL_RE.search(text)
    if gt:
        slug = re.sub(r"\.git$", "", gt.group(1), flags=re.I)
        return ("gitee", f"https://gitee.com/{slug}")
    win = _WIN_PATH_RE.search(text)
    if win:
        return ("local", win.group(1).rstrip("\\"))
    posix = _POSIX_PATH_RE.search(text)
    if posix:
        return ("local", posix.group(1).rstrip("/"))

    lower = text.lower()
    wants_repo = any(k in lower for k in ("仓库", "repo", "项目代码"))
    wants_action = any(k in lower for k in ("读", "扫", "写入", "添加", "导入", "放进", "加到", "加入"))
    if wants_repo and wants_action:
        return ("existing", "")
    return None


def upsert_repo_into_resume(
    db: Session,
    resume_row: ResumeVersion,
    repo: GitRepository,
) -> tuple[ResumeDocument, dict[str, Any]]:
    """将已深读仓库的证据写入当前简历的 projects 模块（去重更新或置顶插入）。"""
    doc = ResumeDocument.model_validate(resume_row.document_json)
    ev = repo.evidence_json or {}
    proj_name = str(ev.get("project_name") or repo.full_name.split("/")[-1] or repo.full_name).strip()
    role = str(ev.get("role") or "独立开发者 / 核心贡献者").strip()
    summary = str(ev.get("summary") or "").strip()
    raw_url = (repo.remote_url or "").strip()
    link_display = re.sub(r"^https?://", "", raw_url) if raw_url else ""
    bullets_raw = [str(b).strip() for b in (ev.get("star_bullets") or []) if str(b).strip()]
    if not bullets_raw:
        bullets_raw = [
            f"**核心实现**：完成 {proj_name} 核心模块设计与主流程联调，关键性能提升指标为 **【待确认】**。"
        ]

    entry_id = f"proj_git_{repo.id[-6:]}_{uuid.uuid4().hex[:4]}"
    bullets = [
        BulletItem(
            id=f"b_{entry_id}_{idx}",
            text=text,
            fact_refs=[repo.id],
            has_unconfirmed=("【待确认】" in text or "[待确认]" in text),
        )
        for idx, text in enumerate(bullets_raw[:4])
    ]
    new_entry = ResumeEntryItem(
        id=entry_id,
        title=proj_name,
        role=role,
        link_display=link_display,
        link_url=raw_url,
        summary=summary,
        bullets=bullets,
        fact_refs=[repo.id],
    )

    proj_mod = next((m for m in doc.modules if m.type == "projects"), None)
    if not proj_mod:
        proj_mod = ResumeModule(
            id="mod_projects",
            type="projects",
            title="核心项目经历",
            visible=True,
            order=len(doc.modules),
            items=[],
        )
        doc.modules.append(proj_mod)
    else:
        proj_mod.visible = True

    action = "inserted"
    norm_title = proj_name.lower()
    norm_url = raw_url.lower().rstrip("/")
    match_idx = -1
    for i, existing in enumerate(proj_mod.items):
        if (norm_url and existing.link_url.lower().rstrip("/") == norm_url) or (
            existing.title.strip().lower() == norm_title
        ):
            match_idx = i
            break

    if match_idx >= 0:
        old_id = proj_mod.items[match_idx].id
        new_entry.id = old_id
        proj_mod.items[match_idx] = new_entry
        action = "updated"
    else:
        proj_mod.items.insert(0, new_entry)

    enriched_doc, report = enrich_document_diagnostics(doc)
    resume_row.document_json = enriched_doc.model_dump()
    resume_row.unconfirmed_count = report.unconfirmed_count
    resume_row.anti_slop_score = report.score
    db.commit()
    db.refresh(resume_row)

    meta = {
        "added_title": proj_name,
        "bullet_count": len(bullets),
        "repo_name": repo.full_name,
        "synthesis_mode": str(ev.get("synthesis_mode") or "deterministic_fallback"),
        "action": action,
        "document_json": enriched_doc.model_dump(),
    }
    return enriched_doc, meta


def iter_copilot_chat_sse(
    db: Session,
    resume_row: ResumeVersion,
    req: CopilotChatRequest,
) -> Iterator[str]:
    """生成右栏简历助手流式 SSE 回复（支持自主读仓自动写入、证据引用与一键采纳补丁）。"""
    repo_intent = _extract_repo_request(req.message)
    if repo_intent is not None:
        provider, target = repo_intent
        yield _sse("token", {"delta": "已识别到仓库导入请求，正在定位并读取仓库...\n"})
        try:
            target_repo: GitRepository | None = None
            if provider == "existing":
                all_repos = sort_repos(db.query(GitRepository).all())
                chosen = next((r for r in all_repos if r.selected_for_deep_read), None) or (
                    all_repos[0] if all_repos else None
                )
                if not chosen:
                    yield _sse(
                        "token",
                        {
                            "delta": (
                                "当前还没有已扫描的仓库。你可以直接发送本地路径（如 `/mnt/d/AI/RepoCV`）"
                                "或 GitHub 链接（如 `https://github.com/owner/repo`），我会自动读取并写入当前简历。"
                            )
                        },
                    )
                    yield _sse("done", {"status": "completed"})
                    return
                target_repo = chosen
            else:
                listed = run_git_inventory(
                    db,
                    provider=provider,  # type: ignore[arg-type]
                    target=target,
                    include_private=True,
                    use_gh_cli=True,
                )
                if not listed:
                    raise ValueError(f"未能从 {target} 检测到可用仓库。")
                target_repo = listed[0]

            yield _sse(
                "token",
                {"delta": f"已定位仓库 **{target_repo.full_name}**，正在精读核心代码并提炼项目要点...\n"},
            )
            repo_id = target_repo.id

            def _noop_emit(*_args: Any, **_kwargs: Any) -> None:
                return None

            execute_git_deep_read_batch([repo_id], max_tokens_per_repo=12000, emit=_noop_emit)
            db.expire_all()
            refreshed_repo = db.get(GitRepository, repo_id)
            refreshed_resume = db.get(ResumeVersion, resume_row.id)
            if not refreshed_repo or not refreshed_resume:
                raise RuntimeError("读取完成但无法刷新本地记录，请重试。")
            if refreshed_repo.deep_read_status == "failed":
                raise RuntimeError(f"仓库 {refreshed_repo.full_name} 精读失败，请确认路径/网络或 Token 权限。")

            _, meta = upsert_repo_into_resume(db, refreshed_resume, refreshed_repo)
            yield _sse("document_updated", meta)

            mode_label = "AI 模型合成" if meta["synthesis_mode"] != "deterministic_fallback" else "本地代码结构提炼（未配置文本模型时自动降级）"
            action_word = "更新" if meta["action"] == "updated" else "新增"
            done_msg = (
                f"已完成！已自动{action_word}项目 **「{meta['added_title']}」** 到当前简历"
                f"（共 **{meta['bullet_count']}** 条要点，方式：{mode_label}）。"
                "\n你可以直接在画布查看，不满意可随时按 **Ctrl+Z** 撤销。"
            )
            yield _sse("token", {"delta": done_msg})
            yield _sse("done", {"status": "completed"})
            return
        except Exception as exc:
            yield _sse(
                "token",
                {"delta": f"读取仓库未完成：{exc}\n请确认本地路径存在（且含 `.git`），或检查 GitHub/Gitee 网络与令牌设置。"},
            )
            yield _sse("done", {"status": "completed"})
            return

    doc = ResumeDocument.model_validate(resume_row.document_json)
    lint = lint_document(doc)

    # 1. 收集简历实际引用的事实卡片，先行推送 evidence_citation 事件
    ref_ids: set[str] = set(doc.basics.fact_refs)
    for m in doc.modules:
        ref_ids.update(m.fact_refs)
        for it in m.items:
            ref_ids.update(it.fact_refs)
            for b in it.bullets:
                ref_ids.update(b.fact_refs)

    facts = (
        db.query(FactItem).filter(FactItem.id.in_(list(ref_ids))).limit(6).all()
        if ref_ids
        else []
    )
    citations = [
        {"fact_id": f.id, "title": f.title, "source_type": f.source_type, "source_ref": f.source_ref}
        for f in facts
    ]
    yield _sse("evidence_citation", {"citations": citations, "lint_score": lint.score})

    # 2. 构造诊断与回答文本
    reply = ""
    llm = LlmClient(db)
    if llm.is_text_configured():
        summary_lines = [
            f"当前简历：{resume_row.title}（目标 {resume_row.target_pages} 页，体检分 {lint.score}，待确认 {lint.unconfirmed_count} 处）",
            f"主要问题：{'; '.join(f'{i.matched_text}:{i.message}' for i in lint.issues[:5]) or '无明显问题'}",
            f"已绑定事实来源：{', '.join(f.title for f in facts[:5]) or '暂无'}",
        ]
        parsed = llm.chat_json(
            "你是 RepoCV 简历助手。结合用户问题与体检上下文，给出简明务实的修改建议，禁止浮夸词汇与编造数字。"
            '输出 JSON：{"reply":"..."}。',
            "\n".join(summary_lines) + f"\n\n用户提问：{req.message}",
            temperature=0.3,
        )
        if parsed and isinstance(parsed.get("reply"), str):
            reply = parsed["reply"].strip()

    if not reply:
        lines = [
            f"已完成当前简历检查（内容分 **{lint.score} 分**）：",
        ]
        if lint.unconfirmed_count > 0:
            lines.append(f"• 发现 **{lint.unconfirmed_count} 处【待确认】** 占位指标，正式导出 PDF 前请核实或改为定性表述。")
        warns = [i for i in lint.issues if i.severity == "warning"]
        if warns:
            lines.append(f"• 检出 **{len(warns)} 处** 表达风险（如「{warns[0].matched_text}」）：{warns[0].suggestion}")
        if not warns and lint.unconfirmed_count == 0:
            lines.append("• 当前内容干净无套话与源码泄漏，建议进一步结合目标岗位 JD 检查关键词覆盖。")
        q_low = req.message.lower()
        if any(k in q_low for k in ("一页", "压", "长", "溢出")):
            lines.append("• 可点击上方「排版检查 → 自动微调排版间距」，或使用「查找可精简句子」来压缩篇幅。")
        if citations:
            lines.append(f"• 本次核验参考了：{ '、'.join(c['title'] for c in citations[:3]) }。")
        reply = "\n".join(lines)

    # 分块模拟流式吐字体验
    chunk_size = 14
    for idx in range(0, len(reply), chunk_size):
        yield _sse("token", {"delta": reply[idx : idx + chunk_size]})

    # 3. 若检出可自动净化的警告或孤字长句，推送 1 条一键采纳补丁
    for mod in doc.modules:
        if not mod.visible:
            continue
        for it in mod.items:
            for b in it.bullets:
                b_issues = lint_text(b.text)
                if any(i.category in ("code_leak", "inflated_metric", "ai_buzzword") for i in b_issues):
                    sanitized, notes = sanitize_resume_bullet(b.text)
                    if sanitized != b.text:
                        yield _sse(
                            "patch_proposal",
                            {
                                "id": f"patch_{uuid.uuid4().hex[:6]}",
                                "module_id": mod.id,
                                "entry_id": it.id,
                                "bullet_id": b.id,
                                "original_text": b.text,
                                "suggested_text": sanitized,
                                "reason": "；".join(notes[:2]) or "去除汇报套话或内部源码痕迹",
                            },
                        )
                        yield _sse("done", {"status": "completed"})
                        return

    yield _sse("done", {"status": "completed"})
