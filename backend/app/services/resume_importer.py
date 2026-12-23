"""旧简历一键导入解析器（PDF / DOCX / Markdown / TXT → 完整结构化 ResumeDocument）。"""

from __future__ import annotations

import io
import re
import uuid
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from sqlalchemy.orm import Session

from app.schemas.resume import (
    BulletItem,
    ModuleType,
    ResumeBasics,
    ResumeDocument,
    ResumeEntryItem,
    ResumeLink,
    ResumeModule,
)
from app.services.ai_cache import build_cache_key, get_cached_result, set_cached_result
from app.services.llm_client import LlmClient

_CACHE_VERSION = "v2"
_INDENT_BULLET_RE = re.compile(r"^([ \t]*)(?:[-*•◦▸▪–]|\(\d+\)|[①-⑩]|\d+[.)、])\s+(.*)$")
_PLAIN_BULLET_RE = re.compile(r"^(?:[-*•◦▸▪–]|\(\d+\)|[①-⑩]|\d+[.)、])\s*")


def _detect_bullet_indent(raw_line: str) -> tuple[bool, int, str]:
    """保留行首缩进检测要点层级（2 空格或 1 Tab = 二级，4 空格或 2 Tab = 三级）。"""
    m = _INDENT_BULLET_RE.match(raw_line)
    if not m:
        return False, 0, raw_line.strip()
    ws = m.group(1).replace("\t", "  ")
    indent = 2 if len(ws) >= 4 else (1 if len(ws) >= 2 else 0)
    return True, indent, m.group(2).strip()

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_PHONE_RE = re.compile(r"(?:\+?86[- ]?)?(1[3-9]\d[- ]?\d{4}[- ]?\d{4})")
_URL_RE = re.compile(r"(?:https?://)?(?:www\.)?(github\.com/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)?|gitee\.com/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)?)", re.I)
_DATE_RANGE_RE = re.compile(
    r"(20\d{2}[./年-]\d{1,2}(?:月)?(?:\s*[-~至—–]\s*(?:20\d{2}[./年-]\d{1,2}(?:月)?|至今|现在|Present))?)",
    re.I,
)

_SECTION_MAP: tuple[tuple[tuple[str, ...], ModuleType, str], ...] = (
    (("个人简介", "自我评价", "个人总结", "summary", "profile", "about"), "summary", "个人简介"),
    (("求职意向", "target role", "objective"), "job_intent", "求职意向"),
    (("教育背景", "教育经历", "学历", "education"), "education", "教育背景"),
    (("专业技能", "技术栈", "核心技能", "技能特长", "technical skills", "skills"), "skills", "专业技能"),
    (("实习经历", "实习", "internship"), "experience", "实习经历"),
    (("工作经历", "工作经验", "work experience", "experience"), "work", "工作经历"),
    (("核心项目", "项目经历", "项目经验", "个人项目", "selected projects", "projects"), "projects", "核心项目经历"),
    (("校园经历", "社团", "学生工作", "campus"), "campus", "校园经历"),
    (("竞赛荣誉", "获奖情况", "荣誉证书", "荣誉奖项", "honors", "awards"), "awards", "竞赛荣誉"),
    (("证书资质", "资格证书", "certifications", "certificates"), "certifications", "证书资质"),
    (("兴趣爱好", "interests", "hobbies"), "hobbies", "兴趣爱好"),
)

_CITY_HINTS = ("北京", "上海", "杭州", "深圳", "广州", "南京", "成都", "武汉", "西安", "苏州", "波士顿", "Boston", "San Francisco")


def _extract_raw_text(file_name: str, raw: bytes) -> tuple[str, list[str]]:
    ext = Path(file_name).suffix.lower()
    warnings: list[str] = []
    if ext == ".pdf":
        try:
            import pymupdf
        except ImportError:
            import fitz as pymupdf  # type: ignore
        doc = pymupdf.open(stream=raw, filetype="pdf")
        try:
            pages = [p.get_text("text").strip() for p in doc]
            text = "\n".join(p for p in pages if p).strip()
            if len(text) < 30:
                warnings.append("PDF 可提取文本较少，若为扫描图片型 PDF 建议先配置视觉模型并使用「从本地资料导入」。")
            return text, warnings
        finally:
            doc.close()

    if ext == ".docx":
        docx = DocxDocument(io.BytesIO(raw))
        chunks: list[str] = []
        for p in docx.paragraphs:
            t = p.text.strip()
            if t:
                chunks.append(t)
        for tbl in docx.tables:
            for row in tbl.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    chunks.append(" | ".join(cells))
        return "\n".join(chunks), warnings

    if ext in (".md", ".markdown", ".txt"):
        for enc in ("utf-8", "utf-8-sig", "gb18030"):
            try:
                return raw.decode(enc), warnings
            except UnicodeDecodeError:
                continue
        return raw.decode("utf-8", errors="ignore"), warnings

    raise ValueError(f"暂不支持的文件格式：{ext or '未知'}（仅支持 PDF / DOCX / MD / TXT）")


