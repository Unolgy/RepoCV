"""一键整份中英双语简历翻译服务（LLM 精翻优先 + 高频专业词典兜底）。"""

from __future__ import annotations

import json
import re
from typing import Literal

from sqlalchemy.orm import Session

from app.schemas.resume import ResumeDocument
from app.services.ai_cache import build_cache_key, get_cached_result, set_cached_result
from app.services.llm_client import LlmClient

_MODULE_TITLE_ZH_EN: dict[str, str] = {
    "个人简介": "Summary",
    "自我评价": "Summary",
    "求职意向": "Target Role",
    "教育背景": "Education",
    "专业技能": "Technical Skills",
    "实习经历": "Internship Experience",
    "工作经历": "Work Experience",
    "核心项目经历": "Selected Projects",
    "项目经历": "Projects",
    "校园经历": "Campus Experience",
    "竞赛荣誉": "Honors & Awards",
    "荣誉证书": "Honors & Awards",
    "证书资质": "Certifications",
    "兴趣爱好": "Interests",
    "报考信息": "Exam Info",
    "补充信息": "Additional Info",
}

_MODULE_TITLE_EN_ZH: dict[str, str] = {v.lower(): k for k, v in _MODULE_TITLE_ZH_EN.items()}

_PHRASES_ZH_EN: tuple[tuple[str, str], ...] = (
    ("哈佛大学", "Harvard University"),
    ("26 计算机科学技术", "Computer Science & Technology (Class of 2026)"),
    ("计算机科学技术", "Computer Science & Technology"),
    ("计算机科学与技术", "Computer Science & Technology"),
    ("软件工程", "Software Engineering"),
    ("2026 届本科", "B.S. Candidate, Class of 2026"),
    ("后端与全栈开发 / AI 应用工程师", "Backend & Full-Stack / AI Application Engineer"),
    ("后端与全栈研发实习生", "Backend & Full-Stack Engineering Intern"),
    ("核心开发者（2 人团队）", "Core Developer (Team of 2)"),
    ("独立开发者", "Sole Developer"),
    ("本科", "B.S."),
    ("硕士", "M.S."),
    ("博士", "Ph.D."),
    ("杭州", "Hangzhou"),
    ("上海", "Shanghai"),
    ("北京", "Beijing"),
    ("深圳", "Shenzhen"),
    ("广州", "Guangzhou"),
    ("编程语言与运行时", "Languages & Runtime"),
    ("服务架构与存储", "Backend & Storage"),
    ("AI 与前端工程", "AI & Frontend"),
    ("专业前 12%", "Top 12%"),
    ("主修：", "Coursework: "),
    ("数据结构", "Data Structures"),
    ("操作系统", "Operating Systems"),
    ("数据库原理", "Database Systems"),
    ("计算机网络", "Computer Networks"),
    ("分布式系统", "Distributed Systems"),
    ("ICPC 国际大学生程序设计竞赛", "ICPC Regional Contest"),
    ("区域赛银奖", "Silver Medalist"),
    ("全球高校开源软件创新挑战赛", "Global University Open-Source Innovation Challenge"),
    ("二等奖", "Second Prize"),
    ("一等奖", "First Prize"),
    ("熟练使用", "Proficient in"),
    ("熟悉", "Experienced with"),
    ("数据平台组", "Data Platform Team"),
    ("明澜数据科技", "Minglan Data Technologies"),
)


def _dict_translate_text(text: str, target_lang: Literal["en", "zh"]) -> str:
    if not text:
        return ""
    out = text
    if target_lang == "en":
        if out.strip() in _MODULE_TITLE_ZH_EN:
            return _MODULE_TITLE_ZH_EN[out.strip()]
        for zh, en in _PHRASES_ZH_EN:
            out = out.replace(zh, en)
        return out
    low = out.strip().lower()
    if low in _MODULE_TITLE_EN_ZH:
        return _MODULE_TITLE_EN_ZH[low]
    for zh, en in _PHRASES_ZH_EN:
        out = re.sub(re.escape(en), zh, out, flags=re.IGNORECASE)
    return out


