"""求职闭环服务：JD 定向 1/2 页派生改写、Boss/微信开场白、面试深挖防坑题库。"""

from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import CareerArtifact, FactItem, GitRepository, ResumeVersion
from app.schemas.career import (
    HrOpenerRequest,
    HrOpenerResponse,
    InterviewPrepRequest,
    InterviewPrepResponse,
    InterviewQuestion,
    ProjectInterviewGroup,
    TailorResumeRequest,
    TailorResumeResponse,
)
from app.schemas.resume import BulletItem, ResumeDocument, ResumeEntryItem, ResumeModule, StyleConfig
from app.services.anti_slop_guard import enrich_document_diagnostics
from app.services.ats_scorer import extract_jd_keywords, score_jd_match
from app.services.git_agent import sanitize_resume_bullet
from app.services.llm_client import LlmClient

_NUMBER_RE = re.compile(r"\d+(?:\.\d+)?\s*(?:%|ms|s|QPS|TPS|FPS|万|千|倍|x)", re.I)

# 技术栈 → 底层原理/架构权衡/故障边界深挖题模板（离线无 LLM 时保证高质量落地）
_TECH_QUESTION_BANK: list[tuple[tuple[str, ...], list[tuple[str, str, str, str]]]] = [
    (
        ("rag", "bm25", "向量", "重排", "embedding", "cross-encoder", "qdrant", "milvus"),
        [
            (
                "为什么同时采用 BM25 与向量双路召回，而不是只用单路向量检索？",
                "检索架构权衡",
                "考察是否真正理解关键词精确匹配与语义泛化的互补边界。",
                "从专有名词/错误码/缩写易被向量稀释、而纯关键词漏掉同义改写切入；说明双路合并（如 RRF 或加权）后为何还需 Cross-Encoder 精排压缩误召回。",
            ),
            (
                "文档切片粒度怎么定的？跨段落或表格内容被截断怎么处理？",
                "数据工程细节",
                "核验项目是否为真实工程落地而非调库 Demo。",
                "说明按标题层级+固定重叠窗口（overlap）动态切分策略，以及表格转 Markdown 或父子块（Parent-Child）召回方案，并坦诚说明仍存在的长表边界问题。",
            ),
            (
                "线上回答出现幻觉或越权召回其他部门文档时如何定位和止损？",
                "安全与评测边界",
                "区分只会写流程和能保障企业级可用性的候选人。",
                "强调检索前先做文档级 ACL 过滤（而非生成后再遮罩），回答强绑原文引用片段方便人工核验，并将低置信度提问回退为“未找到依据”。",
            ),
        ],
    ),
    (
        ("redis", "缓存", "lua", "秒杀", "超卖", "限流"),
        [
            (
                "为什么用 Redis Lua 脚本做库存预扣？它能解决分布式集群下所有并发问题吗？",
                "并发与原子性",
                "考察 Redis 单线程执行模型与 Cluster 跨 Slot 限制。",
                "说明 Lua 脚本保证“读库存-校验-扣减”原子性，避免网络往返间隙超卖；同时指出在 Redis Cluster 下需保证相关 key 同 hash tag，并配合幂等表兜底。",
            ),
            (
                "热点 Key 击穿或 Redis 突发不可用时，读链路如何降级保护数据库？",
                "高可用与容错",
                "面试官高频追问的缓存雪崩/击穿/穿透实战。",
                "给出本地二级缓存（短 TTL）、互斥锁/Singleflight 回源、空值或布隆过滤器防穿透，以及数据库端限流兜底方案。",
            ),
            (
                "多级缓存下如何保证版本号增量订阅与数据库最终一致性？",
                "一致性权衡",
                "核验对缓存更新时序和异常补偿的理解深度。",
                "说明先更新 DB 再失效/推送版本号的顺序选择，分析延迟双删或 binlog/消息队列异步驱动刷新的取舍，明确可接受的毫秒级最终一致窗口。",
            ),
        ],
    ),
    (
        ("kafka", "异步", "削峰", "死信", "消息队列", "rabbitmq"),
        [
            (
                "Kafka 消费端出现重复投递或消费者宕机时，如何确保业务只生效一次？",
                "消息可靠性",
                "考察幂等设计与 offset 提交时机。",
                "区分至少一次投递语义与业务幂等：说明落库前做唯一业务键去重/状态机校验，并在 DB 事务成功后手动提交 offset。",
            ),
            (
                "大促或批量任务高峰导致队列积压，你会按什么顺序排查和扩容？",
                "线上排障能力",
                "验证真实压测与瓶颈定位思路。",
                "先看消费延迟、单条处理耗时与下游 DB 连接池是否打满，再权衡横向增加消费者（不超过分区数）或批量异步刷盘与降级非核心步骤。",
            ),
            (
                "死信队列里的超时关单或失败任务如何补偿，避免库存泄漏或状态悬挂？",
                "故障补偿机制",
                "考察完整异常闭环意识（口语表述）。",
                "说明指数退避重试次数上限、告警通知人工介入渠道，以及定时对账任务扫描中间态订单回补库存。",
            ),
        ],
    ),
    (
        ("fastapi", "sse", "流式", "ttft", "缓存", "uvicorn"),
        [
            (
                "FastAPI 中同期运行 CPU 密集任务或同步阻塞 SDK 时，为什么会拖慢所有并发请求？",
                "异步运行时原理",
                "核验对 asyncio 事件循环机制的掌握。",
                "解释 `async def` 直接跑在事件循环线程，阻塞调用会饿死其他协程；说明 I/O 用异步客户端、阻塞逻辑放线程池或独立 worker 进程。",
            ),
            (
                "SSE 长连接在前端主动断开或经过 Nginx 反向代理时，有哪些容易踩的坑？",
                "协议与部署细节",
                "辨别是否真实部署过流式推理接口。",
                "说明需关闭代理缓冲（`X-Accel-Buffering: no`）、定期发送心跳注释防空闲超时、并监听客户端断连立即取消上游 LLM 生成省下 Token。",
            ),
            (
                "如何监控并进一步压低流式问答的首字延迟（TTFT）？",
                "性能优化思路",
                "考察端到端延迟拆解能力。",
                "把 TTFT 拆解为路由/鉴权、检索召回、上下文拼接与模型 Prefill 四个阶段埋点定位瓶颈，通过语义缓存、精简 Prompt 与并行检索压缩耗时。",
            ),
        ],
    ),
    (
        ("onnx", "量化", "int8", "推理", "视觉", "检测", "yolo", "pytorch"),
        [
            (
                "模型做 INT8 量化后精度掉点怎么定位？PTQ 和 QAT 怎么选？",
                "推理量化权衡",
                "考察模型部署时的精度/速度平衡能力。",
                "说明先做逐层敏感度分析，对检测头/归一化等敏感层保留 FP16 混合精度；数据充足优先 QAT，快速上线用校准集较好的 PTQ。",
            ),
            (
                "在 CPU 工控机上跑批量推理时，为什么有时 batch_size 增大反而更慢？",
                "硬件与部署调优",
                "验证实际端侧压测经验。",
                "分析 L2/L3 缓存抖动、多线程调度争抢与内存拷贝开销，说明需结合 ONNX Runtime 的 intra_op/inter_op 线程数调优并实测最佳 batch。",
            ),
            (
                "产线出现漏检或误报漂移时，如何收集难例并低成本迭代？",
                "工程迭代机制",
                "看候选人是否具备上线后持续治理视角。",
                "说明结合复核工具记录低置信度与人工改标样本，分层回流训练集做定向微调，并用独立回归集验证无明显退化。",
            ),
        ],
    ),
]

