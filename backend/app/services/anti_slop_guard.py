"""反 AI 扫描味与防幻觉【待确认】确定性校验器。

在 AI 润色出口、编辑器实时诊断与 PDF 正式导出门禁处复用同一套规则，
确保简历不含源码内部文件名、内部函数名、小样本 100% 注水与 AI 汇报黑话。
"""

from __future__ import annotations

import re

from app.schemas.resume import LintIssue, LintReport, ResumeDocument

# 允许出现的通用技术栈名称（包含点号后缀但不属于仓库内部源码文件）
_ALLOWED_TECH_DOT_NAMES = {
    "node.js",
    "next.js",
    "vue.js",
    "nuxt.js",
    "react.js",
    "express.js",
    "three.js",
    "d3.js",
    "chart.js",
    "nest.js",
    "electron.js",
    "alpine.js",
    "solid.js",
    "svelte.js",
    "angular.js",
    "fabric.js",
    "socket.io",
    "asp.net",
    "vb.net",
}

_SOURCE_FILE_RE = re.compile(
    r"(?<![A-Za-z0-9_])([A-Za-z0-9_./-]+\.(?:py|ts|tsx|js|jsx|mjs|cjs|json|csv|yaml|yml|sql|sh|bat|ps1|toml|ini))(?![A-Za-z0-9_])",
    re.IGNORECASE,
)

_INTERNAL_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9])((?:eval|evals|scripts|utils|helpers|internal|tests|fixtures|prompts)/[A-Za-z0-9_./-]*)",
    re.IGNORECASE,
)

_SNAKE_FUNC_RE = re.compile(r"\b([a-z][a-z0-9]*_[a-z0-9_]+)\s*\(")

_REPO_COUNT_RE = re.compile(
    r"(?:共|包含|新增|编写|沉淀|累计)?\s*\d+\s*个\s*(?:代码文件|源码文件|脚本文件|测试脚本|模块文件|Python 文件|py 文件|ts 文件|工具函数)"
)

# 小样本 100% 检测：如 10/10、43/43 或“20 条测试集 100%”
_SMALL_FRACTION_RE = re.compile(r"(?<!\d)(\d{1,2})\s*/\s*(\d{1,2})(?!\d)")
_SMALL_SAMPLE_PCT_RE = re.compile(
    r"(\d{1,2})\s*(?:条|个|道|份|组|张|篇|次)\s*(?:自建|本地|模拟|测试|回归|样例|样本|用例)[^。；\n]{0,18}?100%"
)

# AI 汇报黑话词库及真人工程师替代建议
_AI_BUZZWORDS: tuple[tuple[str, str], ...] = (
    ("全链路闭环", "改为具体流程描述，如「打通解析、检索与引用回溯流程」"),
    ("白盒溯源", "改为「支持逐句回溯原文出处与引用位置」"),
    ("五维评估", "改为具体指标名称，如「按召回率、延迟与准确性评估」"),
    ("全景大盘", "改为「监控看板」或「核心指标看板」"),
    ("赋能", "改为「支撑」「辅助」或直接描述解决了什么效率/成本问题"),
    ("闭环", "改为「完整流程」「自动流转」或「从提交到上线」"),
    ("护栏", "改为「校验规则」「前置拦截」或「安全限制」"),
    ("多维", "直接列出具体维度，如「按关键词、量化指标与结构检查」"),
    ("颗粒度", "改为「切分粒度」或「统计口径」"),
    ("抓手", "改为具体手段或工具名"),
    ("组合拳", "改为具体的 2–3 项协同动作"),
    ("底座", "改为「基础层」「底层服务」或「公共组件」"),
)

_UNCONFIRMED_RE = re.compile(r"【待确认】|\[待确认\]")
_BROKEN_BOLD_RE = re.compile(r"\*{3,}")


def _strip_rich_markup(text: str) -> str:
    """剥离安全富文本标签与图片/链接地址，避免误报源码路径或虚增可见字数。"""
    cleaned = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", text)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"</?(?:u|sup|sub|span)(?:\s+[^>]*)?>", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", cleaned)
    cleaned = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"\1", cleaned)
    return cleaned


def _visible_length(text: str) -> int:
    """剔除富文本标记后估算可见字符宽度（中文计 1，ASCII 计 0.55）。"""
    clean = _strip_rich_markup(text)
    total = 0.0
    for ch in clean:
        total += 1.0 if ord(ch) > 127 else 0.55
    return int(round(total))


