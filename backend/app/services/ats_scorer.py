"""JD 关键词抽取、四维 ATS 评分与事实库 Top-3 项目排序推荐引擎。"""

from __future__ import annotations

import re
import uuid
from collections import Counter

from sqlalchemy.orm import Session

from app.db.models import CareerArtifact, FactItem, GitRepository, ResumeVersion
from app.schemas.career import AtsDimensionScore, JdMatchReport, RecommendedProjectRank
from app.schemas.resume import ResumeDocument
from app.services.anti_slop_guard import lint_document

# 常见研发 / AI / 架构 / 算法领域技术术语库（保留规范大小写展示）
_KNOWN_TERMS: tuple[str, ...] = (
    "Python",
    "Go",
    "Golang",
    "Java",
    "TypeScript",
    "JavaScript",
    "Rust",
    "C++",
    "SQL",
    "FastAPI",
    "Django",
    "Flask",
    "Spring Boot",
    "Spring",
    "Gin",
    "React",
    "Vue",
    "Next.js",
    "Node.js",
    "Vite",
    "Tailwind",
    "MySQL",
    "PostgreSQL",
    "MongoDB",
    "Redis",
    "Kafka",
    "RabbitMQ",
    "RocketMQ",
    "Elasticsearch",
    "Qdrant",
    "Milvus",
    "FAISS",
    "Docker",
    "Kubernetes",
    "K8s",
    "Linux",
    "Nginx",
    "Prometheus",
    "Grafana",
    "CI/CD",
    "Git",
    "gRPC",
    "RESTful",
    "SSE",
    "WebSocket",
    "LLM",
    "RAG",
    "Agent",
    "LangGraph",
    "LangChain",
    "MCP",
    "Prompt",
    "Function Calling",
    "BM25",
    "Embedding",
    "Rerank",
    "Cross-Encoder",
    "ONNX",
    "PyTorch",
    "CUDA",
    "TensorRT",
    "vLLM",
    "LoRA",
    "微调",
    "量化",
    "高并发",
    "分布式",
    "微服务",
    "缓存",
    "消息队列",
    "异步",
    "事务",
    "锁机制",
    "索引",
    "压测",
    "性能优化",
    "流式",
    "检索增强",
    "向量检索",
    "重排",
    "可观测性",
    "限流",
    "熔断",
    "幂等",
    "容器化",
    "多模态",
    "模型部署",
    "推理加速",
    "ClickHouse",
    "Playwright",
    "数据分析",
    "数据仓库",
    "SQL优化",
    "BI",
    "Tableau",
    "PowerBI",
    "A/B 测试",
    "产品设计",
    "需求分析",
    "PRD",
    "用户增长",
    "转化率",
    "漏斗分析",
    "指标体系",
    "嵌入式",
    "RTOS",
    "FreeRTOS",
    "STM32",
    "ROS2",
    "自动化测试",
    "性能压测",
    "接口测试",
    "Figma",
    "UI/UX",
    "交互设计",
    "设计系统",
)

_STOP_EN = {
    "the", "and", "for", "with", "that", "this", "from", "are", "have", "has",
    "will", "can", "you", "our", "your", "job", "work", "team", "role", "etc",
    "plus", "good", "strong", "using", "based", "data", "code", "high", "api",
    "pdf", "html", "json", "http", "https", "com",
}

_NUMBER_METRIC_RE = re.compile(r"\d+(?:\.\d+)?\s*(?:%|ms|s|秒|分钟|小时|QPS|TPS|FPS|万|千|亿|倍|x|MB|GB|KB|次|个)", re.I)