_GENERIC_PROJECT_QUESTIONS: list[tuple[str, str, str, str]] = [
    (
        "如果从零重做这个项目，你会保留哪一项设计，最想改掉哪一项早期妥协？",
        "架构权衡反思",
        "考察真实 ownership 与工程复盘深度。",
        "选择一个具体模块对比当时选型约束（时间/资源/数据量）与现状瓶颈，说明重做后的具体改造方向和取舍成本。",
    ),
    (
        "这个项目中最难排查的一次 bug 或性能瓶颈是什么？怎么最终定位到的？",
        "问题排查能力",
        "区分亲手写代码的人与只看简介的人。",
        "按「异常现象 → 提出假设 → 日志/监控/基准对照排除 → 根本原因与防复发措施」顺序简明陈述。",
    ),
    (
        "如果流量或数据规模扩大 10 倍，系统哪个环节会最先撑不住？如何演进？",
        "可扩展性思考",
        "评估系统设计视野。",
        "指向具体单点（数据库写入、单机内存、外部 API 限流或串行任务），给出分阶段演进路线（缓存/分片/异步化/限流降级）。",
    ),
]


def _make_unique_slug(db: Session, raw: str) -> str:
    base = re.sub(r"[^a-zA-Z0-9]+", "-", raw.lower()).strip("-") or "tailored"
    slug = f"{base[:40]}-{uuid.uuid4().hex[:6]}"
    while db.query(ResumeVersion).filter(ResumeVersion.slug == slug).first():
        slug = f"{base[:40]}-{uuid.uuid4().hex[:6]}"
    return slug


