"""首次启动幂等演示数据初始化（完全原创的工程向示例事实库、冲突样例与双版本简历）。"""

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
    """构造带溯源字段的原创演示原子事实卡片。"""
    return [
        FactItem(
            id="fact_profile_01",
            fact_type="profile",
            canonical_key="profile.basics",
            title="个人基本信息与求职意向",
            content_json={
                "name": "周屿安",
                "target_role": "后端与全栈开发 / AI 应用工程师",
                "phone": "139-0000-4612",
                "email": "zhouyuan.dev@example.com",
                "location": "杭州",
                "status_line": "2026 届本科 · 计算机科学技术",
            },
            source_type="manual",
            source_ref="个人档案手动录入",
            source_excerpt="姓名周屿安，现居杭州，求职方向为后端基础服务、全栈应用与 AI 工程化。",
            confidence=1.0,
            verification_status="verified",
        ),
        FactItem(
            id="fact_edu_transcript",
            fact_type="education",
            canonical_key="edu.harvard.gpa",
            title="哈佛大学 · GPA 3.69 / 4.0（教务成绩单）",
            content_json={
                "school": "哈佛大学",
                "major": "26 计算机科学技术",
                "degree": "本科",
                "date_range": "2022.09 - 2026.06",
                "value": "3.69 / 4.0（专业前 12%）",
                "detail": "GPA 3.69 / 4.0（专业前 12%） · 主修：数据结构、操作系统、数据库原理、计算机网络、分布式系统",
            },
            source_type="transcript_image",
            source_ref="教务系统成绩单_2025秋.png",
            source_excerpt="截至 2025 秋季学期加权平均学分绩点 3.69 / 4.00，26 计算机科学技术专业排名前 12%。",
            confidence=0.98,
            verification_status="pending",
            conflict_group_id="conflict_gpa_01",
        ),
        FactItem(
            id="fact_edu_old_pdf",
            fact_type="education",
            canonical_key="edu.harvard.gpa",
            title="哈佛大学 · GPA 3.73 / 4.0（旧版简历 PDF）",
            content_json={
                "school": "哈佛大学",
                "major": "26 计算机科学技术",
                "degree": "本科",
                "date_range": "2022.09 - 2026.06",
                "value": "3.73 / 4.0（早期估算）",
                "detail": "GPA 3.73 / 4.0（专业前 12%）",
            },
            source_type="pdf_resume",
            source_ref="周屿安_暑期投递初稿.pdf#p1",
            source_excerpt="教育背景：哈佛大学 26 计算机科学技术 本科，GPA 3.73 / 4.0。",
            confidence=0.71,
            verification_status="pending",
            conflict_group_id="conflict_gpa_01",
        ),
        FactItem(
            id="fact_skill_lang",
            fact_type="skill",
            canonical_key="skill.languages",
            title="编程语言与运行时",
            content_json={
                "category": "编程语言与运行时",
                "skills_text": "熟练使用 **Python**、**TypeScript**、**Go** 与 **SQL**，熟悉并发控制、协程调度与内存排查。",
            },
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab（仓库语言分布）",
            source_excerpt="近一年提交占比：Go 41%，Python 34%，TypeScript 22%。",
            confidence=0.95,
            verification_status="verified",
        ),
        FactItem(
            id="fact_skill_backend",
            fact_type="skill",
            canonical_key="skill.backend",
            title="服务架构与数据存储",
            content_json={
                "category": "服务架构与存储",
                "skills_text": "熟悉 **FastAPI**、**Node.js**、**PostgreSQL**、**Redis**（Stream / 缓存治理）、**ClickHouse** 与 Docker 部署。",
            },
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab/pulsetrace · go.mod",
            source_excerpt="核心依赖涉及 clickhouse-go、go-redis、postgresql 与 docker-compose 编排。",
            confidence=0.94,
            verification_status="verified",
        ),
        FactItem(
            id="fact_skill_ai_fe",
            fact_type="skill",
            canonical_key="skill.ai_fe",
            title="AI 应用与前端工程",
            content_json={
                "category": "AI 与前端工程",
                "skills_text": "熟悉 **LangGraph** 流程编排、语义检索与重排、**React 19**、**Vite** 及 **Playwright** 自动化验收。",
            },
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab/doculens · dependencies",
            source_excerpt="依赖清单检出 langgraph、fastapi、react、vite 与 playwright。",
            confidence=0.93,
            verification_status="verified",
        ),
        FactItem(
            id="fact_exp_intern_01",
            fact_type="experience",
            canonical_key="exp.minglan_intern",
            title="明澜数据科技 · 后端与全栈研发实习生",
            content_json={
                "company": "明澜数据科技",
                "role": "后端与全栈研发实习生（数据平台组）",
                "date_range": "2025.06 - 2025.09",
                "summary": "参与日志观测平台查询性能优化、异步报表导出服务重构及前端监控看板迭代。",
            },
            source_type="pdf_resume",
            source_ref="实习鉴定表_明澜数据.pdf",
            source_excerpt="2025.06 至 2025.09 于数据平台组担任研发实习生，负责时序日志查询与异步任务改造。",
            confidence=0.96,
            verification_status="verified",
        ),
        FactItem(
            id="fact_metric_ch_p95",
            fact_type="metric",
            canonical_key="metric.clickhouse_p95",
            title="时序日志聚合查询 P95 从 3.4s 降至 280ms",
            content_json={"value": "ClickHouse 物化视图改造：P95 3.4s → 280ms，日均 1.2 亿条"},
            source_type="project_screenshot",
            source_ref="日志平台压测对比_202508.png",
            source_excerpt="日均 1.2 亿条日志场景：预聚合物化视图上线后 P95 查询延迟下降 91.8%。",
            confidence=0.93,
            verification_status="verified",
        ),
        FactItem(
            id="fact_git_pulsetrace",
            fact_type="project",
            canonical_key="proj.pulsetrace",
            title="PulseTrace 轻量级微服务链路追踪与告警看板",
            content_json={
                "name": "PulseTrace 轻量级微服务链路追踪与告警看板",
                "role": "核心开发者（2 人团队）",
                "date_range": "2025.02 - 2025.05",
                "link_display": "github.com/zhouyuan-lab/pulsetrace",
                "link_url": "https://github.com/zhouyuan-lab/pulsetrace",
            },
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab/pulsetrace@c42f81b",
            source_excerpt="基于 Go 协程池与尾部采样实现链路收集、根因拓扑聚合及 React Canvas 调用瀑布图。",
            confidence=0.97,
            verification_status="verified",
        ),
        FactItem(
            id="fact_metric_trace_tps",
            fact_type="metric",
            canonical_key="metric.pulsetrace_spans",
            title="单节点尾部采样稳定吞吐 18,000 spans/s",
            content_json={"value": "18,000 spans/s 稳定写入，告警风暴合并至 90 秒内定位"},
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab/pulsetrace · bench report",
            source_excerpt="本地压测 4 核环境下写入稳定 18,000 spans/s，异常根因聚合后减少 78% 重复告警。",
            confidence=0.91,
            verification_status="verified",
        ),
        FactItem(
            id="fact_git_doculens",
            fact_type="project",
            canonical_key="proj.doculens",
            title="DocuLens 研发规范与接口文档智能检索助手",
            content_json={
                "name": "DocuLens 研发规范与接口文档智能检索助手",
                "role": "独立开发者",
                "date_range": "2024.10 - 2025.01",
                "link_display": "github.com/zhouyuan-lab/doculens",
                "link_url": "https://github.com/zhouyuan-lab/doculens",
            },
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab/doculens@8f3a10d",
            source_excerpt="实现内容哈希增量索引、关键词+向量双路检索及 SSE 流式段落定位问答。",
            confidence=0.96,
            verification_status="verified",
        ),
        FactItem(
            id="fact_git_edgemeter",
            fact_type="project",
            canonical_key="proj.edgemeter",
            title="EdgeMeter 本地设备功耗与帧率采集工具",
            content_json={
                "name": "EdgeMeter 本地设备功耗与帧率采集工具",
                "role": "独立开发者",
                "date_range": "2024.05 - 2024.08",
                "link_display": "github.com/zhouyuan-lab/edgemeter",
                "link_url": "https://github.com/zhouyuan-lab/edgemeter",
            },
            source_type="git_repo",
            source_ref="github.com/zhouyuan-lab/edgemeter@1d94e2c",
            source_excerpt="跨平台采集桌面与测试机 CPU/GPU 占用及帧率曲线，支持离线 CSV 导出。",
            confidence=0.83,
            verification_status="pending",
            has_unconfirmed_metrics=True,
        ),
        FactItem(
            id="fact_award_01",
            fact_type="award",
            canonical_key="award.icpc_regional_2025",
            title="ICPC 国际大学生程序设计竞赛 · 区域赛银奖",
            content_json={"detail": "负责链路采集服务与异常告警模块", "date_range": "2025.07"},
            source_type="cert_image",
            source_ref="ICPC区域赛获奖证书.jpg",
            source_excerpt="2025 年 ICPC 国际大学生程序设计竞赛区域赛银奖。",
            confidence=0.98,
            verification_status="verified",
        ),
        FactItem(
            id="fact_award_02",
            fact_type="award",
            canonical_key="award.oss_challenge_2024",
            title="全球高校开源软件创新挑战赛 · 二等奖",
            content_json={"detail": "独立完成文档索引后端与前端交互界面", "date_range": "2024.11"},
            source_type="cert_image",
            source_ref="开源创新挑战赛证书.jpg",
            source_excerpt="全球高校开源软件创新挑战赛二等奖。",
            confidence=0.97,
            verification_status="verified",
        ),
    ]


