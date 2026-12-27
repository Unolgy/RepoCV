"""Boss HR 对话角色识别、意图分类、风险评级与未记录技能边界校验。"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import FactItem, ProjectPitchCard, ResumeVersion
from app.services.ats_scorer import _KNOWN_TERMS

_INTERVIEW_TIME_RE = re.compile(
    r"(?:周[一二三四五六日天]|星期[一二三四五六日天]|今天|明天|后天|下周[一二三四五六日天]|\d{1,2}月\d{1,2}[日号])"
    r"[^。\n,，]{0,10}?(?:(?:上午|下午|晚上)\s*)?(?:\d{1,2}[:：点]\d{0,2}(?:分)?)?"
)
_MEETING_TOOL_RE = re.compile(
    r"(腾讯会议|飞书会议|钉钉会议|Zoom|Teams|线下面试|现场面试|电话面试)", re.IGNORECASE
)


def _detect_persona(hr_title: str, message_text: str) -> str:
    t = f"{hr_title} {message_text}".lower()
    if any(k in t for k in ("猎头", "顾问", "headhunter")):
        return "headhunter"
    if any(
        k in t
        for k in ("总监", "架构师", "负责人", "tech lead", "cto", "leader", "主管", "经理", "工程师", "研发", "算法", "主程")
    ):
        if not any(k in hr_title.lower() for k in ("招聘", "hr", "人事")):
            return "tech_lead"
    if any(k in message_text for k in ("底层", "原理", "架构", "并发", "qps", "吞吐", "源码", "怎么实现", "权衡", "压测")):
        return "tech_lead"
    return "hr"


def _collect_user_skill_corpus(
    db: Session,
    resume_plain_text_fn: Callable[[ResumeVersion], str],
) -> str:
    parts: list[str] = []
    for row in db.query(ResumeVersion).all():
        parts.append(resume_plain_text_fn(row))
    for fact in db.query(FactItem).filter(FactItem.verification_status == "verified").all():
        parts.extend([fact.title, fact.source_excerpt, json.dumps(fact.content_json or {}, ensure_ascii=False)])
    for p in db.query(ProjectPitchCard).all():
        parts.extend([p.project_name, *(p.tech_keywords_json or []), p.pitch_60s, p.deep_dive])
    return "\n".join(parts).lower()


def _detect_ungrounded_asked_terms(
    db: Session,
    message_text: str,
    resume_plain_text_fn: Callable[[ResumeVersion], str],
) -> list[str]:
    if not re.search(r"(会不会|会用|熟悉|了解|做过|用过|掌握|精通|经验吗|有没有)", message_text):
        return []
    corpus = _collect_user_skill_corpus(db, resume_plain_text_fn)
    msg_low = message_text.lower()
    ungrounded: list[str] = []
    for term in _KNOWN_TERMS:
        if len(term) < 2:
            continue
        t_low = term.lower()
        if re.fullmatch(r"[a-z0-9.+#-]+", t_low):
            if not re.search(rf"(?<![a-z0-9]){re.escape(t_low)}(?![a-z0-9])", msg_low):
                continue
        else:
            if t_low not in msg_low:
                continue
        if t_low not in corpus:
            ungrounded.append(term)
    for extra in ("Solidity", "Web3", "Flutter", "SwiftUI", "Unity", "Unreal"):
        if extra.lower() in msg_low and extra.lower() not in corpus and extra not in ungrounded:
            ungrounded.append(extra)
    return list(dict.fromkeys(ungrounded))


def _extract_interview_info(message_text: str) -> dict[str, Any]:
    tm = _INTERVIEW_TIME_RE.search(message_text)
    tool = _MEETING_TOOL_RE.search(message_text)
    return {
        "raw_time_hint": tm.group(0).strip() if tm else "",
        "meeting_tool": tool.group(0).strip() if tool else "",
        "summary": message_text[:120].strip(),
    }


def _classify_hr_message(
    db: Session,
    message_text: str,
    resume_plain_text_fn: Callable[[ResumeVersion], str],
) -> tuple[str, str, str, str, list[str], dict[str, Any]]:
    """返回 (intent, new_state, risk_level, risk_reason, ungrounded_terms, extracted_interview)。"""
    text = message_text.strip()
    ungrounded = _detect_ungrounded_asked_terms(db, text, resume_plain_text_fn)

    if any(k in text for k in ("约面", "面试时间", "一面", "二面", "三面", "腾讯会议", "飞书会议", "钉钉会议", "方便面试")):
        return (
            "interview_invite",
            "interview_invited",
            "red",
            "涉及具体面试邀约与时间确认，已暂停自动回复并提取时间",
            ungrounded,
            _extract_interview_info(text),
        )
    if any(k in text for k in ("期望薪资", "薪资范围", "底薪", "月薪", "年包", "总包", "降薪", "期望多少", "薪资预期")):
        return (
            "salary_negotiation",
            "logistics_check",
            "red",
            "涉及薪资谈判，强制交由本人确认",
            ungrounded,
            {},
        )
    if re.search(r"(微信|vx|v信|加个微|手机号|电话联系|留个电话)", text, re.IGNORECASE):
        return (
            "contact_exchange",
            "logistics_check",
            "red",
            "对方索要私人联系方式，强制由本人决定",
            ungrounded,
            {},
        )
    if any(k in text for k in ("笔试", "测评", "算法题链接", "机试")):
        return (
            "online_assessment",
            "tech_check",
            "red",
            "收到笔试/测评信息，已提醒本人处理",
            ungrounded,
            {},
        )
    if ungrounded:
        return (
            "ungrounded_skill",
            "tech_check",
            "red",
            f"对方询问了事实库未记录的技术（{'、'.join(ungrounded[:4])}），严禁瞎编，请本人确认",
            ungrounded,
            {},
        )
    if re.search(r"(发.*简历|附件简历|一份简历|看下简历|简历发我)", text):
        return ("resume_request", "resume_requested", "green", "对方索要附件简历（常规消息）", [], {})
    if any(k in text for k in ("到岗", "实习几个月", "实习多久", "每周几天", "毕业", "在校", "哪年届", "远程", "坐班", "工作城市")):
        return ("logistics_check", "logistics_check", "green", "询问到岗或基本情况（按你的设置回复）", [], {})
    if any(k in text for k in ("底层", "原理", "架构", "怎么实现", "高并发", "qps", "吞吐", "为什么选", "怎么优化", "压测", "排查")):
        return ("tech_deep_dive", "tech_check", "yellow", "技术细节追问，建议确认引用证据后发送", [], {})
    if any(k in text for k in ("介绍", "项目", "做过什么", "亮点", "负责什么")):
        return ("project_intro", "tech_check", "green", "常规项目介绍（引用已核验讲解卡）", [], {})
    if any(k in text for k in ("换个岗位", "考虑其他", "另一个岗")):
        return ("role_change", "icebreak", "yellow", "对方推荐调剂岗位，建议确认", [], {})
    return ("icebreak", "icebreak", "green", "常规打招呼（常规消息）", [], {})