def _build_entry_from_fact(fact: FactItem) -> ResumeEntryItem:
    c = fact.content_json or {}
    nid = f"proj_f_{fact.id[-6:]}_{uuid.uuid4().hex[:3]}"
    star_bullets = list(c.get("star_bullets") or [])
    if star_bullets:
        bullets = [
            BulletItem(
                id=f"b_{nid}_{idx}",
                text=str(txt),
                fact_refs=[fact.id],
                has_unconfirmed="【待确认】" in str(txt),
            )
            for idx, txt in enumerate(star_bullets[:3])
        ]
    else:
        bullets = (
            [
                BulletItem(
                    id=f"b_{nid}_0",
                    text=fact.source_excerpt,
                    fact_refs=[fact.id],
                    has_unconfirmed=fact.has_unconfirmed_metrics,
                )
            ]
            if fact.source_excerpt
            else []
        )
    return ResumeEntryItem(
        id=nid,
        title=str(c.get("name") or fact.title),
        role=str(c.get("role") or "核心开发者"),
        date_range=str(c.get("date_range") or ""),
        link_display=str(c.get("link_display") or ""),
        link_url=str(c.get("link_url") or ""),
        summary=str(c.get("summary") or ""),
        bullets=bullets,
        fact_refs=[fact.id],
    )


