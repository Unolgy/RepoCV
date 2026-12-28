"""多格式导出服务：隐私脱敏、高清 PNG/ZIP、原生可编辑 Word (.docx) 与标准 Markdown (.md)。"""

from __future__ import annotations

import io
import re
import zipfile
from pathlib import Path

from app.schemas.resume import ResumeDocument, ResumeEntryItem
from app.services.renderer import resolve_bullet_markers

_INLINE_HTML_TAG_RE = re.compile(r"</?(?:u|sup|sub|span|em|strong|b|i)(?:\s+[^>]*)?>", re.IGNORECASE)
_INLINE_IMG_RE = re.compile(r"!\[([^\]]*)\]\([^)]+\)")
_BOLD_SPLIT_RE = re.compile(r"(\*\*[^*]+\*\*)")
_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")
_PHONE_RE = re.compile(r"(?:\+?86[- ]?)?(1\d{2})[- ]?\d{4}[- ]?(\d{4})")
_EMAIL_RE = re.compile(r"\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")
_URL_RE = re.compile(r"(?:https?://)?(?:github\.com|gitee\.com|linkedin\.com|[a-z0-9-]+\.[a-z]{2,})/\S+", re.IGNORECASE)


def _mask_phone(raw: str) -> str:
    if not raw:
        return raw
    if _PHONE_RE.search(raw):
        return _PHONE_RE.sub(r"\1****\2", raw)
    digits = re.sub(r"\D", "", raw)
    if len(digits) >= 7:
        return f"{digits[:3]}****{digits[-2:]}"
    return "****"


def _mask_email(raw: str) -> str:
    if not raw:
        return raw
    return _EMAIL_RE.sub(r"\1***@\2", raw)


def _mask_generic_value(raw: str) -> str:
    val = _mask_phone(raw)
    val = _mask_email(val)
    if _URL_RE.search(val):
        return "[已脱敏链接]"
    return val


def apply_privacy_mask(doc: ResumeDocument, *, mask_identity: bool = False) -> ResumeDocument:
    """返回脱敏后的简历副本，不修改原始数据库文档。"""
    masked = doc.model_copy(deep=True)
    b = masked.basics
    if b.phone:
        b.phone = _mask_phone(b.phone)
    if b.email:
        b.email = _mask_email(b.email)
    for link in b.links:
        link.url = ""
        link.display = "[已脱敏链接]"
    for ef in b.extra_fields:
        ef.display = _mask_generic_value(ef.display)
        if ef.url:
            ef.url = ""

    if mask_identity:
        b.name = "候选人"
        b.photo_asset_id = None
        masked.style.show_photo = False
        for mod in masked.modules:
            if mod.type == "education":
                for item in mod.items:
                    if item.school:
                        item.school = "某高校"
                    if item.title:
                        item.title = "某高校"
            elif mod.type in {"experience", "work"}:
                for item in mod.items:
                    if item.title:
                        item.title = "某科技企业"

    return masked


def _clean_md_inline(text: str) -> str:
    """移除内部 HTML 标签与内联图片宽度标记，保留 Markdown 加粗与链接。"""
    out = _INLINE_IMG_RE.sub(lambda m: f"[{m.group(1).split('|')[0] or '图片'}]", text or "")
    out = _INLINE_HTML_TAG_RE.sub("", out)
    return out.strip()


def _strip_all_inline_md(text: str) -> str:
    out = _clean_md_inline(text)
    out = _LINK_RE.sub(r"\1 (\2)", out)
    return out.replace("**", "").strip()


def _entry_header_parts(mod_type: str, item: ResumeEntryItem) -> tuple[str, str, str]:
    """统一提取不同类型模块的 (标题, 副标题/角色, 起止时间)。"""
    if mod_type == "education":
        title = item.school or item.title
        sub_bits = [x for x in (item.major, item.degree, item.subtitle) if x and x.strip()]
        return title, " · ".join(sub_bits), item.date_range
    if mod_type == "skills":
        return item.category or item.title, "", ""
    title = item.title or item.school
    sub = " · ".join(x for x in (item.role, item.subtitle) if x and x.strip())
    return title, sub, item.date_range