def _build_seed_conflict() -> FactConflict:
    """构造 1 组跨源 GPA 冲突样例供用户直观体验 Diff 合并。"""
    return FactConflict(
        id="conflict_gpa_01",
        canonical_key="edu.harvard.gpa",
        field_name="value",
        candidate_fact_ids_json=["fact_edu_transcript", "fact_edu_old_pdf"],
        diff_summary_json=[
            {
                "fact_id": "fact_edu_transcript",
                "value": "3.69 / 4.0（专业前 12%）",
                "source_type": "transcript_image",
                "source_ref": "教务系统成绩单_2025秋.png",
            },
            {
                "fact_id": "fact_edu_old_pdf",
                "value": "3.73 / 4.0（早期估算）",
                "source_type": "pdf_resume",
                "source_ref": "周屿安_暑期投递初稿.pdf#p1",
            },
        ],
        status="open",
    )


def _build_one_page_document() -> ResumeDocument:
    """构建默认一页精简版示例（原创内容，严丝合缝 1 页 A4）。"""
    return ResumeDocument(
        schema_version="1.0",
        basics=ResumeBasics(
            name="周屿安",
            target_role="后端与全栈开发 / AI 应用工程师",
            phone="139-0000-4612",
            email="zhouyuan.dev@example.com",
            location="杭州",
            status_line="2026 届本科 · 计算机科学技术",
            links=[
                ResumeLink(
                    label="GitHub",
                    display="github.com/zhouyuan-lab",
                    url="https://github.com/zhouyuan-lab",
                ),
                ResumeLink(
                    label="个人站点",
                    display="zhouyuan.dev",
                    url="https://zhouyuan.dev",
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
                        school="哈佛大学",
                        tags=[],
                        major="26 计算机科学技术",
                        degree="本科",
                        date_range="2022.09 - 2026.06",
                        detail="GPA 3.69 / 4.0（专业前 12%） · 主修：数据结构、操作系统、数据库原理、计算机网络、分布式系统",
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
                        category="编程语言与运行时",
                        skills_text="熟练使用 **Python**、**TypeScript**、**Go** 与 **SQL**，熟悉并发控制、协程调度与内存排查。",
                        fact_refs=["fact_skill_lang"],
                    ),
                    ResumeEntryItem(
                        id="skill_02",
                        category="服务架构与存储",
                        skills_text="熟悉 **FastAPI**、**Node.js**、**PostgreSQL**、**Redis**（Stream / 缓存治理）、**ClickHouse** 与 Docker 部署。",
                        fact_refs=["fact_skill_backend"],
                    ),
                    ResumeEntryItem(
                        id="skill_03",
                        category="AI 与前端工程",
                        skills_text="熟悉 **LangGraph** 流程编排、语义检索与重排、**React 19**、**Vite** 及 **Playwright** 自动化验收。",
                        fact_refs=["fact_skill_ai_fe"],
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
                        title="明澜数据科技",
                        role="后端与全栈研发实习生（数据平台组）",
                        date_range="2025.06 - 2025.09",
                        fact_refs=["fact_exp_intern_01"],
                        bullets=[
                            BulletItem(
                                id="exp_01_b1",
                                text="**时序日志查询重构**：面向日均 **1.2 亿条** 日志聚合慢查询问题，设计 **ClickHouse** 物化视图与冷热分层策略，将 P95 响应耗时从 3.4s 降至 **280ms**。",
                                fact_refs=["fact_exp_intern_01", "fact_metric_ch_p95"],
                            ),
                            BulletItem(
                                id="exp_01_b2",
                                text="**异步报表导出改造**：将同步导出接口迁移至 **Redis Stream** 消费组加分片流式下载，消除高峰期网关超时故障，单节点内存峰值降低 **54%**。",
                                fact_refs=["fact_exp_intern_01"],
                            ),
                            BulletItem(
                                id="exp_01_b3",
                                text="**自动化回归与监控**：在 CI 中补齐核心接口契约校验与轻量压测基线，发版前即可拦截慢 SQL 与字段兼容性回退。",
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
                        title="PulseTrace 轻量级微服务链路追踪与告警看板",
                        role="核心开发者（2 人团队）",
                        link_display="github.com/zhouyuan-lab/pulsetrace",
                        link_url="https://github.com/zhouyuan-lab/pulsetrace",
                        date_range="2025.02 - 2025.05",
                        summary="面向中小型分布式服务的低开销链路采集、拓扑聚合与慢调用排查工具。",
                        fact_refs=["fact_git_pulsetrace"],
                        bullets=[
                            BulletItem(
                                id="proj_01_b1",
                                text="**高吞吐尾部采样**：基于 **Go** 协程池与 ring buffer 实现异常链路优先保留策略，本地 4 核压测下稳定写入 **18,000 spans/s**，存储体积下降 **65%**。",
                                fact_refs=["fact_git_pulsetrace", "fact_metric_trace_tps"],
                            ),
                            BulletItem(
                                id="proj_01_b2",
                                text="**根因聚合降噪**：按调用拓扑归并级联超时告警，减少 **78%** 重复通知，故障平均定位时长压缩至 **90 秒内**。",
                                fact_refs=["fact_git_pulsetrace", "fact_metric_trace_tps"],
                            ),
                            BulletItem(
                                id="proj_01_b3",
                                text="**高密度瀑布图看板**：使用 **React 19** 加 Canvas 虚拟滚动渲染万级 Span 调用树，首屏交互耗时控制在 **120ms**。",
                                fact_refs=["fact_git_pulsetrace"],
                            ),
                        ],
                    ),
                    ResumeEntryItem(
                        id="proj_02",
                        title="DocuLens 研发规范与接口文档智能检索助手",
                        role="独立开发者",
                        link_display="github.com/zhouyuan-lab/doculens",
                        link_url="https://github.com/zhouyuan-lab/doculens",
                        date_range="2024.10 - 2025.01",
                        fact_refs=["fact_git_doculens"],
                        bullets=[
                            BulletItem(
                                id="proj_02_b1",
                                text="**增量索引与双路检索**：基于内容哈希跳过未改动文档，在 **FastAPI** 中编排关键词与向量双路召回，在 200 条接口问答评测集上 Top-3 命中率达 **91%**。",
                                fact_refs=["fact_git_doculens"],
                            ),
                            BulletItem(
                                id="proj_02_b2",
                                text="**流式问答与原文回指**：通过 **SSE** 分段推送结果并附带原文段落定位，平均首字延迟（TTFT）稳定在 **380ms**。",
                                fact_refs=["fact_git_doculens"],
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
                        title="ICPC 国际大学生程序设计竞赛",
                        detail="区域赛银奖（负责链路采集与异常告警模块）",
                        date_range="2025.07",
                        fact_refs=["fact_award_01"],
                    ),
                    ResumeEntryItem(
                        id="award_02",
                        title="全球高校开源软件创新挑战赛",
                        detail="二等奖（独立完成索引后端与前端交互界面）",
                        date_range="2024.11",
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
            title="个人简介",
            visible=True,
            order=0,
            content="26 届计算机科学技术应届生，关注后端基础服务与 **AI 应用工程化**，具备亿级日志查询优化、链路追踪系统搭建与文档检索落地经验。",
            fact_refs=["fact_profile_01"],
        ),
    )
    for idx, mod in enumerate(doc.modules):
        mod.order = idx

    proj_mod = next(m for m in doc.modules if m.id == "mod_projects")
    proj_mod.items.append(
        ResumeEntryItem(
            id="proj_03",
            title="EdgeMeter 本地设备功耗与帧率采集工具",
            role="独立开发者",
            link_display="github.com/zhouyuan-lab/edgemeter",
            link_url="https://github.com/zhouyuan-lab/edgemeter",
            date_range="2024.05 - 2024.08",
            summary="跨平台采集桌面端与测试设备 CPU/GPU 占用及帧率曲线，支持离线 CSV 导出与对比。",
            fact_refs=["fact_git_edgemeter"],
            bullets=[
                BulletItem(
                    id="proj_03_b1",
                    text="**低占用后台采样**：采用环形队列聚合秒级采样指标，连续运行 24 小时常驻内存稳定在 **【待确认】MB**。",
                    fact_refs=["fact_git_edgemeter"],
                ),
                BulletItem(
                    id="proj_03_b2",
                    text="**多设备对比导出**：支持按时间窗筛选异常掉帧片段并一键导出分析表格，减少手工记录成本。",
                    fact_refs=["fact_git_edgemeter"],
                ),
            ],
        )
    )
    doc.style.font_size_pt = 9.5
    doc.style.line_height = 1.44
    return doc


def build_sample_resume_document() -> ResumeDocument:
    """生成标准示例简历文档（清空 fact_refs，避免删除演示资料库后产生悬空引用）。"""
    doc = _build_one_page_document().model_copy(deep=True)
    doc.basics.fact_refs = []
    for mod in doc.modules:
        mod.fact_refs = []
        for item in mod.items:
            item.fact_refs = []
            for bullet in item.bullets:
                bullet.fact_refs = []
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
            title="后端与 AI 应用（一页精简版）",
            slug="backend-ai-one-page",
            parent_version_id="res_master_full",
            target_role="后端与全栈开发 / AI 应用工程师",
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
            target_role="后端 / 全栈 / 桌面工具",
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
