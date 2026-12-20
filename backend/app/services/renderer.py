"""前后端单一真相源（SSOT）A4 HTML 渲染引擎。

直接读取 shared/templates/ 下的 manifest.json、base.css 与模板专属 CSS，
输出与前端 ResumeRenderer.tsx 100% 同构的 Semantic DOM 结构。
"""

from __future__ import annotations

import base64
import html
import json
import mimetypes
import re
from functools import lru_cache
from pathlib import Path

from app.config import config
from app.schemas.resume import (
    ResumeDocument,
    ResumeEntryItem,
    ResumeModule,
    StyleConfig,
    TemplateId,
)
from app.schemas.template import TemplateMeta

SIDEBAR_MODULE_TYPES = {"skills", "education", "awards", "certifications"}

_BOLD_RE = re.compile(r"\*\*([^*]+)\*\*")
_UNCONFIRMED_RE = re.compile(r"(【待确认】|\[待确认\])")


@lru_cache(maxsize=1)
def load_template_manifest() -> list[TemplateMeta]:
    """加载并缓存全部内置 A4 模板元信息。"""
    manifest_path = config.templates_dir / "manifest.json"
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    return [TemplateMeta.model_validate(item) for item in raw]


def get_template_meta(template_id: str) -> TemplateMeta:
    """按模板 ID 获取元信息，未知 ID 回退至默认商务蓝模板。"""
    items = load_template_manifest()
    for meta in items:
        if meta.id == template_id:
            return meta
    return items[0]


def load_template_css(template_id: str) -> str:
    """读取 base.css 与目标模板 CSS 拼接文本。"""
    meta = get_template_meta(template_id)
    base_css = (config.templates_dir / "base.css").read_text(encoding="utf-8")
    tpl_css = (config.templates_dir / f"{meta.id}.css").read_text(encoding="utf-8")
    return f"{base_css}\n\n{tpl_css}"


def mix_with_white(hex_color: str, ratio: float) -> str:
    """将 #RRGGBB 主色与纯白按比例混合，派生协调的浅底色变量。"""
    clean = hex_color.lstrip("#")
    if len(clean) != 6:
        return "#e6f2fa"
    r = int(clean[0:2], 16)
    g = int(clean[2:4], 16)
    b = int(clean[4:6], 16)
    mr = round(r * (1.0 - ratio) + 255 * ratio)
    mg = round(g * (1.0 - ratio) + 255 * ratio)
    mb = round(b * (1.0 - ratio) + 255 * ratio)
    return f"#{mr:02x}{mg:02x}{mb:02x}"


def build_style_vars(style: StyleConfig) -> dict[str, str]:
    """生成与前端完全一致的 CSS 自定义变量映射表。"""
    accent = style.accent_color
    return {
        "--rc-accent": accent,
        "--rc-accent-soft": mix_with_white(accent, 0.91),
        "--rc-accent-bar": mix_with_white(accent, 0.88),
        "--rc-accent-border": mix_with_white(accent, 0.72),
        "--rc-font-size": f"{style.font_size_pt}pt",
        "--rc-line-height": str(style.line_height),
        "--rc-pad-top": f"{style.margin_top_mm}mm",
        "--rc-pad-bottom": f"{style.margin_bottom_mm}mm",
        "--rc-pad-x": f"{style.margin_x_mm}mm",
        "--rc-section-gap": f"{style.section_gap_px}px",
        "--rc-entry-gap": f"{style.entry_gap_px}px",
    }


def sanitize_url(url: str) -> str:
    """仅允许安全协议链接，避免 javascript: 等 XSS 风险。"""
    clean = (url or "").strip()
    if not clean:
        return ""
    if clean.startswith(("https://", "http://", "mailto:", "tel:")):
        return html.escape(clean, quote=True)
    if "." in clean and " " not in clean:
        return html.escape(f"https://{clean}", quote=True)
    return ""


def render_inline_text(text: str, highlight_unconfirmed: bool = True) -> str:
    """安全转义纯文本并将 **关键词** 渲染为 <strong>。"""
    escaped = html.escape(text or "")
    rendered = _BOLD_RE.sub(r"<strong>\1</strong>", escaped)
    if highlight_unconfirmed:
        rendered = _UNCONFIRMED_RE.sub(r'<span class="rc-unconfirmed">\1</span>', rendered)
    return rendered