def export_resume_to_markdown(
    doc: ResumeDocument,
    *,
    privacy_mask: bool = False,
    mask_identity: bool = False,
) -> str:
    """将结构化简历导出为干净便携的 Markdown 文本。"""
    target = apply_privacy_mask(doc, mask_identity=mask_identity) if privacy_mask else doc
    b = target.basics
    lines: list[str] = []

    name = (b.name or "简历").strip()
    lines.append(f"# {name}")
    headline_parts = [p for p in (b.target_role, b.status_line) if p and p.strip()]
    if headline_parts:
        lines.append("")
        lines.append("> " + " · ".join(headline_parts))

    contact_parts = [
        p
        for p in (
            b.location,
            f"电话：{b.phone}" if b.phone else "",
            f"邮箱：{b.email}" if b.email else "",
            b.gender,
            b.age,
            b.political_status,
        )
        if p and p.strip()
    ]
    for ef in b.extra_fields:
        if ef.display:
            contact_parts.append(f"{ef.label}：{ef.display}" if ef.label else ef.display)
    for lk in b.links:
        if lk.url:
            contact_parts.append(f"[{lk.display or lk.label or lk.url}]({lk.url})")
        elif lk.display:
            contact_parts.append(lk.display)

    if contact_parts:
        lines.append("")
        lines.append(" | ".join(contact_parts))

    if b.tagline and b.tagline.strip():
        lines.append("")
        lines.append(_clean_md_inline(b.tagline))

    for mod in sorted(target.modules, key=lambda m: m.order):
        if not mod.visible:
            continue
        lines.append("")
        lines.append(f"## {mod.title}")

        visible_items = [it for it in mod.items if not it.hidden]
        if visible_items:
            for item in visible_items:
                if mod.type == "skills" and item.skills_text:
                    prefix = f"**{item.category or item.title}**：" if (item.category or item.title) else ""
                    lines.append(f"- {prefix}{_clean_md_inline(item.skills_text)}")
                    continue

                title, subtitle, date_range = _entry_header_parts(mod.type, item)
                head_bits = [title.strip()] if title else []
                if subtitle and subtitle.strip():
                    head_bits.append(subtitle.strip())
                header = " · ".join(x for x in head_bits if x)
                if date_range and date_range.strip():
                    header += f"（{date_range.strip()}）"
                if header:
                    lines.append("")
                    lines.append(f"### {header}")
                if item.link_url and item.link_url.strip():
                    disp = item.link_display.strip() or item.link_url.strip()
                    lines.append(f"链接：[{disp}]({item.link_url.strip()})")
                elif item.link_display and item.link_display.strip():
                    lines.append(f"链接：{item.link_display.strip()}")
                if item.detail and item.detail.strip():
                    lines.append(_clean_md_inline(item.detail))
                clean_tags = [t.strip() for t in (item.tech_tags or []) if t.strip()]
                if clean_tags:
                    lines.append("技术栈：" + " · ".join(clean_tags))
                if item.summary and item.summary.strip():
                    lines.append(_clean_md_inline(item.summary))
                visible_bullets = [bl for bl in item.bullets if _clean_md_inline(bl.text)]
                resolved_markers = resolve_bullet_markers(
                    visible_bullets, target.style.bullet_level_markers, item.bullets_style
                )
                for bullet, (m_text, _wide, eff) in zip(visible_bullets, resolved_markers, strict=False):
                    clean_b = _clean_md_inline(bullet.text)
                    indent_lvl = 2 if bullet.indent == 2 else (1 if bullet.indent == 1 else 0)
                    if eff in ("number", "paren_num", "circled_num", "alpha") and m_text:
                        lines.append(f"{'  ' * indent_lvl}{m_text} {clean_b}")
                    else:
                        lines.append(f"{'  ' * indent_lvl}- {clean_b}")
        elif mod.content and mod.content.strip():
            lines.append("")
            for raw_line in mod.content.replace("\r\n", "\n").split("\n"):
                stripped = raw_line.strip()
                if not stripped:
                    lines.append("")
                else:
                    lines.append(_clean_md_inline(stripped))

    return "\n".join(lines).strip() + "\n"


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    cleaned = (hex_color or "#0f6eb4").strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(ch * 2 for ch in cleaned)
    if len(cleaned) != 6:
        return (15, 110, 180)
    try:
        return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))
    except ValueError:
        return (15, 110, 180)