def _collect_strings(doc: ResumeDocument) -> tuple[list[str], list[tuple[str, ...]]]:
    """收集文档中需要翻译的文本及对应回写路径。"""
    texts: list[str] = []
    paths: list[tuple[str, ...]] = []

    def _add(val: str, path: tuple[str, ...]) -> None:
        if val and val.strip():
            texts.append(val)
            paths.append(path)

    _add(doc.basics.target_role, ("basics", "target_role"))
    _add(doc.basics.location, ("basics", "location"))
    _add(doc.basics.status_line, ("basics", "status_line"))
    _add(doc.basics.tagline, ("basics", "tagline"))

    for mi, mod in enumerate(doc.modules):
        _add(mod.title, ("mod", str(mi), "title"))
        _add(mod.content, ("mod", str(mi), "content"))
        for ii, it in enumerate(mod.items):
            for field in ("title", "role", "school", "major", "degree", "detail", "category", "skills_text", "summary"):
                val = getattr(it, field, "")
                if val:
                    _add(val, ("item", str(mi), str(ii), field))
            for bi, b in enumerate(it.bullets):
                _add(b.text, ("bullet", str(mi), str(ii), str(bi)))

    return texts, paths


def _apply_strings(doc: ResumeDocument, paths: list[tuple[str, ...]], values: list[str]) -> None:
    for path, val in zip(paths, values, strict=False):
        if not val or not val.strip():
            continue
        kind = path[0]
        if kind == "basics":
            setattr(doc.basics, path[1], val.strip())
        elif kind == "mod":
            setattr(doc.modules[int(path[1])], path[2], val.strip())
        elif kind == "item":
            setattr(doc.modules[int(path[1])].items[int(path[2])], path[3], val.strip())
        elif kind == "bullet":
            doc.modules[int(path[1])].items[int(path[2])].bullets[int(path[3])].text = val.strip()


def translate_resume_document(
    db: Session,
    doc: ResumeDocument,
    target_lang: Literal["en", "zh"],
) -> tuple[ResumeDocument, str]:
    """将整份简历翻译为英文或中文（保留加粗标记与所有数字指标）。"""
    cloned = doc.model_copy(deep=True)
    texts, paths = _collect_strings(cloned)
    if not texts:
        return cloned, "dictionary_fallback"

    llm = LlmClient(db)
    sig = llm.text_model_signature()
    cache_payload = json.dumps({"lang": target_lang, "texts": texts}, ensure_ascii=False).encode("utf-8")
    cache_key = build_cache_key("resume_translate", cache_payload, sig, "v1")

    if llm.is_text_configured():
        cached = get_cached_result(db, cache_key)
        if cached and isinstance(cached.get("items"), list) and len(cached["items"]) == len(texts):
            _apply_strings(cloned, paths, [str(x) for x in cached["items"]])
            return cloned, "llm_cached"

        lang_desc = "地道专业的美式英文技术简历（使用 Built/Designed/Reduced 等强动词，无中式英语）" if target_lang == "en" else "简洁专业的中文工程简历"
        translated_all: list[str] = []
        batch_size = 24
        ok = True
        for start in range(0, len(texts), batch_size):
            batch = texts[start : start + batch_size]
            parsed = llm.chat_json(
                f"你是资深双语技术简历翻译官。将输入的 JSON 字符串数组逐条翻译为{lang_desc}。"
                "必须严格保留所有 `**加粗**` 标记、数字、百分比、专有技术名词（Python/FastAPI/ClickHouse 等）与 `【待确认】` 占位符，数组长度必须与输入完全一致。"
                '只输出 JSON：{"items":["...","..."]}。',
                json.dumps(batch, ensure_ascii=False),
                temperature=0.0,
            )
            items = parsed.get("items") if isinstance(parsed, dict) else None
            if isinstance(items, list) and len(items) == len(batch):
                translated_all.extend(str(x) for x in items)
            else:
                ok = False
                break
        if ok and len(translated_all) == len(texts):
            _apply_strings(cloned, paths, translated_all)
            set_cached_result(
                db,
                cache_key,
                task_type="resume_translate",
                model_signature=sig,
                payload={"items": translated_all},
            )
            return cloned, "llm"

    fallback_vals = [_dict_translate_text(t, target_lang) for t in texts]
    _apply_strings(cloned, paths, fallback_vals)
    return cloned, "dictionary_fallback"