def tailor_resume_for_jd(
    db: Session,
    base_resume_id: str,
    req: TailorResumeRequest,
) -> TailorResumeResponse:
    """基于目标岗位 JD 重排核心项目、执行 1/2 页互转并可选派生新版本。"""
    src = db.get(ResumeVersion, base_resume_id)
    if not src:
        raise ValueError(f"源简历版本不存在：{base_resume_id}")

    match_report = score_jd_match(db, src, req.jd_text, req.target_role, persist=True)
    doc = ResumeDocument.model_validate(src.document_json).model_copy(deep=True)
    style = StyleConfig.model_validate(src.style_config_json).model_copy(deep=True)

    if req.target_role.strip():
        doc.basics.target_role = req.target_role.strip()

    keywords = extract_jd_keywords(req.jd_text, limit=18)

    # 找到或创建项目模块
    proj_mod = next((m for m in doc.modules if m.type == "projects"), None)
    if not proj_mod:
        proj_mod = ResumeModule(
            id=f"mod_projects_{uuid.uuid4().hex[:6]}",
            type="projects",
            title="核心项目经历",
            visible=True,
            order=len(doc.modules),
            items=[],
        )
        doc.modules.append(proj_mod)

    # 按 JD 匹配度对现有项目重排
    def _entry_score(it: ResumeEntryItem) -> int:
        blob = " ".join([it.title, it.summary, *(b.text for b in it.bullets)]).lower()
        return sum(1 for kw in keywords if kw.lower() in blob)

    existing_items = sorted(proj_mod.items, key=_entry_score, reverse=True)
    existing_titles = {it.title.lower() for it in existing_items}

    # 若事实库存在高匹配但未在当前简历中的项目，优先补充进来
    for rec in match_report.top_projects:
        if rec.title.lower() in existing_titles:
            continue
        fact = db.get(FactItem, rec.fact_id)
        if fact and len(existing_items) < (3 if req.target_pages == 1 else 4):
            existing_items.insert(0, _build_entry_from_fact(fact))
            existing_titles.add(fact.title.lower())

    # 一页 / 两页策略收束
    if req.target_pages == 1:
        proj_mod.items = existing_items[:2]
        for mod in doc.modules:
            if mod.type == "summary":
                mod.visible = False
            if mod.type in ("projects", "experience"):
                for it in mod.items:
                    it.bullets = it.bullets[:3]
        style.font_size_pt = max(8.6, min(style.font_size_pt, 9.3))
        style.line_height = min(style.line_height, 1.4)
        style.section_gap_px = min(style.section_gap_px, 8.5)
        summary_note = "已按目标 JD 保留最对口前 2 个核心项目并收敛为一页紧凑排版。"
    else:
        proj_mod.items = existing_items[:4]
        for mod in doc.modules:
            if mod.type == "summary":
                mod.visible = True
        style.font_size_pt = max(9.4, min(10.0, style.font_size_pt))
        style.line_height = max(1.42, style.line_height)
        style.section_gap_px = max(9.5, style.section_gap_px)
        summary_note = "已按目标 JD 重排项目并展开为适合深挖阅读的两页版本。"

    doc.style = style

    # 若已配置文本 LLM，针对目标 JD 与缺失关键词对前 2 个核心项目执行真实事实约束的语义改写
    llm = LlmClient(db)
    if llm.is_text_configured() and proj_mod.items:
        target_entries = proj_mod.items[:2]
        payload_items = [
            {
                "entry_id": it.id,
                "title": it.title,
                "bullets": [{"id": b.id, "text": b.text} for b in it.bullets],
            }
            for it in target_entries
            if it.bullets
        ]
        if payload_items:
            import json as _json

            parsed = llm.chat_json(
                "你是资深技术简历定制专家。根据目标岗位 JD 与缺失关键词，在不新增任何虚假数字/公司/技术的前提下，"
                "优化项目要点措辞使其更贴合岗位重点，保留全部 **加粗** 关键词与【待确认】占位符。"
                "严禁出现 .py/.json 文件名、内部函数名、小样本 100% 或「赋能/闭环/护栏/多维/底座」黑话。"
                '输出 JSON：{"entries":[{"entry_id":"...","bullets":[{"id":"...","text":"..."}]}]}。',
                f"目标岗位：{req.target_role}\n缺失关键词：{', '.join(match_report.missing_keywords[:10])}\n"
                f"岗位 JD：{req.jd_text[:1500]}\n项目要点：{_json.dumps(payload_items, ensure_ascii=False)}",
                temperature=0.2,
            )
            if isinstance(parsed, dict) and isinstance(parsed.get("entries"), list):
                rewritten_map: dict[tuple[str, str], str] = {}
                for e_obj in parsed["entries"]:
                    if not isinstance(e_obj, dict):
                        continue
                    eid = str(e_obj.get("entry_id") or "")
                    for b_obj in e_obj.get("bullets") or []:
                        if isinstance(b_obj, dict) and b_obj.get("id") and b_obj.get("text"):
                            clean_txt, _ = sanitize_resume_bullet(str(b_obj["text"]))
                            if clean_txt:
                                rewritten_map[(eid, str(b_obj["id"]))] = clean_txt
                changed_cnt = 0
                for it in target_entries:
                    for b in it.bullets:
                        key = (it.id, b.id)
                        if key in rewritten_map and rewritten_map[key] != b.text:
                            b.text = rewritten_map[key]
                            changed_cnt += 1
                if changed_cnt > 0:
                    summary_note += f"（已完成 {changed_cnt} 条要点的 AI 岗位语义改写）"

    doc, lint_report = enrich_document_diagnostics(doc)
    reordered_titles = [it.title for it in proj_mod.items]

    new_title = req.title.strip() or f"{req.target_role or '岗位定制'} · {req.target_pages}页版"
    if req.create_new_version:
        target_row = ResumeVersion(
            id=f"res_{uuid.uuid4().hex[:10]}",
            title=new_title[:160],
            slug=_make_unique_slug(db, new_title),
            parent_version_id=src.id,
            target_role=req.target_role or src.target_role,
            target_pages=req.target_pages,
            is_master=False,
            template_id=style.template_id,
            style_config_json=style.model_dump(),
            document_json=doc.model_dump(),
            unconfirmed_count=lint_report.unconfirmed_count,
            anti_slop_score=lint_report.score,
        )
        db.add(target_row)
    else:
        src.target_role = req.target_role or src.target_role
        src.target_pages = req.target_pages
        src.template_id = style.template_id
        src.style_config_json = style.model_dump()
        src.document_json = doc.model_dump()
        src.unconfirmed_count = lint_report.unconfirmed_count
        src.anti_slop_score = lint_report.score
        target_row = src

    db.commit()
    db.refresh(target_row)

    # 重新评估派生后得分
    after_match = score_jd_match(db, target_row, req.jd_text, req.target_role, persist=True)
    return TailorResumeResponse(
        resume_id=target_row.id,
        title=target_row.title,
        target_pages=target_row.target_pages,
        jd_match=after_match,
        reordered_projects=reordered_titles,
        summary_note=summary_note,
    )