def _append_rich_runs(
    paragraph: object,
    text: str,
    *,
    font_size_pt: float,
    color_rgb: tuple[int, int, int] = (30, 41, 59),
) -> None:
    from docx.shared import Pt, RGBColor

    clean = _clean_md_inline(text)
    clean = _LINK_RE.sub(r"\1 (\2)", clean)
    for part in _BOLD_SPLIT_RE.split(clean):
        if not part:
            continue
        is_bold = part.startswith("**") and part.endswith("**") and len(part) > 4
        chunk = part[2:-2] if is_bold else part
        run = paragraph.add_run(chunk)  # type: ignore[attr-defined]
        run.bold = is_bold
        run.font.size = Pt(font_size_pt)
        run.font.color.rgb = RGBColor(*color_rgb)
        run.font.name = "Microsoft YaHei"


def _set_bottom_border(paragraph: object, hex_color: str) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    p_pr = paragraph._p.get_or_add_pPr()  # type: ignore[attr-defined]
    p_bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "8")
    bottom.set(qn("w:space"), "2")
    bottom.set(qn("w:color"), hex_color.lstrip("#") or "0f6eb4")
    p_bdr.append(bottom)
    p_pr.append(p_bdr)


def _append_word_field(paragraph: object, field_name: str, *, font_size_pt: float = 8.0) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    r_begin = paragraph.add_run()  # type: ignore[attr-defined]
    r_begin.font.size = Pt(font_size_pt)
    r_begin.font.color.rgb = RGBColor(100, 116, 139)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    r_begin._r.append(fld_begin)

    r_instr = paragraph.add_run()  # type: ignore[attr-defined]
    r_instr.font.size = Pt(font_size_pt)
    r_instr.font.color.rgb = RGBColor(100, 116, 139)
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {field_name} "
    r_instr._r.append(instr)

    r_sep = paragraph.add_run()  # type: ignore[attr-defined]
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    r_sep._r.append(fld_sep)

    r_val = paragraph.add_run("1")  # type: ignore[attr-defined]
    r_val.font.size = Pt(font_size_pt)
    r_val.font.color.rgb = RGBColor(100, 116, 139)

    r_end = paragraph.add_run()  # type: ignore[attr-defined]
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    r_end._r.append(fld_end)