def file_to_data_uri(path: Path | None) -> str | None:
    """将本地图片文件编码为 data URI，便于离线单文件 HTML 与 PDF 稳定加载。"""
    if not path or not path.is_file():
        return None
    mime, _ = mimetypes.guess_type(str(path))
    if not mime or not mime.startswith("image/"):
        mime = "image/jpeg"
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def _render_photo_box(show_photo: bool, supports_photo: bool, photo_data_uri: str | None) -> str:
    if not show_photo or not supports_photo:
        return ""
    if photo_data_uri:
        return (
            '<div class="rc-photo-box">'
            f'<img src="{html.escape(photo_data_uri, quote=True)}" alt="证件照" />'
            "</div>"
        )
    return '<div class="rc-photo-box rc-photo-empty">1 寸证件照</div>'


def _render_edu_item(item: ResumeEntryItem, highlight_unconfirmed: bool) -> str:
    tags_html = "".join(
        f'<span class="rc-edu-tag">{html.escape(tag)}</span>' for tag in item.tags if tag.strip()
    )
    major_parts = [p for p in (item.major.strip(), item.degree.strip()) if p]
    major_html = (
        f'<span class="rc-edu-major">{html.escape(" · ".join(major_parts))}</span>'
        if major_parts
        else ""
    )
    date_html = f'<span class="rc-date">{html.escape(item.date_range)}</span>' if item.date_range else ""
    detail_html = (
        f'<div class="rc-edu-detail">{render_inline_text(item.detail, highlight_unconfirmed)}</div>'
        if item.detail.strip()
        else ""
    )
    return (
        '<div class="rc-edu-item">'
        '<div class="rc-edu-row">'
        f'<div><span class="rc-edu-school">{html.escape(item.school)}</span>{tags_html}{major_html}</div>'
        f"{date_html}"
        "</div>"
        f"{detail_html}"
        "</div>"
    )


def _render_entry_item(item: ResumeEntryItem, highlight_unconfirmed: bool) -> str:
    role_html = f'<span class="rc-entry-role">{html.escape(item.role)}</span>' if item.role.strip() else ""
    link_html = ""
    if item.link_display.strip():
        safe_url = sanitize_url(item.link_url or item.link_display)
        if safe_url:
            link_html = (
                f'<a class="rc-entry-link" href="{safe_url}" target="_blank" rel="noreferrer">'
                f"{html.escape(item.link_display)}</a>"
            )
        else:
            link_html = f'<span class="rc-entry-link">{html.escape(item.link_display)}</span>'

    date_html = f'<span class="rc-date">{html.escape(item.date_range)}</span>' if item.date_range else ""
    summary_html = (
        f'<div class="rc-entry-summary">{render_inline_text(item.summary, highlight_unconfirmed)}</div>'
        if item.summary.strip()
        else ""
    )
    bullets_html = ""
    if item.bullets:
        lis = "".join(
            f"<li>{render_inline_text(b.text, highlight_unconfirmed)}</li>"
            for b in item.bullets
            if b.text.strip()
        )
        if lis:
            bullets_html = f'<ul class="rc-bullets">{lis}</ul>'

    return (
        '<div class="rc-entry">'
        '<div class="rc-entry-bar">'
        f'<div class="rc-entry-bar-left"><span class="rc-entry-title">{html.escape(item.title)}</span>'
        f"{role_html}{link_html}</div>"
        f"{date_html}"
        "</div>"
        f"{summary_html}{bullets_html}"
        "</div>"
    )


