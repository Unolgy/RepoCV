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


_EDIT_INTENT_RE = re.compile(
    r"(?:把|将)?.*(?:改成|改为|重写|优化|精简|压缩|润色|换动词|修改|调整|新增|添加|补充|换成)",
    re.DOTALL,
)
_TARGET_ROLE_CMD_RE = re.compile(
    r"(?:求职意向|目标岗位|意向岗位)(?:改|调|设|换)(?:成|为)\s*[「\"']?([^」\"'。；，,\n]{2,40})"
)


def _serialize_resume_for_llm(doc: ResumeDocument) -> str:
    """将完整简历紧凑序列化为 JSON，使 AI 助手能看见全部模块/条目/要点 ID。"""
    payload = {
        "basics": {
            "name": doc.basics.name,
            "target_role": doc.basics.target_role,
            "location": doc.basics.location,
            "status_line": doc.basics.status_line,
            "tagline": doc.basics.tagline,
        },
        "modules": [
            {
                "id": m.id,
                "type": m.type,
                "title": m.title,
                "visible": m.visible,
                "content": m.content[:300] if m.content else "",
                "items": [
                    {
                        "id": it.id,
                        "title": it.title or it.school or it.category,
                        "role": it.role or it.major,
                        "summary": it.summary[:200] if it.summary else "",
                        "skills_text": it.skills_text[:200] if it.skills_text else "",
                        "bullets": [{"id": b.id, "text": b.text} for b in it.bullets],
                    }
                    for it in m.items
                    if not it.hidden
                ],
            }
            for m in doc.modules
        ],
    }
    return json.dumps(payload, ensure_ascii=False)[:10000]


def _validate_and_sanitize_ops(doc: ResumeDocument, raw_patches: Any) -> list[dict[str, Any]]:
    """校验大模型返回的编辑补丁 ID 真实存在，并强制通过反 AI 扫描味净化。"""
    if not isinstance(raw_patches, list):
        return []
    ops: list[dict[str, Any]] = []
    mod_map = {m.id: m for m in doc.modules}

    for p in raw_patches[:6]:
        if not isinstance(p, dict):
            continue
        op = str(p.get("op") or "").strip()
        suggested_raw = str(p.get("suggested_text") or "").strip()
        if not suggested_raw:
            continue
        suggested, notes = sanitize_resume_bullet(suggested_raw)
        reason = str(p.get("reason") or "").strip() or ("；".join(notes[:2]) or "AI 优化建议")
        op_id = f"op_{uuid.uuid4().hex[:6]}"

        if op == "update_basics":
            field = str(p.get("field") or "target_role")
            if field not in ("target_role", "status_line", "tagline"):
                continue
            orig = getattr(doc.basics, field, "") or ""
            if suggested == orig:
                continue
            label_map = {"target_role": "求职意向", "status_line": "状态说明", "tagline": "个人标语"}
            ops.append(
                {
                    "id": op_id,
                    "op": "update_basics",
                    "field": field,
                    "label": str(p.get("label") or label_map[field]),
                    "original_text": orig,
                    "suggested_text": suggested,
                    "reason": reason,
                }
            )
            continue

        mid = str(p.get("module_id") or "")
        mod = mod_map.get(mid)
        if not mod:
            continue

        if op == "update_module_content":
            if suggested == mod.content:
                continue
            ops.append(
                {
                    "id": op_id,
                    "op": "update_module_content",
                    "module_id": mod.id,
                    "label": str(p.get("label") or f"{mod.title} 正文"),
                    "original_text": mod.content,
                    "suggested_text": suggested,
                    "reason": reason,
                }
            )
            continue

        eid = str(p.get("entry_id") or "")
        entry = next((it for it in mod.items if it.id == eid), None)
        if not entry:
            continue

        if op == "update_entry_summary":
            if suggested == entry.summary:
                continue
            ops.append(
                {
                    "id": op_id,
                    "op": "update_entry_summary",
                    "module_id": mod.id,
                    "entry_id": entry.id,
                    "label": str(p.get("label") or f"{entry.title} 简介"),
                    "original_text": entry.summary,
                    "suggested_text": suggested,
                    "reason": reason,
                }
            )
        elif op == "add_bullet":
            ops.append(
                {
                    "id": op_id,
                    "op": "add_bullet",
                    "module_id": mod.id,
                    "entry_id": entry.id,
                    "label": str(p.get("label") or f"{entry.title} · 新增要点"),
                    "original_text": "",
                    "suggested_text": suggested,
                    "reason": reason,
                }
            )
        elif op == "update_bullet":
            bid = str(p.get("bullet_id") or "")
            bullet = next((b for b in entry.bullets if b.id == bid), None)
            if not bullet or suggested == bullet.text:
                continue
            ops.append(
                {
                    "id": op_id,
                    "op": "update_bullet",
                    "module_id": mod.id,
                    "entry_id": entry.id,
                    "bullet_id": bullet.id,
                    "label": str(p.get("label") or f"{entry.title} · 要点"),
                    "original_text": bullet.text,
                    "suggested_text": suggested,
                    "reason": reason,
                }
            )
    return ops