def export_resume_to_docx(
    doc: ResumeDocument,
    out_docx: Path,
    *,
    privacy_mask: bool = False,
    mask_identity: bool = False,
    photo_path: Path | None = None,
) -> Path:
    """将简历导出为标准 A4 原生可编辑 Word 文档（.docx）。"""
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Inches, Mm, Pt, RGBColor

    target = apply_privacy_mask(doc, mask_identity=mask_identity) if privacy_mask else doc
    b = target.basics
    accent_hex = target.style.accent_color or "#0f6eb4"
    accent_rgb = _hex_to_rgb(accent_hex)
    body_pt = max(8.5, min(11.0, float(target.style.font_size_pt or 9.4)))

    word = Document()
    section = word.sections[0]
    section.page_width = Mm(210)
    section.page_height = Mm(297)
    section.top_margin = Mm(max(8.0, float(target.style.margin_top_mm or 11.5)))
    section.bottom_margin = Mm(max(8.0, float(target.style.margin_bottom_mm or 10.5)))
    section.left_margin = Mm(max(9.0, float(target.style.margin_x_mm or 13.5)))
    section.right_margin = Mm(max(9.0, float(target.style.margin_x_mm or 13.5)))

    if target.style.show_page_numbers:
        footer_p = section.footer.paragraphs[0]
        footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        _append_word_field(footer_p, "PAGE", font_size_pt=8.0)
        sep = footer_p.add_run(" / ")
        sep.font.size = Pt(8.0)
        sep.font.color.rgb = RGBColor(100, 116, 139)
        _append_word_field(footer_p, "NUMPAGES", font_size_pt=8.0)

    use_photo = bool(
        photo_path
        and photo_path.is_file()
        and target.style.show_photo
        and not (privacy_mask and mask_identity)
    )
    if use_photo and photo_path is not None:
        table = word.add_table(rows=1, cols=2)
        table.autofit = False
        table.columns[0].width = Mm(150)
        table.columns[1].width = Mm(30)
        left_cell, right_cell = table.rows[0].cells
        name_p = left_cell.paragraphs[0]
        photo_p = right_cell.paragraphs[0]
        photo_p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        photo_p.add_run().add_picture(str(photo_path), width=Inches(0.92))
        info_parent = left_cell
    else:
        name_p = word.add_paragraph()
        info_parent = word

    name_p.paragraph_format.space_after = Pt(2)
    name_run = name_p.add_run(b.name or "简历")
    name_run.bold = True
    name_run.font.size = Pt(17)
    name_run.font.color.rgb = RGBColor(*accent_rgb)
    name_run.font.name = "Microsoft YaHei"

    if b.target_role:
        role_run = name_p.add_run(f"   {b.target_role}")
        role_run.font.size = Pt(10.5)
        role_run.font.color.rgb = RGBColor(51, 65, 85)
        role_run.font.name = "Microsoft YaHei"

    contact_items = [
        p
        for p in (
            b.location,
            b.phone,
            b.email,
            b.status_line,
            b.gender,
            b.age,
            b.political_status,
        )
        if p and p.strip()
    ]
    for ef in b.extra_fields:
        if ef.display:
            contact_items.append(f"{ef.label}：{ef.display}" if ef.label else ef.display)
    for lk in b.links:
        if lk.url:
            contact_items.append(f"{lk.label}: {lk.display or lk.url}" if lk.label else lk.url)
        elif lk.display:
            contact_items.append(lk.display)

    if contact_items:
        cp = info_parent.add_paragraph()
        cp.paragraph_format.space_after = Pt(4)
        cr = cp.add_run("  |  ".join(contact_items))
        cr.font.size = Pt(body_pt - 0.5)
        cr.font.color.rgb = RGBColor(71, 85, 105)
        cr.font.name = "Microsoft YaHei"

    if b.tagline:
        tp = info_parent.add_paragraph()
        tp.paragraph_format.space_after = Pt(4)
        _append_rich_runs(tp, b.tagline, font_size_pt=body_pt - 0.3, color_rgb=(71, 85, 105))

    for mod in sorted(target.modules, key=lambda m: m.order):
        if not mod.visible:
            continue
        hp = word.add_paragraph()
        hp.paragraph_format.space_before = Pt(8)
        hp.paragraph_format.space_after = Pt(4)
        hrun = hp.add_run(mod.title)
        hrun.bold = True
        hrun.font.size = Pt(11.0)
        hrun.font.color.rgb = RGBColor(*accent_rgb)
        hrun.font.name = "Microsoft YaHei"
        _set_bottom_border(hp, accent_hex)

        visible_items = [it for it in mod.items if not it.hidden]
        if visible_items:
            for item in visible_items:
                if mod.type == "skills" and item.skills_text:
                    sp = word.add_paragraph()
                    sp.paragraph_format.space_after = Pt(2)
                    prefix = f"**{item.category or item.title}**：" if (item.category or item.title) else ""
                    _append_rich_runs(sp, f"{prefix}{item.skills_text}", font_size_pt=body_pt)
                    continue

                title, subtitle, date_range = _entry_header_parts(mod.type, item)
                if title or subtitle or date_range:
                    ep = word.add_paragraph()
                    ep.paragraph_format.space_before = Pt(3)
                    ep.paragraph_format.space_after = Pt(1.5)
                    if title:
                        tr = ep.add_run(_strip_all_inline_md(title))
                        tr.bold = True
                        tr.font.size = Pt(body_pt + 0.3)
                        tr.font.color.rgb = RGBColor(15, 23, 42)
                        tr.font.name = "Microsoft YaHei"
                    meta = " · ".join(
                        x for x in (_strip_all_inline_md(subtitle), date_range.strip()) if x
                    )
                    if meta:
                        mr = ep.add_run(f"   {meta}")
                        mr.font.size = Pt(body_pt - 0.4)
                        mr.font.color.rgb = RGBColor(100, 116, 139)
                        mr.font.name = "Microsoft YaHei"

                if item.detail and item.detail.strip():
                    dp = word.add_paragraph()
                    dp.paragraph_format.space_after = Pt(1.5)
                    _append_rich_runs(dp, item.detail, font_size_pt=body_pt)

                clean_tags = [t.strip() for t in (item.tech_tags or []) if t.strip()]
                if clean_tags:
                    tgp = word.add_paragraph()
                    tgp.paragraph_format.space_after = Pt(1.5)
                    tgr = tgp.add_run("技术栈：" + " · ".join(clean_tags))
                    tgr.font.size = Pt(body_pt - 0.6)
                    tgr.font.color.rgb = RGBColor(*accent_rgb)
                    tgr.font.name = "Microsoft YaHei"

                if item.summary and item.summary.strip():
                    sp = word.add_paragraph()
                    sp.paragraph_format.space_after = Pt(1.5)
                    _append_rich_runs(sp, item.summary, font_size_pt=body_pt)

                visible_bullets = [bl for bl in item.bullets if bl.text.strip()]
                resolved_markers = resolve_bullet_markers(
                    visible_bullets, target.style.bullet_level_markers, item.bullets_style
                )
                for bullet, (m_text, _wide, _eff) in zip(visible_bullets, resolved_markers, strict=False):
                    text = bullet.text.strip()
                    indent_lvl = 2 if bullet.indent == 2 else (1 if bullet.indent == 1 else 0)
                    bp = word.add_paragraph()
                    bp.paragraph_format.left_indent = Mm(4.5 + indent_lvl * 5.0)
                    bp.paragraph_format.space_after = Pt(1.5)
                    if m_text is None:
                        fallback_symbol = "–" if indent_lvl == 2 else ("◦" if indent_lvl == 1 else "•")
                        marker_prefix = f"{fallback_symbol} "
                    elif m_text == "":
                        marker_prefix = ""
                    else:
                        marker_prefix = f"{m_text} "
                    if marker_prefix:
                        dot = bp.add_run(marker_prefix)
                        dot.bold = indent_lvl == 0
                        dot.font.size = Pt(body_pt)
                        dot.font.color.rgb = RGBColor(*accent_rgb)
                    _append_rich_runs(bp, text, font_size_pt=body_pt)
        elif mod.content and mod.content.strip():
            for raw_line in mod.content.replace("\r\n", "\n").split("\n"):
                stripped = raw_line.strip()
                if not stripped:
                    continue
                cp = word.add_paragraph()
                cp.paragraph_format.space_after = Pt(1.5)
                _append_rich_runs(cp, stripped, font_size_pt=body_pt)

    out_docx.parent.mkdir(parents=True, exist_ok=True)
    word.save(str(out_docx))
    return out_docx