def _match_section_header(line: str) -> tuple[ModuleType, str] | None:
    clean = re.sub(r"^[#\s\-—–*·●▪■|]+", "", line).strip()
    clean = re.sub(r"[:：\s]+$", "", clean).strip()
    if not clean or len(clean) > 28:
        return None
    low = clean.lower()
    for keys, m_type, title in _SECTION_MAP:
        if any(low == k or (len(clean) <= 10 and k in low) for k in keys):
            return m_type, clean if not clean.startswith("#") and len(clean) <= 14 else title
    return None


def _heuristic_parse(raw_text: str) -> ResumeDocument:
    """无 LLM 时的确定性高兼容简历解析器（保留多级 Markdown 要点缩进层级）。"""
    lines = [ln.rstrip() for ln in raw_text.splitlines()]
    non_empty = [ln for ln in lines if ln.strip()]

    # 提取顶部基础信息
    header_lines: list[str] = []
    body_start_idx = len(non_empty)
    for i, ln in enumerate(non_empty):
        st = ln.strip()
        if i > 0 and _match_section_header(st):
            body_start_idx = i
            break
        if st.startswith("## "):
            body_start_idx = i
            break
        header_lines.append(st)

    header_blob = "\n".join(header_lines)
    name = ""
    target_role = ""
    status_line = ""
    location = ""
    phone = ""
    email = ""
    links: list[ResumeLink] = []

    if header_lines:
        first = re.sub(r"^#+\s*", "", header_lines[0]).strip()
        if 1 <= len(first) <= 24 and not _EMAIL_RE.search(first) and not _PHONE_RE.search(first):
            name = first

    pm = _PHONE_RE.search(header_blob)
    if pm:
        phone = pm.group(1)
    em = _EMAIL_RE.search(header_blob)
    if em:
        email = em.group(0)
    seen_urls: set[str] = set()
    for um in _URL_RE.finditer(header_blob):
        disp = um.group(1)
        if disp.lower() in seen_urls:
            continue
        seen_urls.add(disp.lower())
        label = "GitHub" if "github.com" in disp.lower() else "Gitee"
        links.append(ResumeLink(label=label, display=disp, url=f"https://{disp}"))

    for city in _CITY_HINTS:
        if city in header_blob:
            location = city
            break

    role_m = re.search(r"(?:求职意向|意向岗位|目标岗位|期望职位)[:：\s]*([^|\n]+)", header_blob)
    if role_m:
        target_role = role_m.group(1).strip()

    status_m = re.search(r"(20\d{2}\s*届[^\n|]{0,20})", header_blob)
    if status_m:
        status_line = status_m.group(1).strip()

    basics = ResumeBasics(
        name=name,
        target_role=target_role,
        phone=phone,
        email=email,
        location=location,
        status_line=status_line,
        links=links,
    )

    # 按章节切分
    sections: list[tuple[ModuleType, str, list[str]]] = []
    cur_type: ModuleType | None = None
    cur_title = ""
    cur_lines: list[str] = []

    for raw_ln in non_empty[body_start_idx:]:
        st = raw_ln.strip()
        matched = _match_section_header(st)
        if matched and (st.startswith("#") or len(st) <= 16):
            if cur_type is not None:
                sections.append((cur_type, cur_title, cur_lines))
            cur_type, cur_title = matched
            cur_lines = []
            continue
        if cur_type is None:
            cur_type, cur_title = "summary", "个人简介"
        cur_lines.append(raw_ln)

    if cur_type is not None:
        sections.append((cur_type, cur_title, cur_lines))

    modules: list[ResumeModule] = []
    for order, (m_type, m_title, sec_lines) in enumerate(sections):
        mod_id = f"mod_{m_type}_{uuid.uuid4().hex[:5]}"
        if m_type in ("summary", "hobbies"):
            modules.append(
                ResumeModule(
                    id=mod_id,
                    type=m_type,
                    title=m_title,
                    visible=True,
                    order=order,
                    content=" ".join(re.sub(r"^[-*•]\s*", "", s) for s in sec_lines).strip(),
                )
            )
            continue

        if m_type == "skills":
            items: list[ResumeEntryItem] = []
            for ln in sec_lines:
                clean = re.sub(r"^[-*•]\s*", "", ln).strip()
                if not clean:
                    continue
                kv = re.match(r"^(?:\*\*)?([^：:*]{1,20})(?:\*\*)?[:：]\s*(.+)$", clean)
                if kv:
                    items.append(
                        ResumeEntryItem(
                            id=f"sk_{uuid.uuid4().hex[:6]}",
                            category=kv.group(1).strip(),
                            skills_text=kv.group(2).strip(),
                        )
                    )
                else:
                    items.append(
                        ResumeEntryItem(
                            id=f"sk_{uuid.uuid4().hex[:6]}",
                            category="专业技能",
                            skills_text=clean,
                        )
                    )
            modules.append(ResumeModule(id=mod_id, type="skills", title=m_title, visible=True, order=order, items=items))
            continue

        if m_type == "education":
            items = []
            cur_edu: ResumeEntryItem | None = None
            for ln in sec_lines:
                clean = re.sub(r"^###?\s*", "", ln).strip()
                is_bullet = bool(re.match(r"^[-*•]\s*", ln))
                if not is_bullet and (ln.startswith("###") or _DATE_RANGE_RE.search(clean) or cur_edu is None):
                    dm = _DATE_RANGE_RE.search(clean)
                    dr = dm.group(1).strip() if dm else ""
                    left = re.sub(r"[（(]?\s*" + re.escape(dr) + r"\s*[）)]?", "", clean).strip() if dr else clean
                    parts = [p.strip() for p in re.split(r"[·|｜/]", left) if p.strip()]
                    cur_edu = ResumeEntryItem(
                        id=f"edu_{uuid.uuid4().hex[:6]}",
                        school=parts[0] if parts else left,
                        major=parts[1] if len(parts) > 1 else "",
                        degree=parts[2] if len(parts) > 2 else "",
                        date_range=dr,
                    )
                    items.append(cur_edu)
                elif cur_edu is not None:
                    detail_line = re.sub(r"^[-*•]\s*", "", ln).strip()
                    cur_edu.detail = f"{cur_edu.detail} · {detail_line}".strip(" ·")
            modules.append(ResumeModule(id=mod_id, type="education", title=m_title, visible=True, order=order, items=items))
            continue

        if m_type in ("awards", "certifications"):
            items = []
            for ln in sec_lines:
                clean = re.sub(r"^[-*•]\s*", "", ln).strip()
                if not clean:
                    continue
                dm = _DATE_RANGE_RE.search(clean)
                dr = dm.group(1).strip() if dm else ""
                body = re.sub(r"[（(]?\s*" + re.escape(dr) + r"\s*[）)]?", "", clean).strip() if dr else clean
                parts = [p.strip().strip("*") for p in re.split(r"[·|｜]", body, maxsplit=1) if p.strip()]
                items.append(
                    ResumeEntryItem(
                        id=f"aw_{uuid.uuid4().hex[:6]}",
                        title=parts[0] if parts else body,
                        detail=parts[1] if len(parts) > 1 else "",
                        date_range=dr,
                    )
                )
            modules.append(ResumeModule(id=mod_id, type=m_type, title=m_title, visible=True, order=order, items=items))
            continue

        # 经历 / 工作 / 项目 / 校园（保留多级缩进）
        items = []
        cur_item: ResumeEntryItem | None = None
        for raw_ln in sec_lines:
            ln = raw_ln.strip()
            is_bullet, indent_lvl, bullet_text = _detect_bullet_indent(raw_ln)
            is_heading = ln.startswith("###")
            if is_heading or (not is_bullet and _DATE_RANGE_RE.search(ln) and (cur_item is None or not ln.startswith(("角色", "仓库", "链接")))):
                clean = re.sub(r"^###?\s*", "", ln).strip()
                dm = _DATE_RANGE_RE.search(clean)
                dr = dm.group(1).strip() if dm else ""
                left = re.sub(r"[（(]?\s*" + re.escape(dr) + r"\s*[）)]?", "", clean).strip() if dr else clean
                parts = [p.strip() for p in re.split(r"[·|｜]", left, maxsplit=1) if p.strip()]
                cur_item = ResumeEntryItem(
                    id=f"it_{uuid.uuid4().hex[:6]}",
                    title=parts[0] if parts else left,
                    role=parts[1] if len(parts) > 1 else "",
                    date_range=dr,
                )
                items.append(cur_item)
            elif cur_item is not None:
                clean = bullet_text if is_bullet else _PLAIN_BULLET_RE.sub("", ln).strip()
                if not clean:
                    continue
                if not is_bullet and (clean.startswith(("角色：", "角色:")) or "仓库：" in clean or "github.com" in clean.lower()):
                    rm = re.search(r"角色[:：\s]*([^|｜\n]+)", clean)
                    if rm and not cur_item.role:
                        cur_item.role = rm.group(1).strip()
                    um = _URL_RE.search(clean)
                    if um:
                        cur_item.link_display = um.group(1)
                        cur_item.link_url = f"https://{um.group(1)}"
                    continue
                cur_item.bullets.append(
                    BulletItem(id=f"b_{uuid.uuid4().hex[:6]}", text=clean, indent=indent_lvl)
                )
            else:
                cur_item = ResumeEntryItem(
                    id=f"it_{uuid.uuid4().hex[:6]}",
                    title=_PLAIN_BULLET_RE.sub("", ln).strip()[:60],
                )
                items.append(cur_item)

        modules.append(ResumeModule(id=mod_id, type=m_type, title=m_title, visible=True, order=order, items=items))

    return ResumeDocument(schema_version="1.0", basics=basics, modules=modules)


