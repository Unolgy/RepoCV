"""AI 互动模拟面试官服务：基于真实简历、Git 仓库证据与岗位 JD 进行多轮追问、三维度评分与综合复盘。"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy.orm import Session

from app.db.models import GitRepository, MockInterviewSession, ResumeVersion
from app.schemas.career import (
    MockAnswerEvaluation,
    MockInterviewMessage,
    MockInterviewReport,
    MockInterviewSessionRead,
    MockInterviewStartRequest,
)
from app.services.llm_client import LlmClient

_TECH_TOKEN_RE = re.compile(r"[A-Za-z][A-Za-z0-9+#._-]{1,24}")
_NUMBER_METRIC_RE = re.compile(
    r"\d+(?:\.\d+)?\s*(?:%|ms|s|秒|分钟|小时|qps|tps|rps|倍|万|千|条|次|人|页|并发|gb|mb|kb|px|pt)",
    re.IGNORECASE,
)
_REASONING_MARKERS = (
    "因为",
    "权衡",
    "对比",
    "取舍",
    "降级",
    "超时",
    "缓存",
    "锁",
    "索引",
    "并发",
    "队列",
    "重试",
    "幂等",
    "限流",
    "回滚",
    "监控",
    "排查",
    "瓶颈",
    "延迟",
    "吞吐",
    "解耦",
    "异步",
    "事务",
    "一致性",
    "幻觉",
    "召回",
    "分块",
    "向量",
)
_STRUCTURE_MARKERS = (
    "背景",
    "痛点",
    "目标",
    "方案",
    "做法",
    "实现",
    "结果",
    "收益",
    "复盘",
    "首先",
    "其次",
    "最后",
    "第一",
    "第二",
    "第三",
    "因此",
    "所以",
    "总结",
)
_STOP_WORDS = {
    "the",
    "and",
    "for",
    "with",
    "from",
    "that",
    "this",
    "api",
    "app",
    "web",
    "dev",
    "git",
    "url",
    "http",
    "https",
    "com",
    "org",
    "net",
    "json",
    "html",
    "css",
    "src",
}

_ROUND_TOPICS = [
    "项目定位与开场深挖",
    "架构权衡与底层原理",
    "线上排障与边界场景",
    "岗位场景题与工程复盘",
    "性能优化与扩展性设计",
    "团队协作与技术决策",
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _strip_md(text: str) -> str:
    return re.sub(r"\*\*([^*]+)\*\*", r"\1", text or "").strip()


def _clamp_score(val: Any, default: int = 72) -> int:
    try:
        num = int(round(float(val)))
        return max(0, min(100, num))
    except (TypeError, ValueError):
        return default


def _build_interview_context(db: Session, resume_row: ResumeVersion) -> dict[str, Any]:
    """抽取候选人简历核心项目、技能与已绑定 Git 仓库证据。"""
    doc = resume_row.document_json or {}
    basics = doc.get("basics") or {}
    modules = doc.get("modules") or []

    experiences: list[dict[str, Any]] = []
    skills_text: list[str] = []

    for mod in modules:
        if not mod.get("visible", True):
            continue
        mod_type = str(mod.get("type") or "")
        if mod_type in {"project", "experience", "internship", "work"}:
            for entry in mod.get("entries") or []:
                bullets = [_strip_md(str(b.get("text") or "")) for b in (entry.get("bullets") or [])]
                bullets = [b for b in bullets if b]
                title = _strip_md(str(entry.get("title") or "")).strip()
                if title:
                    experiences.append(
                        {
                            "title": title,
                            "role": _strip_md(str(entry.get("subtitle") or "")),
                            "date": str(entry.get("date_range") or ""),
                            "bullets": bullets[:4],
                            "kind": "项目" if mod_type == "project" else "经历",
                        }
                    )
        elif mod_type == "skills":
            content = _strip_md(str(mod.get("content") or ""))
            if content:
                skills_text.append(content)

    # 读取已深读的 Git 仓库证据（最多 3 个）
    repo_rows = (
        db.query(GitRepository)
        .filter(GitRepository.deep_read_status.in_(["done", "completed", "success"]))
        .order_by(GitRepository.last_scanned_at.desc())
        .limit(3)
        .all()
    )
    repos: list[dict[str, Any]] = []
    for r in repo_rows:
        ev = r.evidence_json or {}
        langs = list((r.languages_json or {}).keys())[:5]
        repos.append(
            {
                "name": r.full_name,
                "languages": langs,
                "summary": str(ev.get("summary") or r.readme_excerpt or "")[:240],
                "metrics": ev.get("metrics") or [],
            }
        )

    return {
        "candidate_name": str(basics.get("name") or "候选人"),
        "resume_role": str(basics.get("target_role") or resume_row.target_role or "研发工程师"),
        "experiences": experiences[:5],
        "skills": "；".join(skills_text)[:600],
        "repos": repos,
    }


def _extract_tech_tokens(text: str) -> list[str]:
    found: list[str] = []
    seen: set[str] = set()
    for m in _TECH_TOKEN_RE.findall(text or ""):
        low = m.lower()
        if low in _STOP_WORDS or low in seen or len(m) < 2:
            continue
        seen.add(low)
        found.append(m)
    return found


def _topic_for_round(round_num: int) -> str:
    idx = max(0, min(len(_ROUND_TOPICS) - 1, round_num - 1))
    return _ROUND_TOPICS[idx]


def _pick_project_for_round(ctx: dict[str, Any], round_num: int) -> dict[str, Any]:
    exps = ctx.get("experiences") or []
    if not exps:
        return {
            "title": "核心代表项目",
            "role": "",
            "bullets": [],
            "kind": "项目",
        }
    if round_num <= 2:
        return exps[0]
    if round_num == 3:
        return exps[0]
    return exps[1] if len(exps) > 1 else exps[0]


def _deterministic_question(
    ctx: dict[str, Any],
    company: str,
    target_role: str,
    jd_text: str,
    difficulty: str,
    round_num: int,
) -> tuple[str, str]:
    """离线状态下生成紧扣候选人真实项目与技术栈的面试题。"""
    topic = _topic_for_round(round_num)
    proj = _pick_project_for_round(ctx, round_num)
    title = proj["title"]
    bullets = proj.get("bullets") or []
    first_bullet = bullets[0] if bullets else ""
    tech_hints = _extract_tech_tokens(" ".join(bullets) + " " + ctx.get("skills", ""))[:4]
    jd_tokens = _extract_tech_tokens(jd_text)[:3]
    stack_str = " / ".join(tech_hints[:2]) if tech_hints else "核心技术栈"
    hard_prefix = "（压力追问）" if difficulty == "hard" else ""

    comp_label = f"{company} " if company else ""
    role_label = target_role or ctx.get("resume_role") or "研发岗位"

    if round_num == 1:
        opening = (
            f"你好！今天这场模拟面试对应 **{comp_label}{role_label}** 岗位，共围绕你的真实简历与工程细节进行多轮深挖。\n\n"
            f"先切入你的代表{proj['kind']}：**{title}**。"
        )
        if first_bullet:
            q = (
                f"{opening}\n\n你在简历里提到：「{first_bullet[:88]}」。"
                f"{hard_prefix}请用 **1 分钟左右**讲清：当时最核心的业务/技术痛点是什么？"
                "你具体负责哪一块？最终为什么选了现在的方案而不是更简单的替代做法？"
            )
        else:
            q = (
                f"{opening}\n\n{hard_prefix}请简明介绍它的核心目标、你在其中的具体分工，"
                "以及你觉得最有含金量的一项工程成果。"
            )
        return topic, q

    if round_num == 2:
        if difficulty == "hard":
            q = (
                f"继续深挖 **{title}** 的底层实现：你用到 **{stack_str}** 这一组合。"
                "如果要求把**延迟再压低一半**或**并发翻 5 倍**，当前架构最先暴露的瓶颈会在哪一层？"
                "你会怎么做取舍和改造？"
            )
        else:
            q = (
                f"关于 **{title}** 的架构设计：你在方案里涉及 **{stack_str}**。"
                "当时做技术选型时对比过哪些候选方案？各有什么优缺点，最终依据什么指标拍板？"
            )
        return topic, q

    if round_num == 3:
        q = (
            f"进入线上排障与边界场景（关联 **{title}**）：假设上线后突然出现"
            "**局部超时飙升、外部依赖返回异常或结果不稳定**，"
            "你如何利用日志/指标在 **5 分钟内定位根因**？会提前设计哪些兜底或降级手段防止雪崩？"
        )
        return topic, q

    jd_focus = f"（JD 关键词：{' / '.join(jd_tokens)}）" if jd_tokens else ""
    if round_num == 4:
        q = (
            f"结合 **{role_label}** 的实际需求{jd_focus}，回到 **{title}** 做一次工程复盘："
            "如果今天由你从零重做这个系统，哪 **2 个设计决定**你会直接推翻重来？原因是什么？"
        )
        return topic, q

    q = (
        f"围绕 **{title}** 的可扩展性与协作：假设下个季度需求量翻倍且多人并行迭代，"
        "你会先补齐哪项自动化校验、监控告警或接口契约来保障质量？"
    )
    return topic, q


def _deterministic_evaluate(
    answer: str,
    ctx: dict[str, Any],
    jd_text: str,
    round_num: int,
) -> MockAnswerEvaluation:
    """离线可解释三维度评估器（不编造任何候选人指标）。"""
    clean = (answer or "").strip()
    length = len(clean)
    proj = _pick_project_for_round(ctx, round_num)
    proj_tokens = {
        t.lower()
        for t in _extract_tech_tokens(" ".join(proj.get("bullets") or []) + " " + ctx.get("skills", "") + " " + jd_text)
    }
    ans_tokens = {t.lower() for t in _extract_tech_tokens(clean)}
    matched_tech = sorted(proj_tokens & ans_tokens)

    reasoning_hits = [w for w in _REASONING_MARKERS if w in clean]
    structure_hits = [w for w in _STRUCTURE_MARKERS if w in clean]
    metric_hits = _NUMBER_METRIC_RE.findall(clean)
    sentence_cnt = len([s for s in re.split(r"[。！？；;\n]+", clean) if s.strip()])

    # 1. 技术深度
    tech_depth = 52
    tech_depth += min(24, len(matched_tech) * 8)
    tech_depth += min(18, len(reasoning_hits) * 5)
    if length >= 90:
        tech_depth += 6
    if length < 25:
        tech_depth = min(tech_depth, 48)
    tech_depth = _clamp_score(tech_depth)

    # 2. 表达结构
    structure = 48
    structure += min(22, len(structure_hits) * 7)
    structure += min(16, sentence_cnt * 4)
    if 60 <= length <= 420:
        structure += 12
    elif length > 420:
        structure += 6
    elif length < 25:
        structure = min(structure, 45)
    structure = _clamp_score(structure)

    # 3. 证据匹配
    evidence_match = 50
    evidence_match += min(26, len(metric_hits) * 13)
    evidence_match += min(18, len(matched_tech) * 6)
    if any(k in clean for k in ("测试", "压测", "基准", "对比", "日志", "指标", "监控", "线上")):
        evidence_match += 6
    if length < 25:
        evidence_match = min(evidence_match, 46)
    evidence_match = _clamp_score(evidence_match)

    overall = _clamp_score(tech_depth * 0.4 + structure * 0.3 + evidence_match * 0.3)

    strengths: list[str] = []
    gaps: list[str] = []

    if matched_tech:
        strengths.append(f"点出了项目相关的关键技术词：{'、'.join(matched_tech[:4])}。")
    if metric_hits:
        strengths.append(f"主动给出了量化支撑（{metric_hits[0]}），说服力较强。")
    if structure_hits or sentence_cnt >= 3:
        strengths.append("回答具备分点或因果层次，便于面试官跟进核心思路。")
    if not strengths:
        strengths.append("直接正面回应了问题主题，没有明显跑题。")

    if len(metric_hits) == 0:
        gaps.append("缺少改动前后的量化对比数据（如耗时、成功率、吞吐量变化）。")
    if len(reasoning_hits) < 2:
        gaps.append("缺少对方案权衡与底层原因的解释，容易让面试官感觉停留在“用了什么”。")
    if not any(w in clean for w in ("失败", "超时", "异常", "降级", "回滚", "兜底", "边界")):
        gaps.append("未覆盖异常/边界兜底方案，高阶技术面通常会追问稳定性。")
    if length < 50:
        gaps.append("回答偏短，建议按「背景痛点 → 关键选型权衡 → 实测结果」展开到 100–200 字。")

    first_bullet = (proj.get("bullets") or [""])[0]
    hint_bullet = f"（可紧扣你简历中提到的要点：{first_bullet[:56]}）" if first_bullet else ""
    improved = (
        f"建议按 STAR 结构重构答法{hint_bullet}：\n"
        f"1. **背景痛点**：当时在 **{proj['title']}** 中面临的具体瓶颈是【补充真实触发场景】；\n"
        f"2. **方案与权衡**：对比备选方案后选择当前技术路线，原因是它在延迟、复杂度与可维护性之间更匹配；同时针对超时/异常补齐了降级与校验机制；\n"
        f"3. **量化结果**：上线/实测后关键指标从【待补充改造前数据】改善到【待补充改造后数据】。"
    )

    follow_up_hint = (
        "下一轮建议主动交代你做选型时放弃了哪个备选方案，并把改动前后的数据口径说清楚。"
    )

    return MockAnswerEvaluation(
        tech_depth=tech_depth,
        structure=structure,
        evidence_match=evidence_match,
        overall=overall,
        strengths=strengths[:3],
        gaps=gaps[:3],
        improved_answer=improved,
        follow_up_hint=follow_up_hint,
    )


def _build_final_report(messages: list[dict[str, Any]]) -> MockInterviewReport:
    """汇总所有已评估回答生成综合面试复盘报告。"""
    evals = [
        m["evaluation"]
        for m in messages
        if m.get("role") == "candidate" and isinstance(m.get("evaluation"), dict)
    ]
    if not evals:
        return MockInterviewReport(
            overall_score=0,
            avg_tech_depth=0,
            avg_structure=0,
            avg_evidence_match=0,
            answered_rounds=0,
            verdict="本次尚未提交回答，建议至少完成 2 轮项目深挖后再查看综合评估。",
            top_strengths=[],
            priority_fixes=["先完成至少 1 轮项目痛点与方案权衡陈述。"],
            recommended_drills=["按「背景 → 选型权衡 → 异常兜底 → 量化结果」练习开场 1 分钟陈述。"],
        )

    avg_tech = _clamp_score(sum(e.get("tech_depth", 0) for e in evals) / len(evals))
    avg_struct = _clamp_score(sum(e.get("structure", 0) for e in evals) / len(evals))
    avg_ev = _clamp_score(sum(e.get("evidence_match", 0) for e in evals) / len(evals))
    overall = _clamp_score(avg_tech * 0.4 + avg_struct * 0.3 + avg_ev * 0.3)

    if overall >= 85:
        verdict = "整体表现扎实，项目证据与结构感较强，具备冲击核心岗位的竞争力。"
    elif overall >= 72:
        verdict = "基本盘不错，若能补强量化指标对比与异常兜底细节，拿面评强通过会更稳。"
    else:
        verdict = "回答仍偏概述化，建议重点打磨核心项目的选型权衡、排障链路与真实数据。"

    seen_s: list[str] = []
    seen_g: list[str] = []
    for e in evals:
        for s in e.get("strengths") or []:
            if s and s not in seen_s:
                seen_s.append(str(s))
        for g in e.get("gaps") or []:
            if g and g not in seen_g:
                seen_g.append(str(g))

    drills: list[str] = []
    if avg_ev < 78:
        drills.append("为每个核心项目整理 2 组「改造前 vs 改造后」的真实压测或线上指标。")
    if avg_tech < 78:
        drills.append("针对核心依赖准备「为什么选它而不是替代方案」及「并发翻 5 倍的瓶颈点」。")
    if avg_struct < 78:
        drills.append("练习 60 秒结论先行回答法：先抛结果，再讲 2–3 个关键动作与取舍。")
    if not drills:
        drills.append("尝试切换到「大厂深挖」强度再练一轮，重点演练线上故障排障。")

    return MockInterviewReport(
        overall_score=overall,
        avg_tech_depth=avg_tech,
        avg_structure=avg_struct,
        avg_evidence_match=avg_ev,
        answered_rounds=len(evals),
        verdict=verdict,
        top_strengths=seen_s[:4],
        priority_fixes=seen_g[:4],
        recommended_drills=drills[:3],
    )


def _to_session_read(row: MockInterviewSession) -> MockInterviewSessionRead:
    messages: list[MockInterviewMessage] = []
    for m in row.messages_json or []:
        ev = m.get("evaluation")
        eval_obj = MockAnswerEvaluation.model_validate(ev) if isinstance(ev, dict) else None
        messages.append(
            MockInterviewMessage(
                id=str(m.get("id") or uuid4().hex[:8]),
                role="interviewer" if m.get("role") == "interviewer" else "candidate",
                round=int(m.get("round") or 1),
                question_type=str(m.get("question_type") or ""),
                content=str(m.get("content") or ""),
                evaluation=eval_obj,
                created_at=str(m.get("created_at") or _now_iso()),
            )
        )
    report_raw = row.report_json or {}
    report = MockInterviewReport.model_validate(report_raw) if report_raw else None
    difficulty = "hard" if row.difficulty == "hard" else "normal"
    status = "completed" if row.status == "completed" else "in_progress"
    return MockInterviewSessionRead(
        id=row.id,
        resume_id=row.resume_id,
        company=row.company,
        target_role=row.target_role,
        jd_text=row.jd_text,
        difficulty=difficulty,
        status=status,
        current_round=row.current_round,
        max_rounds=row.max_rounds,
        messages=messages,
        report=report,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _summarize_context_for_llm(ctx: dict[str, Any], company: str, target_role: str, jd_text: str) -> str:
    lines = [
        f"目标公司：{company or '未指定'}",
        f"目标岗位：{target_role or ctx.get('resume_role')}",
    ]
    if jd_text.strip():
        lines.append(f"岗位 JD（节选）：{jd_text.strip()[:600]}")
    if ctx.get("skills"):
        lines.append(f"技能栈：{ctx['skills'][:350]}")
    lines.append("核心项目/经历：")
    for idx, exp in enumerate(ctx.get("experiences") or [], 1):
        lines.append(f"{idx}. {exp['title']}（{exp['role']}）")
        for b in exp.get("bullets") or []:
            lines.append(f"   - {b[:140]}")
    if ctx.get("repos"):
        lines.append("已读取 Git 仓库证据：")
        for repo in ctx["repos"]:
            lines.append(
                f"- {repo['name']}（{'/'.join(repo['languages'])}）：{repo['summary'][:140]}"
            )
    return "\n".join(lines)


def start_mock_interview(
    db: Session,
    resume_row: ResumeVersion,
    req: MockInterviewStartRequest,
) -> MockInterviewSessionRead:
    """发起一场新的多轮 AI 互动模拟面试。"""
    ctx = _build_interview_context(db, resume_row)
    target_role = req.target_role.strip() or ctx.get("resume_role") or "研发工程师"
    company = req.company.strip()

    topic, first_q = _deterministic_question(
        ctx, company, target_role, req.jd_text, req.difficulty, 1
    )

    llm = LlmClient(db)
    if llm.is_text_configured():
        sys_prompt = (
            "你是一位资深一线技术面试官，正在进行真实的多轮技术面试。"
            "严格基于候选人简历与仓库证据提问，绝不编造不存在的项目或指标。"
            "只返回合法 JSON：{\"greeting\": \"1句简短专业开场\", \"question\": \"具体的第1轮面试问题（可用 **加粗** 突出关键词，120字内）\"}。"
        )
        style_hint = "追问尖锐，直切底层原理与瓶颈" if req.difficulty == "hard" else "友好专业，聚焦项目痛点与方案权衡"
        user_prompt = (
            f"面试风格：{style_hint}\n"
            f"{_summarize_context_for_llm(ctx, company, target_role, req.jd_text)}\n"
            f"请提出第 1 轮（{topic}）开场问题。"
        )
        res = llm.chat_json(sys_prompt, user_prompt, temperature=0.35)
        if res and str(res.get("question") or "").strip():
            greeting = str(res.get("greeting") or "").strip()
            q_body = str(res["question"]).strip()
            first_q = f"{greeting}\n\n{q_body}" if greeting else q_body

    msg = {
        "id": f"m_{uuid4().hex[:8]}",
        "role": "interviewer",
        "round": 1,
        "question_type": topic,
        "content": first_q,
        "evaluation": None,
        "created_at": _now_iso(),
    }

    row = MockInterviewSession(
        id=f"mi_{uuid4().hex[:10]}",
        resume_id=resume_row.id,
        company=company,
        target_role=target_role,
        jd_text=req.jd_text.strip(),
        difficulty=req.difficulty,
        status="in_progress",
        current_round=1,
        max_rounds=req.max_rounds,
        messages_json=[msg],
        report_json={},
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _to_session_read(row)


def submit_mock_answer(
    db: Session,
    session_row: MockInterviewSession,
    answer_text: str,
) -> MockInterviewSessionRead:
    """提交本轮回答、生成三维度评估卡片，并自动追问下一轮或输出终局报告。"""
    if session_row.status == "completed":
        return _to_session_read(session_row)

    resume_row = db.get(ResumeVersion, session_row.resume_id)
    if not resume_row:
        raise ValueError("关联的简历版本不存在")

    ctx = _build_interview_context(db, resume_row)
    current_round = int(session_row.current_round)
    max_rounds = int(session_row.max_rounds)
    is_final_round = current_round >= max_rounds
    messages = list(session_row.messages_json or [])

    # 默认离线评估 + 下一题
    evaluation = _deterministic_evaluate(answer_text, ctx, session_row.jd_text, current_round)
    next_topic, next_q = _deterministic_question(
        ctx,
        session_row.company,
        session_row.target_role,
        session_row.jd_text,
        session_row.difficulty,
        current_round + 1,
    )

    llm = LlmClient(db)
    if llm.is_text_configured():
        history_snippet = "\n".join(
            f"[{'面试官' if m.get('role') == 'interviewer' else '候选人'} 第{m.get('round')}轮] {str(m.get('content') or '')[:260]}"
            for m in messages[-6:]
        )
        sys_prompt = (
            "你是一位资深一线技术面试官兼面试教练。请根据简历证据、历史问答与候选人本轮回答给出客观评估。"
            "绝不编造候选人未提供的数据（缺失处用【待补充数据】标注）。"
            "只返回合法 JSON："
            "{"
            "\"evaluation\": {"
            "\"tech_depth\": 0-100整数, \"structure\": 0-100整数, \"evidence_match\": 0-100整数, \"overall\": 0-100整数, "
            "\"strengths\": [\"1-3条具体亮点\"], \"gaps\": [\"1-3条具体漏洞\"], "
            "\"improved_answer\": \"可直接照着说的改进示范（可用 **加粗**）\", \"follow_up_hint\": \"1句复盘提示\""
            "}, "
            "\"next_question\": \"下一轮追问（120字内，如果是最后一轮留空字符串）\""
            "}。"
        )
        user_prompt = (
            f"{_summarize_context_for_llm(ctx, session_row.company, session_row.target_role, session_row.jd_text)}\n\n"
            f"历史对话：\n{history_snippet}\n\n"
            f"候选人第 {current_round} 轮回答：\n{answer_text.strip()[:1200]}\n\n"
            f"{'本轮已是最后一轮，next_question 留空即可。' if is_final_round else f'请顺着回答中的细节或漏洞给出第 {current_round + 1} 轮（{next_topic}）追问。'}"
        )
        res = llm.chat_json(sys_prompt, user_prompt, temperature=0.3)
        if res and isinstance(res.get("evaluation"), dict):
            ev_raw = res["evaluation"]
            tech = _clamp_score(ev_raw.get("tech_depth"), evaluation.tech_depth)
            struct = _clamp_score(ev_raw.get("structure"), evaluation.structure)
            ev_match = _clamp_score(ev_raw.get("evidence_match"), evaluation.evidence_match)
            overall = _clamp_score(ev_raw.get("overall"), round(tech * 0.4 + struct * 0.3 + ev_match * 0.3))
            strengths = [str(s).strip() for s in (ev_raw.get("strengths") or []) if str(s).strip()][:3]
            gaps = [str(g).strip() for g in (ev_raw.get("gaps") or []) if str(g).strip()][:3]
            improved = str(ev_raw.get("improved_answer") or "").strip() or evaluation.improved_answer
            follow_hint = str(ev_raw.get("follow_up_hint") or "").strip() or evaluation.follow_up_hint
            evaluation = MockAnswerEvaluation(
                tech_depth=tech,
                structure=struct,
                evidence_match=ev_match,
                overall=overall,
                strengths=strengths or evaluation.strengths,
                gaps=gaps or evaluation.gaps,
                improved_answer=improved,
                follow_up_hint=follow_hint,
            )
            llm_next_q = str(res.get("next_question") or "").strip()
            if llm_next_q and not is_final_round:
                next_q = llm_next_q

    cand_msg = {
        "id": f"m_{uuid4().hex[:8]}",
        "role": "candidate",
        "round": current_round,
        "question_type": _topic_for_round(current_round),
        "content": answer_text.strip(),
        "evaluation": evaluation.model_dump(),
        "created_at": _now_iso(),
    }
    messages.append(cand_msg)

    if is_final_round:
        report = _build_final_report(messages)
        messages.append(
            {
                "id": f"m_{uuid4().hex[:8]}",
                "role": "interviewer",
                "round": current_round,
                "question_type": "面试总结",
                "content": f"感谢完成全部 **{max_rounds} 轮**模拟面试！综合评分 **{report.overall_score} 分**，下方已生成完整复盘报告。",
                "evaluation": None,
                "created_at": _now_iso(),
            }
        )
        session_row.status = "completed"
        session_row.report_json = report.model_dump()
    else:
        session_row.current_round = current_round + 1
        messages.append(
            {
                "id": f"m_{uuid4().hex[:8]}",
                "role": "interviewer",
                "round": current_round + 1,
                "question_type": next_topic,
                "content": next_q,
                "evaluation": None,
                "created_at": _now_iso(),
            }
        )

    session_row.messages_json = messages
    session_row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(session_row)
    return _to_session_read(session_row)


def finish_mock_interview(
    db: Session,
    session_row: MockInterviewSession,
) -> MockInterviewSessionRead:
    """提前结束模拟面试并生成综合复盘报告。"""
    if session_row.status == "completed" and session_row.report_json:
        return _to_session_read(session_row)
    messages = list(session_row.messages_json or [])
    report = _build_final_report(messages)
    messages.append(
        {
            "id": f"m_{uuid4().hex[:8]}",
            "role": "interviewer",
            "round": int(session_row.current_round),
            "question_type": "提前结项",
            "content": f"本次模拟面试已结束（完成 **{report.answered_rounds} 轮**有效回答），综合评分 **{report.overall_score} 分**，可参考下方报告逐项补强。",
            "evaluation": None,
            "created_at": _now_iso(),
        }
    )
    session_row.messages_json = messages
    session_row.report_json = report.model_dump()
    session_row.status = "completed"
    session_row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(session_row)
    return _to_session_read(session_row)


def list_mock_interviews(db: Session, resume_id: str | None = None) -> list[MockInterviewSessionRead]:
    """查询历史模拟面试会话列表。"""
    q = db.query(MockInterviewSession)
    if resume_id:
        q = q.filter(MockInterviewSession.resume_id == resume_id)
    rows = q.order_by(MockInterviewSession.updated_at.desc()).limit(30).all()
    return [_to_session_read(r) for r in rows]


def get_mock_interview(db: Session, session_id: str) -> MockInterviewSessionRead | None:
    """查询单场模拟面试详情。"""
    row = db.get(MockInterviewSession, session_id)
    return _to_session_read(row) if row else None