def _pick_strongest_achievement(doc: ResumeDocument) -> str:
    """从简历中挑选一条不含【待确认】且带真实量化指标的最强成果摘要。"""
    best = ""
    for m in doc.modules:
        if not m.visible or m.type not in ("experience", "projects"):
            continue
        for it in m.items:
            for b in it.bullets:
                clean = b.text.replace("**", "").strip()
                if "【待确认】" in clean or "[待确认]" in clean:
                    continue
                if _NUMBER_RE.search(clean):
                    if not best or len(clean) < len(best) + 20:
                        best = clean
                        if m.type == "experience":
                            return best[:72]
    return best[:72] if best else "独立落地过完整后端服务与 AI 应用项目，具备真实工程排障经验"


def generate_hr_opener(
    db: Session,
    resume_row: ResumeVersion,
    req: HrOpenerRequest,
) -> HrOpenerResponse:
    """生成 80–160 字接地气、高回复率的 Boss 直聘 / 微信 HR 开场白。"""
    doc = ResumeDocument.model_validate(resume_row.document_json)
    role = doc.basics.target_role or resume_row.target_role or "后端 / AI 应用开发"
    status = doc.basics.status_line or "近期可到岗"
    achievement = _pick_strongest_achievement(doc)
    jd_kws = extract_jd_keywords(req.jd_text, limit=4) if req.jd_text.strip() else []
    kw_hint = "、".join(jd_kws[:3]) if jd_kws else "FastAPI、Redis、RAG 工程化"

    opener_text = ""
    llm = LlmClient(db)
    if llm.is_text_configured():
        tone = "大厂工程同学口吻，克制直接、少客套" if req.company_style == "bigtech" else "实在接地气，上手快、能直接聊活儿"
        ch = "Boss 直聘首条消息" if req.channel == "boss" else "微信破冰消息"
        parsed = llm.chat_json(
            f"你是求职者本人在用手机发{ch}，风格：{tone}。"
            "要求：写1到2句顺口真人话，控制在65-120字；中文和英文、数字之间绝不要加空格；不要主动堆砌算法词或背诵评测指标；严禁使用Markdown、直角引号、破折号以及贵司/毛遂自荐/赋能/闭环/护栏/抓手等套话；禁止编造数字。"
            '输出JSON：{"opener_text":"...","self_intro_backup":"..."}。',
            f"姓名：{doc.basics.name}\n状态：{status}\n岗位：{role}\n参考技术方向：{kw_hint}",
            temperature=0.4,
        )
        if parsed and isinstance(parsed.get("opener_text"), str):
            opener_text = parsed["opener_text"].strip()
            backup = str(parsed.get("self_intro_backup") or "").strip()
        else:
            backup = ""
    else:
        backup = ""

    if not opener_text:
        if req.company_style == "bigtech":
            opener_text = (
                f"你好，看到你们在招{role}，我是{doc.basics.name}，{status}，"
                f"平时主要做{kw_hint}相关的开发，也完整做过从搭建到上线的项目。"
                f"方便的话我发份简历给你看看合适不？"
            )
        else:
            opener_text = (
                f"你好呀，看到你们在招{role}，我是{doc.basics.name}，{status}，"
                f"平时写{kw_hint}比较多，能自己从需求做到上线排障。"
                f"合适的话我发你简历，觉得对口随时约个时间聊两句。"
            )

    from app.services.pilot_service import strip_markdown_for_boss

    opener_text, _ = sanitize_resume_bullet(opener_text)
    opener_text = strip_markdown_for_boss(opener_text)
    if len(opener_text) > 165:
        opener_text = opener_text[:158].rstrip("，、；") + "。方便随时联系。"

    if not backup:
        backup = (
            f"你好，我是{doc.basics.name}，{status}，主要看{role}这边。"
            f"平时用得比较多的是{kw_hint}，有机会的话想多了解下团队现在的业务方向。"
        )
    backup, _ = sanitize_resume_bullet(backup)
    backup = strip_markdown_for_boss(backup)

    art = CareerArtifact(
        id=f"art_hr_{uuid.uuid4().hex[:10]}",
        resume_id=resume_row.id,
        artifact_type="hr_opener",
        jd_text=req.jd_text,
        payload_json={
            "opener_text": opener_text,
            "char_count": len(opener_text),
            "company_style": req.company_style,
            "channel": req.channel,
            "self_intro_backup": backup,
        },
    )
    db.add(art)
    db.commit()

    return HrOpenerResponse(
        opener_text=opener_text,
        char_count=len(opener_text),
        company_style=req.company_style,
        channel=req.channel,
        self_intro_backup=backup,
        artifact_id=art.id,
    )


