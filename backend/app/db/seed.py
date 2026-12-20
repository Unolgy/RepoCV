"""首次启动幂等种子数据初始化（工程风演示事实库 + 冲突样例 + 双版本简历）。"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.db.models import FactConflict, FactItem, ResumeVersion
from app.schemas.resume import (
    BulletItem,
    ResumeBasics,
    ResumeDocument,
    ResumeEntryItem,
    ResumeLink,
    ResumeModule,
    StyleConfig,
)
from app.services.anti_slop_guard import enrich_document_diagnostics


def _build_seed_facts() -> list[FactItem]:
    """构造带真实溯源字段的演示原子事实卡片。"""
    return [
        FactItem(
            id="fact_profile_01",
            fact_type="profile",
            canonical_key="profile.basics",
            title="个人基本信息与求职意向",
            content_json={
                "name": "陈知行",
                "target_role": "AI 应用工程 / 后端开发工程师",
                "phone": "138-0000-8821",
                "email": "zhixing.chen@example.com",
                "location": "上海",
                "status_line": "2026 届本科在读 · 可实习 6 个月",
            },
            source_type="manual",
            source_ref="个人档案手动录入",
            source_excerpt="姓名陈知行，现居上海，求职 AI 应用工程与后端开发方向。",
            confidence=1.0,
            verification_status="verified",
        ),
        FactItem(
            id="fact_edu_transcript",
            fact_type="education",
            canonical_key="edu.ecust.gpa",
            title="华东理工大学 · GPA 3.78 / 4.0（教务成绩单）",
            content_json={
                "school": "华东理工大学",
                "major": "计算机科学与技术",
                "degree": "本科",
                "date_range": "2022.09 - 2026.06",
                "value": "3.78 / 4.0（专业前 10%）",
                "detail": "GPA 3.78 / 4.0（专业前 10%） · 主修：操作系统、计算机网络、数据库系统、分布式计算 · CET-6",
            },
            source_type="transcript_image",
            source_ref="成绩单扫描件_2025秋.png",
            source_excerpt="截至 2025 年秋季学期平均学分绩点 3.78 / 4.00，专业排名 14 / 152。",
            confidence=0.98,
            verification_status="pending",
            conflict_group_id="conflict_gpa_01",
        ),
        FactItem(
            id="fact_edu_old_pdf",
            fact_type="education",
            canonical_key="edu.ecust.gpa",
            title="华东理工大学 · GPA 3.80 / 4.0（旧版简历 PDF）",
            content_json={
                "school": "华东理工大学",
                "major": "计算机科学与技术",
                "degree": "本科",
                "date_range": "2022.09 - 2026.06",
                "value": "3.80 / 4.0（估算）",
                "detail": "GPA 3.80 / 4.0（专业前 10%）",
            },
            source_type="pdf_resume",
            source_ref="陈知行_大三春简历.pdf#p1",
            source_excerpt="教育背景：华东理工大学 计算机科学与技术，GPA 3.80 / 4.0。",
            confidence=0.72,
            verification_status="pending",
            conflict_group_id="conflict_gpa_01",
        ),
        FactItem(
            id="fact_skill_lang",
            fact_type="skill",
            canonical_key="skill.languages",
            title="编程语言与核心基础",
            content_json={
                "category": "编程语言与基础",
                "skills_text": "熟练掌握 Python、Go、Java、TypeScript，具备扎实的数据结构、并发编程与异步网络 I/O 调试能力。",
            },
            source_type="git_repo",
            source_ref="github.com/zhixing-dev（多仓语言占比统计）",
            source_excerpt="近一年提交中 Python 占比 54%，TypeScript 占比 26%，Go 占比 18%。",
            confidence=0.95,
            verification_status="verified",
        ),
        FactItem(
            id="fact_skill_backend",
            fact_type="skill",
            canonical_key="skill.backend",
            title="后端架构与中间件",
            content_json={
                "category": "后端与中间件",
                "skills_text": "熟悉 FastAPI、Spring Boot、PostgreSQL、MySQL（索引与事务锁）、Redis（缓存击穿/Lua 原子扣减）及 Kafka 异步削峰。",
            },
            source_type="git_repo",
            source_ref="github.com/zhixing-dev/seckill-gateway · dependencies",
            source_excerpt="依赖清单检出 fastapi、sqlalchemy、redis、confluent-kafka 与 Gin 框架。",
            confidence=0.93,
            verification_status="verified",
        ),
        FactItem(
            id="fact_skill_ai",
            fact_type="skill",
            canonical_key="skill.ai",
            title="AI 应用工程与部署",
            content_json={
                "category": "AI 工程与运维",
                "skills_text": "熟悉 LangGraph 工作流编排、混合检索 RAG（BM25 + 向量召回 + Cross-Encoder 重排）、Docker 与 Linux 线上排查。",
            },
            source_type="git_repo",
            source_ref="github.com/zhixing-dev/rag-workbench · requirements",
            source_excerpt="核心依赖包含 langgraph、sentence-transformers、rank-bm25 与 qdrant-client。",
            confidence=0.94,
            verification_status="verified",
        ),
        FactItem(
            id="fact_exp_intern_01",
            fact_type="experience",
            canonical_key="exp.cloud_intern",
            title="星瀚云原生科技 · 后端开发实习生",
            content_json={
                "company": "星瀚云原生科技",
                "role": "后端开发实习生（基础平台组）",
                "date_range": "2025.07 - 2025.10",
                "summary": "参与多集群配置中心与异步报表导出平台研发。",
            },
            source_type="pdf_resume",
            source_ref="实习证明与旧版简历归档",
            source_excerpt="2025.07 至 2025.10 在基础平台组担任后端开发实习生，负责配置下发与报表异步化。",
            confidence=0.96,
            verification_status="verified",
        ),
        FactItem(
            id="fact_metric_intern_qps",
            fact_type="metric",
            canonical_key="metric.config_qps",
            title="配置下发 DB 查询 QPS 下降 74%，P99 降至 210ms",
            content_json={"value": "DB 查询 QPS -74%，P99 1.8s → 210ms"},
            source_type="project_screenshot",
            source_ref="Grafana压测监控截图_202509.png",
            source_excerpt="千级节点订阅压测：Redis 二级缓存上线后 DB QPS 从 4,200 降至 1,090，P99 从 1.82s 降至 210ms。",
            confidence=0.92,
            verification_status="verified",
        ),
        FactItem(
            id="fact_git_rag_01",
            fact_type="project",
            canonical_key="proj.rag_workbench",
            title="企业研发文档 RAG 检索与问答平台",
            content_json={
                "name": "企业研发文档 RAG 检索与问答平台",
                "role": "核心后端负责人（3 人团队）",
                "date_range": "2025.03 - 2025.06",
                "link_display": "github.com/zhixing-dev/rag-workbench",
                "link_url": "https://github.com/zhixing-dev/rag-workbench",
            },
            source_type="git_repo",
            source_ref="github.com/zhixing-dev/rag-workbench@a81c4f2",
            source_excerpt="实现多格式文档层级切片、BM25+向量双路召回、Cross-Encoder 精排及 SSE 流式引用回指。",
            confidence=0.97,
            verification_status="verified",
        ),
        FactItem(
            id="fact_metric_rag_02",
            fact_type="metric",
            canonical_key="metric.rag_recall",
            title="120 题研发基准集 Top-5 召回率 68% → 89%",
            content_json={"value": "Top-5 召回率 68% → 89%，TTFT 稳定在 420ms"},
            source_type="git_repo",
            source_ref="github.com/zhixing-dev/rag-workbench · 评测报告归档",
            source_excerpt="公开与脱敏研发文档混合 120 题基准集评测：混合检索加精排将 Top-5 召回率提升 21 个百分点。",
            confidence=0.9,
            verification_status="verified",
        ),
        FactItem(
            id="fact_git_seckill_01",
            fact_type="project",
            canonical_key="proj.seckill_go",
            title="高并发分布式秒杀与订单防超卖系统",
            content_json={
                "name": "高并发分布式秒杀与订单防超卖系统",
                "role": "独立开发者",
                "date_range": "2024.10 - 2025.01",
                "link_display": "github.com/zhixing-dev/seckill-go",
                "link_url": "https://github.com/zhixing-dev/seckill-go",
            },
            source_type="git_repo",
            source_ref="github.com/zhixing-dev/seckill-go@519de04",
            source_excerpt="采用 Redis Lua 原子预扣、令牌桶限流、Kafka 异步削峰与死信队列超时关单补偿。",
            confidence=0.96,
            verification_status="verified",
        ),
        FactItem(
            id="fact_git_vision_01",
            fact_type="project",
            canonical_key="proj.edge_vision",
            title="工业零件缺陷端侧检测与复核工具",
            content_json={
                "name": "工业零件缺陷端侧检测与复核工具",
                "role": "算法部署与接口开发",
                "date_range": "2024.06 - 2024.09",
                "link_display": "github.com/zhixing-dev/edge-defect-qa",
                "link_url": "https://github.com/zhixing-dev/edge-defect-qa",
            },
            source_type="git_repo",
            source_ref="github.com/zhixing-dev/edge-defect-qa@7cc20a1",
            source_excerpt="将轻量检测模型量化导出为 ONNX Runtime 推理服务，支持批量图片标注复核。",
            confidence=0.84,
            verification_status="pending",
            has_unconfirmed_metrics=True,
        ),
        FactItem(
            id="fact_award_01",
            fact_type="award",
            canonical_key="award.jsjds_2025",
            title="中国大学生计算机设计大赛 · 全国二等奖",
            content_json={"detail": "负责后端服务架构与流式推理接口", "date_range": "2025.08"},
            source_type="cert_image",
            source_ref="计算机设计大赛国二证书.jpg",
            source_excerpt="证书编号 2025-JSJDS-04128，获奖等级全国二等奖。",
            confidence=0.98,
            verification_status="verified",
        ),
        FactItem(
            id="fact_award_02",
            fact_type="award",
            canonical_key="award.lanqiao_2024",
            title="蓝桥杯全国软件和信息技术专业人才大赛 · 省赛一等奖",
            content_json={"detail": "Java 软件开发大学 B 组", "date_range": "2024.04"},
            source_type="cert_image",
            source_ref="蓝桥杯省一证书.jpg",
            source_excerpt="第十五届蓝桥杯上海赛区 Java 组一等奖。",
            confidence=0.97,
            verification_status="verified",
        ),
    ]


def _build_seed_conflict() -> FactConflict:
    """构造 1 组跨源 GPA 冲突样例供用户直观体验 Diff 合并。"""
    return FactConflict(
        id="conflict_gpa_01",
        canonical_key="edu.ecust.gpa",
        field_name="value",
        candidate_fact_ids_json=["fact_edu_transcript", "fact_edu_old_pdf"],
        diff_summary_json=[
            {
                "fact_id": "fact_edu_transcript",
                "value": "3.78 / 4.0（专业前 10%）",
                "source_type": "transcript_image",
                "source_ref": "成绩单扫描件_2025秋.png",
            },
            {
                "fact_id": "fact_edu_old_pdf",
                "value": "3.80 / 4.0（估算）",
                "source_type": "pdf_resume",
                "source_ref": "陈知行_大三春简历.pdf#p1",
            },
        ],
        status="open",
    )


def _build_one_page_document() -> ResumeDocument:
    """构建默认一页精简版（商务蓝通栏经典风，饱满度约 86%–93%）。"""
    return ResumeDocument(
        schema_version="1.0",
        basics=ResumeBasics(
            name="陈知行",
            target_role="AI 应用工程 / 后端开发工程师",
            phone="138-0000-8821",
            email="zhixing.chen@example.com",
            location="上海",
            status_line="2026 届本科在读 · 可实习 6 个月",
            links=[
                ResumeLink(
                    label="GitHub",
                    display="github.com/zhixing-dev",
                    url="https://github.com/zhixing-dev",
                ),
                ResumeLink(
                    label="技术博客",
                    display="zhixing.dev",
                    url="https://zhixing.dev",
                ),
            ],
            photo_asset_id=None,
            fact_refs=["fact_profile_01"],
        ),
        modules=[
            ResumeModule(
                id="mod_edu",
                type="education",
                title="教育背景",
                visible=True,
                order=0,
                items=[
                    ResumeEntryItem(
                        id="edu_01",
                        school="华东理工大学",
                        tags=["211", "双一流"],
                        major="计算机科学与技术",
                        degree="本科",
                        date_range="2022.09 - 2026.06",
                        detail="GPA 3.78 / 4.0（专业前 10%） · 主修：操作系统、计算机网络、数据库系统、分布式计算 · 英语六级（CET-6）",
                        fact_refs=["fact_edu_transcript"],
                    )
                ],
            ),
            ResumeModule(
                id="mod_skills",
                type="skills",
                title="专业技能",
                visible=True,
                order=1,
                items=[
                    ResumeEntryItem(
                        id="skill_01",
                        category="编程语言与基础",
                        skills_text="熟练掌握 **Python**、**Go**、**Java** 与 **TypeScript**，具备扎实的并发编程、JVM 调优与异步网络调试经验。",
                        fact_refs=["fact_skill_lang"],
                    ),
                    ResumeEntryItem(
                        id="skill_02",
                        category="后端与中间件",
                        skills_text="熟悉 **FastAPI**、Spring Boot、PostgreSQL / MySQL（索引与事务锁）、**Redis**（多级缓存 / Lua 原子扣减）及 **Kafka** 消息队列。",
                        fact_refs=["fact_skill_backend"],
                    ),
                    ResumeEntryItem(
                        id="skill_03",
                        category="AI 工程与部署",
                        skills_text="熟悉 **LangGraph** 工作流编排、**RAG** 混合检索（BM25 + 向量召回 + Cross-Encoder 重排）、Docker 与 Linux 线上排障。",
                        fact_refs=["fact_skill_ai"],
                    ),
                ],
            ),
            ResumeModule(
                id="mod_exp",
                type="experience",
                title="实习经历",
                visible=True,
                order=2,
                items=[
                    ResumeEntryItem(
                        id="exp_01",
                        title="星瀚云原生科技",
                        role="后端开发实习生（基础平台组）",
                        date_range="2025.07 - 2025.10",
                        fact_refs=["fact_exp_intern_01"],
                        bullets=[
                            BulletItem(
                                id="exp_01_b1",
                                text="**配置下发链路优化**：针对千级节点轮询造成数据库 CPU 峰值过高的问题，引入 **Redis** 多级缓存与版本号增量订阅机制，使数据库查询 QPS 下降 **74%**，配置生效 P99 延迟从 1.8s 降至 **210ms**。",
                                fact_refs=["fact_exp_intern_01", "fact_metric_intern_qps"],
                            ),
                            BulletItem(
                                id="exp_01_b2",
                                text="**异步导出任务治理**：重构大报表同步导出接口为 **Kafka** 异步削峰加分片流式写入对象存储，消除长连接超时故障，单任务内存峰值降低 **62%**，支撑日均 4 万次导出无 OOM。",
                                fact_refs=["fact_exp_intern_01"],
                            ),
                            BulletItem(
                                id="exp_01_b3",
                                text="**可观测性建设**：基于 Prometheus 与 Grafana 补全慢查询与队列积压告警规则，将线上异常平均发现时间缩短至 **2 分钟内**。",
                                fact_refs=["fact_exp_intern_01"],
                            ),
                        ],
                    )
                ],
            ),
            ResumeModule(
                id="mod_projects",
                type="projects",
                title="核心项目经历",
                visible=True,
                order=3,
                items=[
                    ResumeEntryItem(
                        id="proj_01",
                        title="企业研发文档 RAG 检索与问答平台",
                        role="核心后端负责人（3 人团队）",
                        link_display="github.com/zhixing-dev/rag-workbench",
                        link_url="https://github.com/zhixing-dev/rag-workbench",
                        date_range="2025.03 - 2025.06",
                        summary="面向研发文档的多格式解析、混合检索与可溯源问答服务，负责检索流水线、权限隔离与评测基线。",
                        fact_refs=["fact_git_rag_01"],
                        bullets=[
                            BulletItem(
                                id="proj_01_b1",
                                text="**混合检索与重排流水线**：设计 BM25 关键词与 BGE 向量双路召回及 Cross-Encoder 精排链路，配合按标题层级动态切片，在 120 题评测集上将 Top-5 召回率由 68% 提升至 **89%**。",
                                fact_refs=["fact_git_rag_01", "fact_metric_rag_02"],
                            ),
                            BulletItem(
                                id="proj_01_b2",
                                text="**低延迟流式响应**：基于 **FastAPI SSE** 与语义缓存拦截高频重复问句，平均首字延迟（TTFT）稳定在 **420ms**，大模型 Token 调用成本下降 **31%**。",
                                fact_refs=["fact_git_rag_01", "fact_metric_rag_02"],
                            ),
                            BulletItem(
                                id="proj_01_b3",
                                text="**权限过滤与引用回指**：在召回前完成文档级 ACL 过滤，并在回答中保留原文片段高亮定位，便于研发成员直接核对依据。",
                                fact_refs=["fact_git_rag_01"],
                            ),
                        ],
                    ),
                    ResumeEntryItem(
                        id="proj_02",
                        title="高并发分布式秒杀与订单防超卖系统",
                        role="独立开发者",
                        link_display="github.com/zhixing-dev/seckill-go",
                        link_url="https://github.com/zhixing-dev/seckill-go",
                        date_range="2024.10 - 2025.01",
                        fact_refs=["fact_git_seckill_01"],
                        bullets=[
                            BulletItem(
                                id="proj_02_b1",
                                text="**库存预扣与幂等防重**：采用 **Redis Lua** 脚本原子扣减库存与令牌桶限流，配合本地状态机校验拦截重复提交，避免高并发下的超卖与重复下单。",
                                fact_refs=["fact_git_seckill_01"],
                            ),
                            BulletItem(
                                id="proj_02_b2",
                                text="**异步削峰与超时补偿**：通过 **Kafka** 异步落库及死信队列自动关单释放库存，在本地 4 核压测下达到 **5,200 QPS** 稳定吞吐且零错误响应。",
                                fact_refs=["fact_git_seckill_01"],
                            ),
                        ],
                    ),
                ],
            ),
            ResumeModule(
                id="mod_awards",
                type="awards",
                title="竞赛荣誉",
                visible=True,
                order=4,
                items=[
                    ResumeEntryItem(
                        id="award_01",
                        title="中国大学生计算机设计大赛",
                        detail="全国二等奖（负责后端架构与实时推理服务）",
                        date_range="2025.08",
                        fact_refs=["fact_award_01"],
                    ),
                    ResumeEntryItem(
                        id="award_02",
                        title="蓝桥杯全国软件和信息技术专业人才大赛",
                        detail="Java 软件开发省赛一等奖",
                        date_range="2024.04",
                        fact_refs=["fact_award_02"],
                    ),
                ],
            ),
        ],
        style=StyleConfig(
            template_id="classic-blue",
            accent_color="#0f6eb4",
            font_size_pt=9.4,
            line_height=1.42,
            margin_top_mm=11.5,
            margin_bottom_mm=10.5,
            margin_x_mm=13.5,
            section_gap_px=9.0,
            entry_gap_px=7.0,
            show_photo=False,
        ),
    )


def _build_master_document() -> ResumeDocument:
    """构建完整经历母版（包含待确认指标与第 3 个项目，便于演示防幻觉门禁与一页收敛）。"""
    doc = _build_one_page_document().model_copy(deep=True)
    doc.modules.insert(
        0,
        ResumeModule(
            id="mod_summary",
            type="summary",
            title="个人定位",
            visible=True,
            order=0,
            content="计算机专业应届生，聚焦后端基础架构与 **AI 应用工程化**，具备千级节点缓存治理、混合检索 RAG 与高并发交易链路实战经验。",
            fact_refs=["fact_profile_01"],
        ),
    )
    for idx, mod in enumerate(doc.modules):
        mod.order = idx

    proj_mod = next(m for m in doc.modules if m.id == "mod_projects")
    proj_mod.items.append(
        ResumeEntryItem(
            id="proj_03",
            title="工业零件缺陷端侧检测与复核工具",
            role="算法部署与接口开发",
            link_display="github.com/zhixing-dev/edge-defect-qa",
            link_url="https://github.com/zhixing-dev/edge-defect-qa",
            date_range="2024.06 - 2024.09",
            summary="将轻量检测模型部署至产线工控机，提供批量图片检测与人工复核导出接口。",
            fact_refs=["fact_git_vision_01"],
            bullets=[
                BulletItem(
                    id="proj_03_b1",
                    text="**量化推理部署**：基于 **ONNX Runtime** 完成 INT8 量化部署，单帧推理耗时降至 **【待确认】ms**，支持 CPU 工控机离线批量检测。",
                    fact_refs=["fact_git_vision_01"],
                ),
                BulletItem(
                    id="proj_03_b2",
                    text="**复核数据导出**：实现检测结果分页筛选、错例标记与标注集导出接口，减少质检人员手工复核时间。",
                    fact_refs=["fact_git_vision_01"],
                ),
            ],
        )
    )
    doc.style.font_size_pt = 9.5
    doc.style.line_height = 1.44
    return doc


def seed_if_empty(db: Session) -> None:
    """当数据库为空时幂等写入演示事实库、冲突样例与两份简历版本。"""
    if db.query(FactItem).count() > 0 or db.query(ResumeVersion).count() > 0:
        return

    for fact in _build_seed_facts():
        db.add(fact)
    db.add(_build_seed_conflict())

    one_page_doc, one_page_report = enrich_document_diagnostics(_build_one_page_document())
    master_doc, master_report = enrich_document_diagnostics(_build_master_document())

    db.add(
        ResumeVersion(
            id="res_one_page_ai",
            title="AI 应用与后端工程师（一页精简版）",
            slug="ai-backend-one-page",
            parent_version_id="res_master_full",
            target_role="AI 应用工程 / 后端开发工程师",
            target_pages=1,
            is_master=False,
            template_id=one_page_doc.style.template_id,
            style_config_json=one_page_doc.style.model_dump(),
            document_json=one_page_doc.model_dump(),
            unconfirmed_count=one_page_report.unconfirmed_count,
            anti_slop_score=one_page_report.score,
        )
    )
    db.add(
        ResumeVersion(
            id="res_master_full",
            title="完整经历母版（含待确认项）",
            slug="master-full-archive",
            parent_version_id=None,
            target_role="后端 / AI 应用 / 边缘视觉",
            target_pages=2,
            is_master=True,
            template_id=master_doc.style.template_id,
            style_config_json=master_doc.style.model_dump(),
            document_json=master_doc.model_dump(),
            unconfirmed_count=master_report.unconfirmed_count,
            anti_slop_score=master_report.score,
        )
    )
    db.commit()