def extract_jd_keywords(jd_text: str, limit: int = 24) -> list[str]:
    """从 JD 文本中提取高价值中英文技术与能力关键词（按出现频次排序）。"""
    text = jd_text or ""
    low = text.lower()
    counts: Counter[str] = Counter()
    display_map: dict[str, str] = {}

    for term in _KNOWN_TERMS:
        t_low = term.lower()
        if t_low.isascii():
            matches = re.findall(rf"(?<![a-z0-9]){re.escape(t_low)}(?![a-z0-9])", low)
        else:
            matches = re.findall(re.escape(t_low), low)
        if matches:
            key = t_low
            counts[key] += len(matches) * 2
            display_map[key] = term

    # 额外捕获 JD 中的英文专业词/缩写（长度 2-18）
    for m in re.finditer(r"\b([A-Za-z][A-Za-z0-9+#._-]{1,17})\b", text):
        tok = m.group(1)
        t_low = tok.lower()
        if t_low in _STOP_EN or t_low in display_map:
            continue
        if len(tok) <= 2 and not tok.isupper():
            continue
        counts[t_low] += 1
        display_map[t_low] = tok

    # 额外捕获中文岗位能力短语（如“熟悉需求拆解”“精通用户运营”）
    for m in re.finditer(r"(?:熟悉|精通|掌握|具备|擅长)([\u4e00-\u9fa5]{2,6})(?:经验|能力|体系|技能|架构|设计|开发)?", text):
        phrase = m.group(1).strip()
        if phrase in ("常见", "相关", "基本", "良好", "一定", "扎实", "深入", "主流"):
            continue
        if phrase not in display_map:
            counts[phrase] += 1
            display_map[phrase] = phrase

    ordered = [display_map[k] for k, _ in counts.most_common(limit)]
    return ordered


def _doc_visible_text(doc: ResumeDocument) -> str:
    parts: list[str] = [doc.basics.target_role, doc.basics.status_line]
    for mod in doc.modules:
        if not mod.visible:
            continue
        parts.append(mod.title)
        if mod.content:
            parts.append(mod.content)
        for item in mod.items:
            parts.extend(
                [item.title, item.role, item.school, item.major, item.detail, item.category, item.skills_text, item.summary]
            )
            for b in item.bullets:
                parts.append(b.text)
    return "\n".join(p for p in parts if p)


def _match_keyword(kw: str, haystack_low: str) -> bool:
    k_low = kw.lower()
    if k_low.isascii():
        return bool(re.search(rf"(?<![a-z0-9]){re.escape(k_low)}(?![a-z0-9])", haystack_low))
    return k_low in haystack_low


def rank_fact_projects_for_jd(
    db: Session,
    jd_keywords: list[str],
    target_role: str = "",
) -> list[RecommendedProjectRank]:
    """扫描 Layer 1 事实库与 Git 仓库证据，按 JD 匹配度推荐 Top-3 项目。"""
    facts = db.query(FactItem).filter(FactItem.fact_type == "project", FactItem.verification_status != "ignored").all()
    repos = {r.id: r for r in db.query(GitRepository).all()}
    _ = repos

    ranked: list[RecommendedProjectRank] = []
    kw_pool = jd_keywords[:18] or ([target_role] if target_role else [])
    denom = max(1, len(kw_pool))

    for fact in facts:
        content = fact.content_json or {}
        blob = " ".join(
            str(x)
            for x in (
                fact.title,
                fact.source_excerpt,
                content.get("name", ""),
                content.get("summary", ""),
                content.get("role", ""),
                " ".join(str(t) for t in (content.get("tech_stack") or [])),
                " ".join(str(b) for b in (content.get("star_bullets") or [])),
            )
            if x
        )
        blob_low = blob.lower()
        matched = [kw for kw in kw_pool if _match_keyword(kw, blob_low)]
        base_score = int(round(min(1.0, len(matched) / min(denom, 6)) * 82))
        if fact.source_type == "git_repo":
            base_score += 8
        if fact.verification_status == "verified":
            base_score += 6
        if fact.has_unconfirmed_metrics:
            base_score = max(20, base_score - 6)
        score = max(15, min(99, base_score))

        reason = (
            f"命中 {len(matched)} 项 JD 关键词（{'、'.join(matched[:4])}）"
            if matched
            else "可作为综合工程能力与代码落地经验补充"
        )
        if fact.source_type == "git_repo":
            reason += "，有对应代码仓库记录"

        ranked.append(
            RecommendedProjectRank(
                fact_id=fact.id,
                title=fact.title,
                relevance_score=score,
                matched_keywords=matched[:8],
                reason=reason,
                source_ref=fact.source_ref,
            )
        )

    ranked.sort(key=lambda r: (-r.relevance_score, -len(r.matched_keywords), r.title))
    return ranked[:3]