def _llm_parse(llm: LlmClient, raw_text: str) -> ResumeDocument | None:
    system_prompt = (
        "你是专业简历结构化解析器。将用户旧简历全文解析为严格 JSON，绝不允许编造原文不存在的任何数字、公司、学校或奖项。\n"
        "JSON 结构：\n"
        '{"basics":{"name":"","target_role":"","phone":"","email":"","location":"","status_line":"","links":[{"label":"GitHub","display":"","url":""}]},'
        '"modules":[{"type":"summary|education|skills|experience|work|projects|campus|awards|certifications|hobbies|custom",'
        '"title":"模块中文标题","content":"纯文本模块内容","items":[{"title":"","role":"","date_range":"","school":"","major":"","degree":"","detail":"","category":"","skills_text":"","link_display":"","link_url":"","summary":"","bullets":["要点1","要点2"]}]}]}'
    )
    parsed = llm.chat_json(system_prompt, raw_text[:14000], temperature=0.0)
    if not parsed or not isinstance(parsed.get("modules"), list):
        return None
    try:
        b_raw = parsed.get("basics") or {}
        links = [
            ResumeLink(
                label=str(lk.get("label") or "链接"),
                display=str(lk.get("display") or ""),
                url=str(lk.get("url") or lk.get("display") or ""),
            )
            for lk in (b_raw.get("links") or [])
            if isinstance(lk, dict) and str(lk.get("display") or "").strip()
        ]
        basics = ResumeBasics(
            name=str(b_raw.get("name") or ""),
            target_role=str(b_raw.get("target_role") or ""),
            phone=str(b_raw.get("phone") or ""),
            email=str(b_raw.get("email") or ""),
            location=str(b_raw.get("location") or ""),
            status_line=str(b_raw.get("status_line") or ""),
            links=links,
        )
        valid_types = {
            "job_intent", "summary", "education", "skills", "experience", "work",
            "projects", "campus", "awards", "certifications", "hobbies", "exam_info", "custom",
        }
        modules: list[ResumeModule] = []
        for idx, m_raw in enumerate(parsed["modules"]):
            if not isinstance(m_raw, dict):
                continue
            mt = str(m_raw.get("type") or "custom")
            if mt not in valid_types:
                mt = "custom"
            items: list[ResumeEntryItem] = []
            for it_raw in m_raw.get("items") or []:
                if not isinstance(it_raw, dict):
                    continue
                bullets = [
                    BulletItem(id=f"b_{uuid.uuid4().hex[:6]}", text=str(b).strip())
                    for b in (it_raw.get("bullets") or [])
                    if str(b).strip()
                ]
                items.append(
                    ResumeEntryItem(
                        id=f"it_{uuid.uuid4().hex[:6]}",
                        title=str(it_raw.get("title") or ""),
                        role=str(it_raw.get("role") or ""),
                        date_range=str(it_raw.get("date_range") or ""),
                        school=str(it_raw.get("school") or ""),
                        major=str(it_raw.get("major") or ""),
                        degree=str(it_raw.get("degree") or ""),
                        detail=str(it_raw.get("detail") or ""),
                        category=str(it_raw.get("category") or ""),
                        skills_text=str(it_raw.get("skills_text") or ""),
                        link_display=str(it_raw.get("link_display") or ""),
                        link_url=str(it_raw.get("link_url") or ""),
                        summary=str(it_raw.get("summary") or ""),
                        bullets=bullets,
                    )
                )
            modules.append(
                ResumeModule(
                    id=f"mod_{mt}_{uuid.uuid4().hex[:5]}",
                    type=mt,  # type: ignore[arg-type]
                    title=str(m_raw.get("title") or "补充信息"),
                    visible=True,
                    order=idx,
                    content=str(m_raw.get("content") or ""),
                    items=items,
                )
            )
        if not modules:
            return None
        return ResumeDocument(schema_version="1.0", basics=basics, modules=modules)
    except Exception:
        return None