def pdf_to_highres_png(
    pdf_path: Path,
    out_png: Path,
    *,
    dpi: int = 220,
    stitched: bool = True,
) -> tuple[Path, str]:
    """将矢量 PDF 渲染为高清 PNG；多页支持竖向拼接单图或打包为 ZIP。"""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # type: ignore
    from PIL import Image

    safe_dpi = max(120, min(300, int(dpi)))
    pdf_doc = pymupdf.open(str(pdf_path))
    png_bytes_list: list[bytes] = []
    try:
        for page in pdf_doc:
            pix = page.get_pixmap(dpi=safe_dpi)
            png_bytes_list.append(pix.tobytes("png"))
    finally:
        pdf_doc.close()

    if not png_bytes_list:
        raise RuntimeError("PDF 不包含任何页面，无法导出 PNG。")

    out_png.parent.mkdir(parents=True, exist_ok=True)

    if len(png_bytes_list) == 1:
        out_png.write_bytes(png_bytes_list[0])
        return out_png, "image/png"

    if stitched:
        imgs = [Image.open(io.BytesIO(raw)).convert("RGB") for raw in png_bytes_list]
        gap = 20
        width = max(im.width for im in imgs)
        height = sum(im.height for im in imgs) + gap * (len(imgs) - 1)
        canvas = Image.new("RGB", (width, height), (226, 232, 240))
        y = 0
        for im in imgs:
            x = (width - im.width) // 2
            canvas.paste(im, (x, y))
            y += im.height + gap
            im.close()
        canvas.save(str(out_png), format="PNG", optimize=True)
        canvas.close()
        return out_png, "image/png"

    zip_path = out_png.with_suffix(".zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for idx, raw in enumerate(png_bytes_list, start=1):
            zf.writestr(f"page-{idx}.png", raw)
    return zip_path, "application/zip"