def lint_text(
    text: str,
    *,
    module_id: str = "",
    entry_id: str = "",
    bullet_id: str = "",
    check_orphan: bool = False,
) -> list[LintIssue]:
    """检查单段文本中的防幻觉占位、源码痕迹、小样本注水与 AI 黑话。"""
    issues: list[LintIssue] = []
    if not text:
        return issues
    raw_text = text
    text = _strip_rich_markup(text)

    # 1. 未确认占位符
    for match in _UNCONFIRMED_RE.finditer(text):
        issues.append(
            LintIssue(
                category="unconfirmed",
                severity="error",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=match.group(0),
                message="存在未核实的量化指标占位符，正式导出 PDF 前必须核实或删改。",
                suggestion="对照源码、实验日志或成绩单确认真实数值后替换，若无法核实请改为定性描述。",
            )
        )

    # 2. 仓库内部文件名
    for match in _SOURCE_FILE_RE.finditer(text):
        token = match.group(1)
        if token.lower() in _ALLOWED_TECH_DOT_NAMES:
            continue
        # 放行域名形式如 github.com/foo.js
        if token.lower().startswith(("http://", "https://")):
            continue
        issues.append(
            LintIssue(
                category="code_leak",
                severity="warning",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=token,
                message="出现疑似内部源码文件名或配置文件名。",
                suggestion="改用业务或模块职责描述，例如「检索重排服务」或「导出校验模块」。",
            )
        )

    # 3. 内部目录路径
    for match in _INTERNAL_PATH_RE.finditer(text):
        issues.append(
            LintIssue(
                category="code_leak",
                severity="warning",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=match.group(1),
                message="出现仓库内部目录路径。",
                suggestion="移除路径细节，直接说明功能目标与验证效果。",
            )
        )

    # 4. 内部蛇形函数名调用
    for match in _SNAKE_FUNC_RE.finditer(text):
        issues.append(
            LintIssue(
                category="code_leak",
                severity="warning",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=f"{match.group(1)}()",
                message="出现疑似内部函数名，招聘方关注架构取舍而非源码符号。",
                suggestion="概括为对应的机制或能力名称。",
            )
        )

    # 5. 仓库文件数 / 脚本数注水
    for match in _REPO_COUNT_RE.finditer(text):
        issues.append(
            LintIssue(
                category="inflated_metric",
                severity="warning",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=match.group(0).strip(),
                message="不建议以仓库文件数或测试脚本数作为成果指标。",
                suggestion="改用性能延迟、吞吐、成本下降或公开基准表现。",
            )
        )

    # 6. 小样本 100% 通过率
    for match in _SMALL_FRACTION_RE.finditer(text):
        num, den = int(match.group(1)), int(match.group(2))
        if den >= 2 and den < 100 and num == den:
            # 排除日期 12/12 或类似正常分数仅当周边含测试/通过/正确/100% 语义
            ctx_start = max(0, match.start() - 12)
            ctx_end = min(len(text), match.end() + 14)
            ctx = text[ctx_start:ctx_end]
            if any(k in ctx for k in ("测试", "用例", "回归", "样本", "通过", "正确", "准确", "召回", "100%", "题")):
                issues.append(
                    LintIssue(
                        category="inflated_metric",
                        severity="warning",
                        module_id=module_id,
                        entry_id=entry_id,
                        bullet_id=bullet_id,
                        matched_text=match.group(0),
                        message=f"小样本满分（{num}/{den}）易被面试官视为自建测试注水。",
                        suggestion="小规模自建测试改为定性表述，如「覆盖关键边界场景并通过回归验证」。",
                    )
                )

    for match in _SMALL_SAMPLE_PCT_RE.finditer(text):
        issues.append(
            LintIssue(
                category="inflated_metric",
                severity="warning",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=match.group(0),
                message="百条以内小样本测试的 100% 宣称缺乏统计说服力。",
                suggestion="改为定性描述，或替换为大规模公开数据集/线上真实指标。",
            )
        )

    # 7. AI 汇报黑话（先长词后短词，避免重复命中子串）
    covered_spans: list[tuple[int, int]] = []
    for word, tip in _AI_BUZZWORDS:
        start = 0
        while True:
            idx = text.find(word, start)
            if idx == -1:
                break
            end = idx + len(word)
            if not any(s <= idx and end <= e for s, e in covered_spans):
                covered_spans.append((idx, end))
                issues.append(
                    LintIssue(
                        category="ai_buzzword",
                        severity="warning",
                        module_id=module_id,
                        entry_id=entry_id,
                        bullet_id=bullet_id,
                        matched_text=word,
                        message=f"检测到高频模板化汇报词「{word}」。",
                        suggestion=tip,
                    )
                )
            start = end

    # 8. 异常连续星号标记（如 ****空加粗**** 或漏写闭合，需在剥离富文本前扫描 raw_text）
    for match in _BROKEN_BOLD_RE.finditer(raw_text):
        issues.append(
            LintIssue(
                category="format_issue",
                severity="warning",
                module_id=module_id,
                entry_id=entry_id,
                bullet_id=bullet_id,
                matched_text=match.group(0),
                message="检测到连续多个星号标记（如 ****），可能是多余或未闭合的加粗符号。",
                suggestion="删掉多余星号，或确保每组 **关键词** 成对闭合。",
            )
        )

    # 9. 孤字折行启发式提示（约 53~58 或 106~113 等效中文宽易出现 2-4 字尾行）
    if check_orphan:
        vlen = _visible_length(text)
        if 53 <= vlen <= 58 or 106 <= vlen <= 113:
            issues.append(
                LintIssue(
                    category="orphan_line",
                    severity="info",
                    module_id=module_id,
                    entry_id=entry_id,
                    bullet_id=bullet_id,
                    matched_text=f"约 {vlen} 字",
                    message="该条长度接近单栏折行边界，容易多出 2–4 字尾行浪费整行高度。",
                    suggestion="可精简 3–5 个虚词收齐至上一行，腾出约 1 行空间。",
                )
            )

    return issues