def _vlm_ocr_scanned_pdf(llm: LlmClient, raw: bytes) -> str:
    """对扫描图片型 PDF 渲染前 2 页并通过视觉模型提取文本。"""
    if not llm.is_vision_configured():
        return ""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # type: ignore

    pdf = pymupdf.open(stream=raw, filetype="pdf")
    chunks: list[str] = []
    try:
        for i in range(min(2, pdf.page_count)):
            pix = pdf[i].get_pixmap(dpi=130, alpha=False)
            png_bytes = pix.tobytes("png")
            res = llm.vision_json(
                '你是简历 OCR 提取助手。忠实转录图片里的全部文字，保持章节标题与要点层级缩进（子要点前加两个空格）。只输出 JSON：{"text":"..."}。',
                f"转录第 {i + 1} 页简历全文。",
                png_bytes,
                mime_type="image/png",
                temperature=0.0,
            )
            if isinstance(res, dict) and str(res.get("text") or "").strip():
                chunks.append(str(res["text"]).strip())
    finally:
        pdf.close()
    return "\n\n".join(chunks).strip()


def parse_resume_file(
    db: Session,
    *,
    file_name: str,
    raw: bytes,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """解析上传的 PDF / DOCX / Markdown / TXT 旧简历为完整 ResumeDocument（含 SQLite 缓存）。"""
    llm = LlmClient(db)
    sig = f"{llm.text_model_signature()}|{llm.vision_model_signature()}"
    cache_key = build_cache_key("resume_import", raw, sig, _CACHE_VERSION)

    if not force_refresh:
        cached_payload = get_cached_result(db, cache_key)
        if cached_payload is not None and isinstance(cached_payload.get("document"), dict):
            cached_payload["cached"] = True
            return cached_payload

    raw_text, warnings = _extract_raw_text(file_name, raw)
    ext = Path(file_name).suffix.lower()
    if len(raw_text.strip()) < 30 and ext == ".pdf" and llm.is_vision_configured():
        ocr_text = _vlm_ocr_scanned_pdf(llm, raw)
        if ocr_text:
            raw_text = ocr_text
            warnings = [w for w in warnings if "扫描图片型 PDF" not in w]
            warnings.append("已自动使用视觉模型识别扫描版 PDF 文字。")

    if not raw_text.strip():
        raise ValueError("未能从文件中提取到有效文字内容。")

    parse_mode = "heuristic"
    doc: ResumeDocument | None = None
    if llm.is_text_configured():
        doc = _llm_parse(llm, raw_text)
        if doc is not None:
            parse_mode = "llm"
    if doc is None:
        doc = _heuristic_parse(raw_text)

    entry_count = sum(len(m.items) for m in doc.modules)
    bullet_count = sum(len(it.bullets) for m in doc.modules for it in m.items)

    result = {
        "document": doc.model_dump(),
        "parse_mode": parse_mode,
        "cached": False,
        "summary": {
            "name": doc.basics.name,
            "target_role": doc.basics.target_role,
            "module_count": len(doc.modules),
            "entry_count": entry_count,
            "bullet_count": bullet_count,
        },
        "warnings": warnings,
    }
    set_cached_result(
        db,
        cache_key,
        task_type="resume_import",
        model_signature=sig,
        payload=result,
    )
    return result