def _render_module(mod: ResumeModule, highlight_unconfirmed: bool) -> str:
    allow_break = " rc-allow-break" if mod.type in ("experience", "projects") else ""
    title_html = f'<h2 class="rc-sec-title"><span>{html.escape(mod.title)}</span></h2>'
    body = ""

    if mod.type == "summary":
        if mod.content.strip():
            body = f'<p class="rc-summary">{render_inline_text(mod.content, highlight_unconfirmed)}</p>'
    elif mod.type == "education":
        body = "".join(_render_edu_item(it, highlight_unconfirmed) for it in mod.items)
    elif mod.type == "skills":
        lis = []
        for it in mod.items:
            cat = f"<strong>{html.escape(it.category)}：</strong>" if it.category.strip() else ""
            lis.append(f"<li>{cat}{render_inline_text(it.skills_text, highlight_unconfirmed)}</li>")
        body = f'<ul class="rc-skill-list">{"".join(lis)}</ul>' if lis else ""
    elif mod.type in ("experience", "projects"):
        body = "".join(_render_entry_item(it, highlight_unconfirmed) for it in mod.items)
    elif mod.type in ("awards", "certifications"):
        lis = []
        for it in mod.items:
            title_part = f"<strong>{html.escape(it.title)}</strong>" if it.title.strip() else ""
            detail_part = (
                f" · {render_inline_text(it.detail, highlight_unconfirmed)}"
                if it.detail.strip()
                else ""
            )
            date_part = f'<span class="rc-date">{html.escape(it.date_range)}</span>' if it.date_range else ""
            lis.append(f"<li><span>{title_part}{detail_part}</span>{date_part}</li>")
        body = f'<ul class="rc-compact-list">{"".join(lis)}</ul>' if lis else ""
    else:
        if mod.content.strip():
            body = f'<p class="rc-summary">{render_inline_text(mod.content, highlight_unconfirmed)}</p>'
        if mod.items:
            body += "".join(_render_entry_item(it, highlight_unconfirmed) for it in mod.items)

    if not body:
        return ""
    return f'<section class="rc-section{allow_break}">{title_html}{body}</section>'


def _render_single_header(doc: ResumeDocument, style: StyleConfig, supports_photo: bool, photo_data_uri: str | None) -> str:
    b = doc.basics
    row1 = [p for p in (f"电话：{b.phone}" if b.phone else "", f"邮箱：{b.email}" if b.email else "", b.location, b.status_line) if p]
    row1_html = (
        '<div class="rc-meta-row">' + "".join(f"<span>{html.escape(part)}</span>" for part in row1) + "</div>"
        if row1
        else ""
    )
    row2_items = []
    for lk in b.links:
        safe_url = sanitize_url(lk.url or lk.display)
        label = f"{html.escape(lk.label)}：" if lk.label else ""
        if safe_url:
            row2_items.append(
                f'<span>{label}<a href="{safe_url}" target="_blank" rel="noreferrer">{html.escape(lk.display)}</a></span>'
            )
        else:
            row2_items.append(f"<span>{label}{html.escape(lk.display)}</span>")
    row2_html = f'<div class="rc-meta-row">{"".join(row2_items)}</div>' if row2_items else ""
    role_html = f'<span class="rc-role-badge">{html.escape(b.target_role)}</span>' if b.target_role else ""
    photo_html = _render_photo_box(style.show_photo, supports_photo, photo_data_uri)

    return (
        '<header class="rc-header">'
        '<div class="rc-header-main">'
        f'<div class="rc-name-row"><h1 class="rc-name">{html.escape(b.name)}</h1>{role_html}</div>'
        f'<div class="rc-meta-lines">{row1_html}{row2_html}</div>'
        "</div>"
        f"{photo_html}"
        "</header>"
    )


def _render_editable_toolbar() -> str:
    """注入独立可编辑 HTML 顶部的悬浮微调条（打印时自动隐藏）。"""
    return """
<style>
  .repocv-edit-bar {
    position: fixed;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 9999;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px;
    background: rgba(15, 23, 42, 0.92);
    color: #f8fafc;
    border-radius: 999px;
    font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
    font-size: 12px;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
  }
  .repocv-edit-bar button {
    border: 1px solid rgba(255, 255, 255, 0.22);
    background: rgba(255, 255, 255, 0.12);
    color: #ffffff;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  .repocv-edit-bar button.primary {
    background: #0f6eb4;
    border-color: #0f6eb4;
  }
  .repocv-edit-bar button:hover {
    opacity: 0.92;
  }
  .repocv-print-body .rc-page {
    margin: 56px auto 28px;
    box-shadow: 0 8px 28px rgba(15, 23, 42, 0.12);
  }
  @media print {
    .repocv-edit-bar { display: none !important; }
    .repocv-print-body .rc-page { margin: 0 !important; box-shadow: none !important; }
  }
</style>
<div class="repocv-edit-bar" contenteditable="false">
  <span>点击页面文字即可直接微调</span>
  <button type="button" onclick="document.execCommand('bold', false, null)">加粗</button>
  <button type="button" onclick="location.reload()">重置改动</button>
  <button type="button" class="primary" onclick="window.print()">打印 / 另存为 PDF</button>
</div>
"""