def _deterministic_edit_ops(doc: ResumeDocument, message: str) -> tuple[list[dict[str, Any]], str]:
    """未配置文本 LLM 时的结构化编辑补丁兜底引擎。"""
    ops: list[dict[str, Any]] = []

    # 1. 识别「把求职意向改成 XXX」
    rm = _TARGET_ROLE_CMD_RE.search(message)
    if rm:
        new_role = rm.group(1).strip()
        ops.append(
            {
                "id": f"op_{uuid.uuid4().hex[:6]}",
                "op": "update_basics",
                "field": "target_role",
                "label": "求职意向",
                "original_text": doc.basics.target_role,
                "suggested_text": new_role,
                "reason": "按你的指令更新求职意向",
            }
        )
        return ops, f"已为你生成求职意向修改预览：**{doc.basics.target_role or '（空）'}** → **{new_role}**，点击下方「采纳」即可生效。"

    # 2. 识别「精简 / 压缩」请求
    wants_compress = any(k in message for k in ("精简", "压缩", "太长", "瘦身", "一页"))
    if wants_compress:
        for mod in doc.modules:
            if not mod.visible:
                continue
            for it in mod.items:
                for b in it.bullets:
                    if len(b.text) < 42:
                        continue
                    comp = _deterministic_rewrite(b.text, "compress")
                    comp, _ = sanitize_resume_bullet(comp)
                    if comp == b.text:
                        comp = re.sub(r"（[^）]{1,12}）", "", comp).strip()
                    if comp != b.text and len(comp) < len(b.text):
                        ops.append(
                            {
                                "id": f"op_{uuid.uuid4().hex[:6]}",
                                "op": "update_bullet",
                                "module_id": mod.id,
                                "entry_id": it.id,
                                "bullet_id": b.id,
                                "label": f"{it.title} · 精简要点",
                                "original_text": b.text,
                                "suggested_text": comp,
                                "reason": f"约精简 {len(b.text) - len(comp)} 字符，保留核心数字与技术词",
                            }
                        )
                        if len(ops) >= 3:
                            break
                if len(ops) >= 3:
                    break
            if len(ops) >= 3:
                break
        if ops:
            return ops, f"已定位 **{len(ops)}** 条偏长要点并生成精简建议，点击「全部采纳」即可一键瘦身。"

    # 3. 通用去套话/源码泄漏净化
    for mod in doc.modules:
        if not mod.visible:
            continue
        for it in mod.items:
            for b in it.bullets:
                b_issues = lint_text(b.text)
                if any(i.category in ("code_leak", "inflated_metric", "ai_buzzword") for i in b_issues):
                    sanitized, notes = sanitize_resume_bullet(b.text)
                    if sanitized != b.text:
                        ops.append(
                            {
                                "id": f"op_{uuid.uuid4().hex[:6]}",
                                "op": "update_bullet",
                                "module_id": mod.id,
                                "entry_id": it.id,
                                "bullet_id": b.id,
                                "label": f"{it.title} · 优化表述",
                                "original_text": b.text,
                                "suggested_text": sanitized,
                                "reason": "；".join(notes[:2]) or "去除套话或内部源码痕迹",
                            }
                        )
                        if len(ops) >= 3:
                            break
    if ops:
        return ops, f"已为你扫描并生成 **{len(ops)}** 条表达优化建议。"
    return [], "当前未配置外部文本模型，已检查全部内容暂未发现明显套话或可压缩句式。你可以在「设置」中接入 DeepSeek / OpenAI / 本地 Ollama 解锁任意自然语言改写。"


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

    # 2. 全文感知改简历 Agent + 真流式回答
    llm = LlmClient(db)
    resume_snapshot = _serialize_resume_for_llm(doc)
    wants_edit = bool(_EDIT_INTENT_RE.search(req.message))

    if wants_edit:
        ops: list[dict[str, Any]] = []
        reply = ""
        if llm.is_text_configured():
            parsed = llm.chat_json(
                "你是 RepoCV 资深简历修改 Agent。你能看到用户完整简历 JSON 摘要与绑定事实。\n"
                "严格禁令：严禁捏造原文没有的数字/公司/学校/指标；严禁出现 .py/.json 等文件名、内部函数名、小样本 100% 或「赋能/闭环/护栏/多维/底座」黑话。\n"
                "输出严格 JSON：\n"
                '{"reply":"简明说明改了什么","patches":[{"op":"update_bullet|add_bullet|update_basics|update_module_content|update_entry_summary",'
                '"field":"target_role|status_line|tagline（仅 update_basics）","module_id":"","entry_id":"","bullet_id":"",'
                '"label":"展示标题","suggested_text":"修改后的内容","reason":"修改理由"}]}。'
                "注意：module_id / entry_id / bullet_id 必须严格来自输入简历摘要。",
                f"当前简历结构与内容：\n{resume_snapshot}\n\n"
                f"体检问题：{'; '.join(f'{i.matched_text}:{i.message}' for i in lint.issues[:6]) or '无'}\n"
                f"已绑定事实：{', '.join(f.title for f in facts[:6]) or '暂无'}\n\n"
                f"用户指令：{req.message}",
                temperature=0.25,
            )
            if isinstance(parsed, dict):
                reply = str(parsed.get("reply") or "").strip()
                raw_patches = parsed.get("patches") or []
                ops = _validate_and_sanitize_ops(doc, raw_patches)

        if not ops:
            ops, fallback_reply = _deterministic_edit_ops(doc, req.message)
            if not reply:
                reply = fallback_reply

        if not reply:
            reply = f"已完成分析并为你生成 **{len(ops)}** 项可直接采纳的修改建议（支持逐条或一键全部采纳，并可 **Ctrl+Z** 撤销）。"

        for idx in range(0, len(reply), 16):
            yield _sse("token", {"delta": reply[idx : idx + 16]})

        if ops:
            yield _sse("patch_batch", {"ops": ops})
        yield _sse("done", {"status": "completed"})
        return

    # 非编辑类提问：已配置模型时走真正逐 token 流式输出
    if llm.is_text_configured():
        history_msgs = [
            {"role": m.role, "content": m.content}
            for m in req.history[-6:]
            if m.role in ("user", "assistant") and m.content.strip()
        ]
        messages = [
            {
                "role": "system",
                "content": (
                    "你是 RepoCV 简历助手。你能看到用户完整简历内容与体检状态。给出简洁务实、工程向的中文建议，"
                    "禁止编造数字，禁止出现「赋能/闭环/护栏/多维/底座」等黑话。"
                ),
            },
            *history_msgs,
            {
                "role": "user",
                "content": (
                    f"【当前简历】\n{resume_snapshot}\n"
                    f"【体检分】{lint.score}，待确认 {lint.unconfirmed_count} 处\n"
                    f"【问题】{'; '.join(f'{i.matched_text}:{i.message}' for i in lint.issues[:5]) or '无'}\n\n"
                    f"我的问题：{req.message}"
                ),
            },
        ]
        streamed_any = False
        for delta in llm.stream_chat(messages, temperature=0.3):
            streamed_any = True
            yield _sse("token", {"delta": delta})
        if streamed_any:
            yield _sse("done", {"status": "completed"})
            return

    lines = [f"已完成当前简历检查（内容分 **{lint.score} 分**）："]
    if lint.unconfirmed_count > 0:
        lines.append(f"• 发现 **{lint.unconfirmed_count} 处【待确认】** 占位指标，正式导出 PDF 前请核实或改为定性表述。")
    warns = [i for i in lint.issues if i.severity == "warning"]
    if warns:
        lines.append(f"• 检出 **{len(warns)} 处** 表达风险（如「{warns[0].matched_text}」）：{warns[0].suggestion}")
    if not warns and lint.unconfirmed_count == 0:
        lines.append("• 当前内容干净无套话与源码泄漏，建议进一步结合目标岗位 JD 检查关键词覆盖。")
    q_low = req.message.lower()
    if any(k in q_low for k in ("一页", "压", "长", "溢出")):
        lines.append("• 可点击上方「排版检查 → 自动微调排版间距」，或直接说「精简冗长要点」让我批量生成压缩建议。")
    if citations:
        lines.append(f"• 本次核验参考了：{'、'.join(c['title'] for c in citations[:3])}。")
    reply = "\n".join(lines)
    for idx in range(0, len(reply), 16):
        yield _sse("token", {"delta": reply[idx : idx + 16]})
    yield _sse("done", {"status": "completed"})