def lint_document(doc: ResumeDocument) -> LintReport:
    """对整份 ResumeDocument 执行防幻觉与去 AI 味诊断，返回评分与问题清单。"""
    issues: list[LintIssue] = []

    if doc.basics.target_role:
        issues.extend(lint_text(doc.basics.target_role, module_id="basics"))
    if doc.basics.status_line:
        issues.extend(lint_text(doc.basics.status_line, module_id="basics"))

    for mod in doc.modules:
        if not mod.visible:
            continue
        if mod.content:
            issues.extend(lint_text(mod.content, module_id=mod.id, check_orphan=False))
        for item in mod.items:
            if item.detail:
                issues.extend(lint_text(item.detail, module_id=mod.id, entry_id=item.id))
            if item.summary:
                issues.extend(lint_text(item.summary, module_id=mod.id, entry_id=item.id))
            if item.skills_text:
                issues.extend(lint_text(item.skills_text, module_id=mod.id, entry_id=item.id))
            for bullet in item.bullets:
                bullet_issues = lint_text(
                    bullet.text,
                    module_id=mod.id,
                    entry_id=item.id,
                    bullet_id=bullet.id,
                    check_orphan=True,
                )
                issues.extend(bullet_issues)

    unconfirmed_count = sum(1 for i in issues if i.category == "unconfirmed")
    error_count = sum(1 for i in issues if i.severity == "error")
    warning_count = sum(1 for i in issues if i.severity == "warning")
    info_count = sum(1 for i in issues if i.severity == "info")

    # 评分：未确认每处扣 12 分，警告每处扣 6 分，信息提示扣 1 分
    penalty = error_count * 12 + warning_count * 6 + info_count * 1
    score = max(0, min(100, 100 - penalty))

    return LintReport(
        score=score,
        unconfirmed_count=unconfirmed_count,
        error_count=error_count,
        warning_count=warning_count,
        info_count=info_count,
        issues=issues,
    )


def enrich_document_diagnostics(doc: ResumeDocument) -> tuple[ResumeDocument, LintReport]:
    """同步刷新每条 bullet 的 has_unconfirmed / slop_warnings 字段。"""
    report = lint_document(doc)
    by_bullet: dict[tuple[str, str, str], list[LintIssue]] = {}
    for issue in report.issues:
        if issue.bullet_id:
            key = (issue.module_id, issue.entry_id, issue.bullet_id)
            by_bullet.setdefault(key, []).append(issue)

    for mod in doc.modules:
        for item in mod.items:
            for bullet in item.bullets:
                found = by_bullet.get((mod.id, item.id, bullet.id), [])
                bullet.has_unconfirmed = any(i.category == "unconfirmed" for i in found)
                bullet.slop_warnings = [
                    f"{i.matched_text}：{i.message}"
                    for i in found
                    if i.category in ("code_leak", "inflated_metric", "ai_buzzword")
                ]

    return doc, report