def render_resume_html(
    doc: ResumeDocument,
    style: StyleConfig | None = None,
    *,
    title: str = "简历",
    editable: bool = False,
    highlight_unconfirmed: bool = False,
    photo_data_uri: str | None = None,
) -> str:
    """将 ResumeDocument 与 StyleConfig 渲染为完全自包含的标准 A4 HTML 文档。"""
    active_style = style or doc.style
    meta = get_template_meta(active_style.template_id)
    css_text = load_template_css(meta.id)
    style_vars = build_style_vars(active_style)
    inline_vars = "; ".join(f"{k}: {v}" for k, v in style_vars.items())

    ordered_modules = sorted(
        (m for m in doc.modules if m.visible),
        key=lambda m: m.order,
    )

    if meta.layout == "sidebar":
        b = doc.basics
        photo_html = _render_photo_box(active_style.show_photo, meta.supports_photo, photo_data_uri)
        side_photo_wrap = f'<div class="rc-side-photo-wrap">{photo_html}</div>' if photo_html else ""
        meta_items = []
        for line in (b.location, b.phone, b.email, b.status_line):
            if line:
                meta_items.append(f"<div>{html.escape(line)}</div>")
        for lk in b.links:
            safe_url = sanitize_url(lk.url or lk.display)
            if safe_url:
                meta_items.append(
                    f'<div><a href="{safe_url}" target="_blank" rel="noreferrer">{html.escape(lk.display)}</a></div>'
                )
            else:
                meta_items.append(f"<div>{html.escape(lk.display)}</div>")

        side_mods = "".join(
            _render_module(m, highlight_unconfirmed)
            for m in ordered_modules
            if m.type in SIDEBAR_MODULE_TYPES
        )
        main_mods = "".join(
            _render_module(m, highlight_unconfirmed)
            for m in ordered_modules
            if m.type not in SIDEBAR_MODULE_TYPES
        )
        role_html = f'<span class="rc-role-badge">{html.escape(b.target_role)}</span>' if b.target_role else ""
        page_inner = (
            '<aside class="rc-sidebar">'
            f"{side_photo_wrap}"
            f'<div><h1 class="rc-name">{html.escape(b.name)}</h1>{role_html}</div>'
            '<div><div class="rc-side-block-title">联系方式</div>'
            f'<div class="rc-side-meta">{"".join(meta_items)}</div></div>'
            f"{side_mods}"
            "</aside>"
            f'<main class="rc-main">{main_mods}</main>'
        )
    else:
        header_html = _render_single_header(doc, active_style, meta.supports_photo, photo_data_uri)
        body_mods = "".join(_render_module(m, highlight_unconfirmed) for m in ordered_modules)
        page_inner = f"{header_html}<main class=\"rc-main\">{body_mods}</main>"

    editable_attr = ' contenteditable="true" spellcheck="false"' if editable else ""
    toolbar_html = _render_editable_toolbar() if editable else ""
    template_id: TemplateId = meta.id

    return (
        "<!DOCTYPE html>\n"
        '<html lang="zh-CN">\n'
        "<head>\n"
        '<meta charset="UTF-8" />\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
        f"<title>{html.escape(title)}</title>\n"
        f"<style>\n{css_text}\n</style>\n"
        "</head>\n"
        '<body class="repocv-print-body">\n'
        f"{toolbar_html}"
        f'<div class="repocv-doc" data-template="{template_id}" style="{inline_vars}">\n'
        f'<div class="rc-page"{editable_attr}>\n'
        f"{page_inner}\n"
        "</div>\n"
        "</div>\n"
        "</body>\n"
        "</html>\n"
    )