def _match_questions_for_project(
    title: str,
    blob_low: str,
    source_ref: str,
    evidence_hint: str,
) -> list[InterviewQuestion]:
    """根据项目真实命中技术栈精准挑选 3 道互不重复的深挖题。"""
    picked: list[InterviewQuestion] = []
    used_q: set[str] = set()
    ref_label = f"{source_ref}{(' · ' + evidence_hint) if evidence_hint else ''}".strip(" ·")

    for triggers, q_list in _TECH_QUESTION_BANK:
        if any(t in blob_low for t in triggers):
            for q, cat, why, fw in q_list:
                if q in used_q:
                    continue
                picked.append(
                    InterviewQuestion(
                        question=q,
                        category=cat,
                        why_asked=why,
                        answer_framework=fw,
                        repo_evidence_ref=ref_label or title,
                    )
                )
                used_q.add(q)
                if len(picked) >= 3:
                    return picked

    for q, cat, why, fw in _GENERIC_PROJECT_QUESTIONS:
        if q in used_q:
            continue
        picked.append(
            InterviewQuestion(
                question=q,
                category=cat,
                why_asked=why,
                answer_framework=fw,
                repo_evidence_ref=ref_label or title,
            )
        )
        if len(picked) >= 3:
            break
    return picked[:3]