def score_jd_match(
    db: Session,
    resume_row: ResumeVersion,
    jd_text: str,
    target_role: str = "",
    *,
    persist: bool = True,
) -> JdMatchReport:
    """计算目标岗位 JD 与当前简历版本的四维 ATS 匹配分并持久化报告。"""
    doc = ResumeDocument.model_validate(resume_row.document_json)
    full_text = _doc_visible_text(doc)
    full_low = full_text.lower()

    keywords = extract_jd_keywords(jd_text, limit=24)
    matched = [k for k in keywords if _match_keyword(k, full_low)]
    missing = [k for k in keywords if not _match_keyword(k, full_low)]

    # 1. 关键词覆盖（0-100）
    keyword_coverage = int(round((len(matched) / len(keywords)) * 100)) if keywords else 70

    # 2. 量化指标占比（不含 【待确认】 且含真实数字）
    all_bullets = [
        b.text
        for m in doc.modules
        if m.visible
        for it in m.items
        for b in it.bullets
        if b.text.strip()
    ]
    quant_hits = sum(
        1
        for txt in all_bullets
        if "【待确认】" not in txt and "[待确认]" not in txt and _NUMBER_METRIC_RE.search(txt)
    )
    quantification_ratio = int(round((quant_hits / len(all_bullets)) * 100)) if all_bullets else 40
    # 超过 60% 真实量化即可视为优秀，适度曲线映射保持直观
    quant_score = min(100, int(round(quantification_ratio * 1.25))) if all_bullets else 40

    # 3. 排版规范与反 AI 味
    lint = lint_document(doc)
    has_edu = any(m.visible and m.type == "education" and m.items for m in doc.modules)
    has_skill = any(m.visible and m.type == "skills" and m.items for m in doc.modules)
    has_proj_or_exp = any(m.visible and m.type in ("experience", "projects") and m.items for m in doc.modules)
    struct_bonus = 0 if (has_edu and has_skill and has_proj_or_exp) else -10
    layout_norm = max(0, min(100, lint.score + struct_bonus))

    # 4. 岗位定位与前排模块相关度
    front_parts = [doc.basics.target_role]
    if target_role:
        front_parts.append("")
    for m in doc.modules:
        if not m.visible:
            continue
        if m.type == "skills":
            front_parts.extend(it.skills_text for it in m.items)
        elif m.type == "projects":
            for it in m.items[:2]:
                front_parts.append(it.title)
                front_parts.extend(b.text for b in it.bullets)
        elif m.type == "experience":
            for it in m.items[:1]:
                front_parts.append(it.role)
                front_parts.extend(b.text for b in it.bullets)
    front_low = "\n".join(front_parts).lower()
    front_hits = sum(1 for k in keywords[:14] if _match_keyword(k, front_low))
    role_relevance = (
        int(round((front_hits / max(1, min(len(keywords), 14))) * 100)) if keywords else 70
    )
    if target_role and any(w.lower() in doc.basics.target_role.lower() for w in target_role.split() if len(w) >= 2):
        role_relevance = min(100, role_relevance + 10)

    overall = int(
        round(
            keyword_coverage * 0.35
            + quant_score * 0.20
            + layout_norm * 0.20
            + role_relevance * 0.25
        )
    )

    top_projects = rank_fact_projects_for_jd(db, keywords, target_role)

    suggestions: list[str] = []
    if missing:
        suggestions.append(
            f"优先在专业技能或相关项目要点中真实补齐缺失核心词：{'、'.join(missing[:5])}（仅写实际掌握项）。"
        )
    if lint.unconfirmed_count > 0:
        suggestions.append(f"当前存在 {lint.unconfirmed_count} 处【待确认】指标占位符，核实后可提升真实性与机筛稳健度。")
    if quant_score < 65:
        suggestions.append("量化结果占比偏低，建议补充延迟、吞吐、召回率或成本下降等可验证指标。")
    if top_projects:
        suggestions.append(f"建议将「{top_projects[0].title}」置顶于核心项目经历首位，直接对齐 JD 需求。")
    if not suggestions:
        suggestions.append("当前简历与目标岗位匹配度良好，可以直接导出 PDF 投递。")

    report = JdMatchReport(
        overall_score=overall,
        dimensions=AtsDimensionScore(
            keyword_coverage=keyword_coverage,
            quantification_ratio=quant_score,
            layout_norm=layout_norm,
            role_relevance=role_relevance,
            overall=overall,
        ),
        matched_keywords=matched,
        missing_keywords=missing[:12],
        top_projects=top_projects,
        suggestions=suggestions[:5],
    )

    if persist:
        art = CareerArtifact(
            id=f"art_jd_{uuid.uuid4().hex[:10]}",
            resume_id=resume_row.id,
            artifact_type="jd_match",
            jd_text=jd_text,
            payload_json=report.model_dump(),
        )
        db.add(art)
        db.commit()
        report.artifact_id = art.id

    return report
