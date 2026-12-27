"""Boss 聊天文本净化器、短句拆气泡、薪资与 HR 活跃度解析工具。"""

from __future__ import annotations

import re

_SALARY_K_RE = re.compile(r"(\d+(?:\.\d+)?)\s*[-–~至]\s*(\d+(?:\.\d+)?)\s*[kK]")
_SALARY_DAY_RE = re.compile(r"(\d+(?:\.\d+)?)\s*[-–~至]\s*(\d+(?:\.\d+)?)\s*元\s*/\s*天")
_SALARY_SINGLE_K_RE = re.compile(r"(\d+(?:\.\d+)?)\s*[kK]")
_METRIC_RE = re.compile(
    r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:spans/s|QPS|TPS|ms|%|倍|万|亿|条|人|秒|分钟|s\b)"
)

_BOSS_BUZZWORD_MAP: tuple[tuple[str, str], ...] = (
    ("全链路闭环", "完整流程"),
    ("白盒溯源", "逐条回溯来源"),
    ("主导/核心参与过", "做过"),
    ("主导/核心参与", "做过"),
    ("主导/参与过", "做过"),
    ("主导/参与", "做过"),
    ("比较贴合我之前的方向", "和我平时做的方向挺像"),
    ("非常荣幸", "很高兴"),
    ("深感认同", "挺认同"),
    ("毛遂自荐", "来聊聊"),
    ("想顺便请教下", "好奇问下"),
    ("实话实说，", "这块我老实说"),
    ("我这边的情况是：", ""),
    ("高度契合", "比较贴合"),
    ("非常契合", "比较匹配"),
    ("赋能", "支撑"),
    ("闭环", "完整流程"),
    ("抓手", "具体手段"),
    ("护栏", "校验规则"),
    ("颗粒度", "粒度"),
    ("多维", "多方面"),
    ("贵司", "你们团队"),
    ("底座", "基础服务"),
)


def strip_markdown_for_boss(text: str) -> str:
    """将文本净化为适合 Boss 直聘聊天窗口发送的真人口语纯文本，保留 C++、18,000 spans/s 等技术写法。"""
    s = (text or "").strip()
    if not s:
        return ""
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", s)
    s = re.sub(r"__([^_]+)__", r"\1", s)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    s = re.sub(r"^\s{0,3}(?:#{1,6}|[-*•◦▪◆▸])\s+", "", s, flags=re.MULTILINE)
    s = re.sub(r"^\s*\d+[.、)]\s+", "", s, flags=re.MULTILINE)
    s = re.sub(r"^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*", "", s, flags=re.MULTILINE)
    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r"\1", s)
    s = re.sub(r"[「」『』【】]", "", s)
    s = re.sub(r"—+", "，", s)
    for bad, good in _BOSS_BUZZWORD_MAP:
        s = s.replace(bad, good)
    s = re.sub(r"[ \t]+([，。！？；：、])", r"\1", s)
    s = re.sub(r"，{2,}", "，", s)
    s = re.sub(r"。{2,}", "。", s)
    s = re.sub(r"[，,]\s*([。！？])", r"\1", s)
    s = re.sub(r"。\s*[，,]", "。", s)
    s = re.sub(r"([\u4e00-\u9fff])[ \t]+([A-Za-z0-9])", r"\1\2", s)
    s = re.sub(r"([A-Za-z0-9%])[ \t]+([\u4e00-\u9fff])", r"\1\2", s)
    s = re.sub(r"[ \t]+\n", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    s = re.sub(r"[ \t]{2,}", " ", s)
    return s.strip()


def _natural_project_name(name: str) -> str:
    """将长简历项目标题缩短为聊天里自然的简称，避免背完整简历行标题。"""
    clean = strip_markdown_for_boss(name or "").strip()
    if not clean:
        return "这个项目"
    m = re.match(r"^([A-Za-z][A-Za-z0-9._-]{2,20})\s*[\u4e00-\u9fff]", clean)
    if m:
        return m.group(1)
    head = re.split(r"[|｜/·:：\-–—]", clean, maxsplit=1)[0].strip()
    if 2 <= len(head) <= 14:
        return head
    return clean[:14].rstrip("，,、 ")


def _casualize_bullet(bullet: str) -> str:
    """去掉简历要点开头的书面小标题标签（如 增量索引与双路检索：），保留自然中文语句。"""
    clean = strip_markdown_for_boss(bullet or "").strip()
    clean = re.sub(r"^[\u4e00-\u9fffA-Za-z0-9+/#&·]{2,14}[:：]\s*", "", clean)
    return clean.strip()


def split_into_boss_bubbles(text: str, max_single_len: int = 115) -> list[str]:
    """长回复按中文句界拆成最多 2 条自然短气泡，模拟真人打字节奏。"""
    clean = strip_markdown_for_boss(text)
    if not clean:
        return []
    if len(clean) <= max_single_len:
        return [clean]
    parts = [p.strip() for p in re.split(r"(?<=[。！？；\n])", clean) if p.strip()]
    if len(parts) <= 1:
        return [clean]
    first: list[str] = []
    cur_len = 0
    for idx, p in enumerate(parts):
        if idx > 0 and cur_len + len(p) > max_single_len:
            second = "".join(parts[idx:]).strip()
            return ["".join(first).strip(), second] if second else ["".join(first).strip()]
        first.append(p)
        cur_len += len(p)
    return [clean]


def parse_salary_k(salary_raw: str) -> tuple[int | None, int | None]:
    """将常见 Boss 薪资文案折算为月薪千位数区间 (min_k, max_k)。"""
    raw = (salary_raw or "").strip()
    if not raw or "面议" in raw:
        return None, None
    m_k = _SALARY_K_RE.search(raw)
    if m_k:
        return int(round(float(m_k.group(1)))), int(round(float(m_k.group(2))))
    m_day = _SALARY_DAY_RE.search(raw)
    if m_day:
        low_k = max(1, int(round(float(m_day.group(1)) * 21.75 / 1000.0)))
        high_k = max(low_k, int(round(float(m_day.group(2)) * 21.75 / 1000.0)))
        return low_k, high_k
    m_single = _SALARY_SINGLE_K_RE.search(raw)
    if m_single:
        v = int(round(float(m_single.group(1))))
        return v, v
    return None, None


def parse_hr_active_days(hr_active_text: str) -> int | None:
    """估算 HR 最近活跃距今天数。"""
    t = (hr_active_text or "").strip()
    if not t:
        return None
    if any(k in t for k in ("刚刚", "在线", "今日", "今天", "分钟前", "小时前")):
        return 0
    if "昨日" in t or "昨天" in t:
        return 1
    if "3日" in t or "三天" in t:
        return 3
    if "本周" in t or "7日" in t or "一周" in t:
        return 5
    if "本月" in t or "30天" in t or "近一月" in t:
        return 15
    if "2个月" in t or "两月" in t:
        return 60
    if "3个月" in t or "三月" in t:
        return 90
    if "半年" in t or "停招" in t or "一年" in t or "去年" in t:
        return 180
    m = re.search(r"(\d+)\s*天", t)
    if m:
        return int(m.group(1))
    m_mon = re.search(r"(\d+)\s*个?月", t)
    if m_mon:
        return int(m_mon.group(1)) * 30
    return None