def generate_interview_prep(
    db: Session,
    resume_row: ResumeVersion,
    req: InterviewPrepRequest,
) -> InterviewPrepResponse:
    """结合当前简历核心项目与仓库真实证据生成每项目 3 道防坑深挖题。"""
    doc = ResumeDocument.model_validate(resume_row.document_json)
    proj_items: list[ResumeEntryItem] = []
    for mod in doc.modules:
        if mod.visible and mod.type == "projects":
            proj_items.extend(mod.items)

    if req.project_titles:
        wanted = {t.lower() for t in req.project_titles}
        proj_items = [p for p in proj_items if p.title.lower() in wanted] or proj_items

    facts_map = {f.id: f for f in db.query(FactItem).all()}
    repos = db.query(GitRepository).all()
    llm = LlmClient(db)
    groups: list[ProjectInterviewGroup] = []

    for item in proj_items[:4]:
        linked_facts = [facts_map[fid] for fid in item.fact_refs if fid in facts_map]
        source_ref = item.link_display or (linked_facts[0].source_ref if linked_facts else "")
        evidence_hint = ""
        matched_repo = next(
            (r for r in repos if item.link_display and item.link_display.lower() in r.remote_url.lower()),
            None,
        )
        if matched_repo and matched_repo.evidence_json:
            files = matched_repo.evidence_json.get("files_sampled") or []
            if files:
                evidence_hint = f"已采样 {len(files)} 个核心源码文件"

        blob = " ".join(
            [
                item.title,
                item.summary,
                *(b.text for b in item.bullets),
                *(f.source_excerpt for f in linked_facts),
            ]
        )

        questions: list[InterviewQuestion] = []
        if llm.is_text_configured():
            parsed = llm.chat_json(
                "你是大厂资深技术面试官。根据候选人项目经历与仓库证据，"
                "生成恰好 3 道最可能追问的底层原理/架构权衡/故障边界防坑题。"
                '输出严格 JSON：{"questions":[{"question":"","category":"","why_asked":"","answer_framework":""}]}。',
                f"项目：{item.title}\n角色：{item.role}\n证据摘要：{blob[:1500]}",
                temperature=0.3,
            )
            raw_qs = (parsed or {}).get("questions") if isinstance(parsed, dict) else None
            if isinstance(raw_qs, list) and len(raw_qs) >= 2:
                for q in raw_qs[:3]:
                    if isinstance(q, dict) and q.get("question"):
                        questions.append(
                            InterviewQuestion(
                                question=str(q["question"]),
                                category=str(q.get("category") or "底层原理"),
                                why_asked=str(q.get("why_asked") or "考察技术深度与真实参与度"),
                                answer_framework=str(q.get("answer_framework") or ""),
                                repo_evidence_ref=source_ref or item.title,
                            )
                        )

        if len(questions) < 3:
            questions = _match_questions_for_project(item.title, blob.lower(), source_ref, evidence_hint)

        groups.append(
            ProjectInterviewGroup(
                project_title=item.title,
                repo_source_ref=source_ref,
                questions=questions,
            )
        )

    resp = InterviewPrepResponse(groups=groups)
    art = CareerArtifact(
        id=f"art_iv_{uuid.uuid4().hex[:10]}",
        resume_id=resume_row.id,
        artifact_type="interview_prep",
        jd_text="",
        payload_json=resp.model_dump(),
    )
    db.add(art)
    db.commit()
    resp.artifact_id = art.id
    return resp
