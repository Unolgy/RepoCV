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
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path

from app.config import config
from app.schemas.resume import (
    ResumeBasics,
    ResumeDocument,
    ResumeEntryItem,
    ResumeModule,
    StyleConfig,
    TemplateId,
)
from app.schemas.template import TemplateMeta

SIDEBAR_MODULE_TYPES = {"skills", "education", "awards", "certifications", "job_intent", "exam_info"}
_SKILL_SPLIT_RE = re.compile(r"[、,，/；;|]+")
_CIRCLED_DIGITS = "①②③④⑤⑥⑦⑧⑨⑩"
_DEFAULT_LEVEL_MARKERS = ("template", "circle", "paren_num")
_WIDE_MARKERS = {"number", "paren_num", "alpha"}


def resolve_bullet_markers(
    bullets: list[Any],
    level_defaults: list[str] | None = None,
    entry_bullets_style: str = "disc",
) -> list[tuple[str | None, bool, str]]:
    """与前端 bulletMarkers.ts 同构的多级要点符号解析器。返回 (symbol_or_none, wide, effective_key)。"""
    raw_levels = level_defaults or []
    levels = [
        raw_levels[i] if i < len(raw_levels) and raw_levels[i] else _DEFAULT_LEVEL_MARKERS[i]
        for i in range(3)
    ]
    counters = [0, 0, 0]
    results: list[tuple[str | None, bool, str]] = []
    for b in bullets:
        indent = 2 if getattr(b, "indent", 0) == 2 else (1 if getattr(b, "indent", 0) == 1 else 0)
        counters[indent] += 1
        for d in range(indent + 1, 3):
            counters[d] = 0
        seq = counters[indent]
        raw_marker = str(getattr(b, "marker", "auto") or "auto")
        if raw_marker != "auto":
            effective = raw_marker
        elif entry_bullets_style == "none":
            effective = "none"
        elif entry_bullets_style == "decimal" and indent == 0:
            effective = "number"
        else:
            effective = levels[indent]

        text: str | None
        if effective in ("template", "auto"):
            text = None
        elif effective == "disc":
            text = "•"
        elif effective == "circle":
            text = "◦"
        elif effective == "square":
            text = "▪"
        elif effective == "diamond":
            text = "◆"
        elif effective == "arrow":
            text = "▸"
        elif effective == "dash":
            text = "–"
        elif effective == "none":
            text = ""
        elif effective == "number":
            text = f"{seq}."
        elif effective == "paren_num":
            text = f"({seq})"
        elif effective == "circled_num":
            text = _CIRCLED_DIGITS[seq - 1] if 1 <= seq <= len(_CIRCLED_DIGITS) else f"({seq})"
        elif effective == "alpha":
            text = f"{chr(96 + seq)}." if 1 <= seq <= 26 else f"{seq}."
        else:
            text = None
        results.append((text, effective in _WIDE_MARKERS, effective))
    return results


def _resolve_effective_layout(style: StyleConfig, meta: TemplateMeta) -> str:
    if style.layout_mode and style.layout_mode != "template":
        return style.layout_mode
    tpl_mode = meta.default_style.layout_mode if meta.default_style else "template"
    if tpl_mode and tpl_mode != "template":
        return tpl_mode
    return "sidebar" if meta.layout == "sidebar" else "single"


def _is_left_column_module(mod: ResumeModule) -> bool:
    if mod.column == "left":
        return True
    if mod.column == "right":
        return False
    return mod.type in SIDEBAR_MODULE_TYPES


def _split_skill_tokens(text: str) -> list[str]:
    clean = re.sub(r"\*\*([^*]+)\*\*", r"\1", text or "")
    return [t.strip() for t in _SKILL_SPLIT_RE.split(clean) if t.strip() and len(t.strip()) <= 32]

_BOLD_RE = re.compile(r"\*\*([^*]+)\*\*")
_ITALIC_RE = re.compile(r"(?<!\*)\*([^*\n]+)\*(?!\*)")
_INLINE_IMG_RE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)\)")
_LINK_RE = re.compile(r"(?<!!)\[([^\]]+)\]\(([^)\s]+)\)")
_TAG_U_RE = re.compile(r"&lt;u&gt;(.*?)&lt;/u&gt;", re.DOTALL | re.IGNORECASE)
_TAG_SUP_RE = re.compile(r"&lt;sup&gt;(.*?)&lt;/sup&gt;", re.DOTALL | re.IGNORECASE)
_TAG_SUB_RE = re.compile(r"&lt;sub&gt;(.*?)&lt;/sub&gt;", re.DOTALL | re.IGNORECASE)
_TAG_COLOR_RE = re.compile(
    r"&lt;span\s+style=&quot;color:\s*(#[0-9a-fA-F]{3,6})\s*;?&quot;&gt;(.*?)&lt;/span&gt;",
    re.DOTALL | re.IGNORECASE,
)
_TAG_SIZE_RE = re.compile(
    r"&lt;span\s+style=&quot;font-size:\s*(\d+(?:\.\d+)?)pt\s*;?&quot;&gt;(.*?)&lt;/span&gt;",
    re.DOTALL | re.IGNORECASE,
)
_ASSET_URL_RE = re.compile(r"^/api/v1/assets/([A-Za-z0-9_-]+)/file(?:\?.*)?$")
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
        "--rc-photo-scale": f"{style.photo_scale:g}",
        "--rc-sidebar-width": f"{style.sidebar_width_pct}%",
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


def _sanitize_img_src(src: str, asset_resolver: Callable[[str], str | None] | None) -> str:
    clean = html.unescape((src or "").strip())
    m = _ASSET_URL_RE.match(clean)
    if m:
        if asset_resolver:
            resolved = asset_resolver(m.group(1))
            if resolved:
                return html.escape(resolved, quote=True)
        return html.escape(clean, quote=True)
    if clean.startswith(("https://", "http://")):
        return html.escape(clean, quote=True)
    return ""


def render_inline_text(
    text: str,
    highlight_unconfirmed: bool = True,
    asset_resolver: Callable[[str], str | None] | None = None,
) -> str:
    """安全转义纯文本并将白名单富文本标记渲染为同构 HTML。"""
    escaped = html.escape(text or "")
    placeholders: dict[str, str] = {}

    def _stash(raw_html: str) -> str:
        token = f"\x00PH{len(placeholders)}\x00"
        placeholders[token] = raw_html
        return token

    def _replace_img(match: re.Match[str]) -> str:
        raw_alt = match.group(1)
        safe_src = _sanitize_img_src(match.group(2), asset_resolver)
        if not safe_src:
            return match.group(0)
        width_match = re.match(r"^(.*?)\|w=(\d{2,3})$", raw_alt)
        if width_match:
            clean_alt = width_match.group(1)
            clamped = max(60, min(620, int(width_match.group(2))))
            return _stash(
                f'<img class="rc-inline-img" src="{safe_src}" alt="{clean_alt}" '
                f'style="width:{clamped}px;max-height:none" />'
            )
        return _stash(f'<img class="rc-inline-img" src="{safe_src}" alt="{raw_alt}" />')

    def _replace_link(match: re.Match[str]) -> str:
        label = match.group(1)
        safe_url = sanitize_url(html.unescape(match.group(2)))
        if not safe_url:
            return label
        return _stash(f'<a href="{safe_url}" target="_blank" rel="noreferrer">{label}</a>')

    rendered = _INLINE_IMG_RE.sub(_replace_img, escaped)
    rendered = _LINK_RE.sub(_replace_link, rendered)

    # 先转换行内颜色与局部字号（允许嵌套加粗/斜体/下划线）
    def _replace_size(match: re.Match[str]) -> str:
        val = float(match.group(1))
        clamped = max(7.0, min(18.0, val))
        return f'<span style="font-size:{clamped:g}pt">{match.group(2)}</span>'

    for _ in range(3):
        rendered = _TAG_COLOR_RE.sub(r'<span style="color:\1">\2</span>', rendered)
        rendered = _TAG_SIZE_RE.sub(_replace_size, rendered)
        rendered = _TAG_U_RE.sub(r"<u>\1</u>", rendered)
        rendered = _TAG_SUP_RE.sub(r"<sup>\1</sup>", rendered)
        rendered = _TAG_SUB_RE.sub(r"<sub>\1</sub>", rendered)

    rendered = _BOLD_RE.sub(r"<strong>\1</strong>", rendered)
    rendered = _ITALIC_RE.sub(r"<em>\1</em>", rendered)

    if highlight_unconfirmed:
        rendered = _UNCONFIRMED_RE.sub(r'<span class="rc-unconfirmed">\1</span>', rendered)

    for token, value in placeholders.items():
        rendered = rendered.replace(token, value)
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


def _render_edu_item(
    item: ResumeEntryItem,
    highlight_unconfirmed: bool,
    asset_resolver: Callable[[str], str | None] | None = None,
) -> str:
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
    align_cls = f" rc-align-{item.text_align}" if item.text_align and item.text_align != "left" else ""
    detail_html = (
        f'<div class="rc-edu-detail{align_cls}">{render_inline_text(item.detail, highlight_unconfirmed, asset_resolver)}</div>'
        if item.detail.strip()
        else ""
    )
    pb_cls = " rc-page-break-before" if item.page_break_before else ""
    return (
        f'<div class="rc-edu-item{pb_cls}">'
        '<div class="rc-edu-row">'
        f'<div><span class="rc-edu-school">{html.escape(item.school)}</span>{tags_html}{major_html}</div>'
        f"{date_html}"
        "</div>"
        f"{detail_html}"
        "</div>"
    )


def _render_entry_item(
    item: ResumeEntryItem,
    highlight_unconfirmed: bool,
    asset_resolver: Callable[[str], str | None] | None = None,
    level_markers: list[str] | None = None,
) -> str:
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
    align_cls = f" rc-align-{item.text_align}" if item.text_align and item.text_align != "left" else ""
    tech_tags_html = ""
    clean_tags = [t.strip() for t in (item.tech_tags or []) if t.strip()]
    if clean_tags:
        tech_tags_html = (
            '<div class="rc-tech-tags">'
            + "".join(f'<span class="rc-tech-tag">{html.escape(t)}</span>' for t in clean_tags)
            + "</div>"
        )
    summary_html = (
        f'<div class="rc-entry-summary{align_cls}">{render_inline_text(item.summary, highlight_unconfirmed, asset_resolver)}</div>'
        if item.summary.strip()
        else ""
    )
    bullets_html = ""
    visible_bullets = [b for b in (item.bullets or []) if b.text.strip()]
    if visible_bullets:
        resolved = resolve_bullet_markers(visible_bullets, level_markers, item.bullets_style)
        li_parts: list[str] = []
        for b, (marker_text, is_wide, _eff) in zip(visible_bullets, resolved, strict=False):
            indent_lvl = 2 if b.indent == 2 else (1 if b.indent == 1 else 0)
            attrs: list[str] = []
            if indent_lvl > 0:
                attrs.append(f'class="rc-bullet-l{indent_lvl}"')
            attrs.append(f'data-indent="{indent_lvl}"')
            if marker_text is not None:
                attrs.append(f'data-marker="{html.escape(marker_text, quote=True)}"')
            if is_wide:
                attrs.append('data-marker-wide="true"')
            attr_str = " " + " ".join(attrs)
            li_parts.append(
                f"<li{attr_str}>{render_inline_text(b.text, highlight_unconfirmed, asset_resolver)}</li>"
            )
        lis = "".join(li_parts)
        if lis:
            list_mod = ""
            if item.bullets_style == "decimal":
                list_mod = " rc-bullets-decimal"
            elif item.bullets_style == "none":
                list_mod = " rc-bullets-none"
            bullets_html = f'<ul class="rc-bullets{list_mod}{align_cls}">{lis}</ul>'

    pb_cls = " rc-page-break-before" if item.page_break_before else ""
    return (
        f'<div class="rc-entry{pb_cls}">'
        '<div class="rc-entry-bar">'
        f'<div class="rc-entry-bar-left"><span class="rc-entry-title">{html.escape(item.title)}</span>'
        f"{role_html}{link_html}</div>"
        f"{date_html}"
        "</div>"
        f"{tech_tags_html}{summary_html}{bullets_html}"
        "</div>"
    )


def _render_module(
    mod: ResumeModule,
    highlight_unconfirmed: bool,
    asset_resolver: Callable[[str], str | None] | None = None,
    level_markers: list[str] | None = None,
) -> str:
    visible_items = [it for it in mod.items if not it.hidden]
    allow_break = (
        " rc-allow-break"
        if (
            mod.type in ("experience", "work", "projects", "campus")
            or any(it.page_break_before for it in visible_items)
        )
        else ""
    )
    title_html = f'<h2 class="rc-sec-title"><span>{html.escape(mod.title)}</span></h2>'
    align_cls = f" rc-align-{mod.text_align}" if mod.text_align and mod.text_align != "left" else ""
    body = ""

    if mod.type in ("summary", "hobbies"):
        if mod.content.strip():
            body = f'<p class="rc-summary{align_cls}">{render_inline_text(mod.content, highlight_unconfirmed, asset_resolver)}</p>'
    elif mod.type in ("job_intent", "exam_info"):
        kv_html = "".join(
            f'<div class="rc-kv-item"><span class="rc-kv-label">{html.escape(it.title)}：</span>'
            f'<span class="rc-kv-value">{render_inline_text(it.detail, highlight_unconfirmed, asset_resolver)}</span></div>'
            for it in visible_items
            if it.title.strip() or it.detail.strip()
        )
        if kv_html:
            body = f'<div class="rc-kv-grid">{kv_html}</div>'
        if mod.content.strip():
            body += f'<p class="rc-summary{align_cls}">{render_inline_text(mod.content, highlight_unconfirmed, asset_resolver)}</p>'
    elif mod.type == "education":
        body = "".join(_render_edu_item(it, highlight_unconfirmed, asset_resolver) for it in visible_items)
    elif mod.type == "skills":
        if mod.display_mode == "pills":
            rows = []
            for it in visible_items:
                tokens = _split_skill_tokens(it.skills_text) or ([it.skills_text.strip()] if it.skills_text.strip() else [])
                cat = f'<span class="rc-skill-pill-cat">{html.escape(it.category)}：</span>' if it.category.strip() else ""
                pills = "".join(f'<span class="rc-skill-pill">{html.escape(tk)}</span>' for tk in tokens)
                pb_cls = " rc-page-break-before" if it.page_break_before else ""
                rows.append(f'<div class="rc-skill-pill-row{pb_cls}">{cat}<div class="rc-skill-pills">{pills}</div></div>')
            body = f'<div class="rc-skill-pills-wrap">{"".join(rows)}</div>' if rows else ""
        else:
            lis = []
            for it in visible_items:
                cat = f"<strong>{html.escape(it.category)}：</strong>" if it.category.strip() else ""
                pb_attr = ' class="rc-page-break-before"' if it.page_break_before else ""
                lis.append(f"<li{pb_attr}>{cat}{render_inline_text(it.skills_text, highlight_unconfirmed, asset_resolver)}</li>")
            grid_cls = " rc-skill-grid2" if mod.display_mode == "grid2" else ""
            body = f'<ul class="rc-skill-list{grid_cls}">{"".join(lis)}</ul>' if lis else ""
    elif mod.type in ("experience", "work", "projects", "campus"):
        body = "".join(
            _render_entry_item(it, highlight_unconfirmed, asset_resolver, level_markers)
            for it in visible_items
        )
    elif mod.type in ("awards", "certifications"):
        lis = []
        for it in visible_items:
            title_part = f"<strong>{html.escape(it.title)}</strong>" if it.title.strip() else ""
            detail_part = (
                f" · {render_inline_text(it.detail, highlight_unconfirmed, asset_resolver)}"
                if it.detail.strip()
                else ""
            )
            date_part = f'<span class="rc-date">{html.escape(it.date_range)}</span>' if it.date_range else ""
            pb_attr = ' class="rc-page-break-before"' if it.page_break_before else ""
            lis.append(f"<li{pb_attr}><span>{title_part}{detail_part}</span>{date_part}</li>")
        grid_cls = " rc-compact-grid2" if mod.display_mode == "grid2" else ""
        body = f'<ul class="rc-compact-list{grid_cls}">{"".join(lis)}</ul>' if lis else ""
    else:
        if mod.content.strip():
            body = f'<p class="rc-summary{align_cls}">{render_inline_text(mod.content, highlight_unconfirmed, asset_resolver)}</p>'
        if visible_items:
            body += "".join(
                _render_entry_item(it, highlight_unconfirmed, asset_resolver, level_markers)
                for it in visible_items
            )

    if not body:
        return ""
    pb_cls = " rc-page-break-before" if mod.page_break_before else ""
    return f'<section class="rc-section{allow_break}{pb_cls}">{title_html}<div class="rc-sec-body">{body}</div></section>'


def _build_ordered_basics_meta(basics: ResumeBasics) -> list[dict[str, str]]:
    """与前端 engine/basicsMeta.ts 同构的顶部信息有序列表生成器。"""
    candidates: list[dict[str, str]] = []

    def _push(key: str, label: str, raw: str | None) -> None:
        display = (raw or "").strip()
        if not display:
            return
        candidates.append({"key": key, "label": label, "display": display, "url": ""})

    _push("phone", "电话", basics.phone)
    _push("email", "邮箱", basics.email)
    _push("location", "城市", basics.location)
    _push("status_line", "", basics.status_line)
    _push("gender", "性别", basics.gender)
    _push("age", "年龄", basics.age)
    _push("political_status", "政治面貌", basics.political_status)

    for idx, ef in enumerate(basics.extra_fields or []):
        display = (ef.display or "").strip()
        if not display:
            continue
        candidates.append(
            {
                "key": f"extra:{idx}",
                "label": (ef.label or "").strip(),
                "display": display,
                "url": sanitize_url(ef.url) if ef.url else "",
            }
        )

    for idx, lk in enumerate(basics.links or []):
        display = (lk.display or "").strip()
        if not display:
            continue
        candidates.append(
            {
                "key": f"link:{idx}",
                "label": (lk.label or "").strip(),
                "display": display,
                "url": sanitize_url(lk.url or lk.display),
            }
        )

    order = basics.meta_order or []
    if not order:
        return candidates

    by_key = {item["key"]: item for item in candidates}
    result: list[dict[str, str]] = []
    seen: set[str] = set()
    for key in order:
        if key in seen:
            continue
        found = by_key.get(key)
        if found:
            result.append(found)
            seen.add(key)
    for item in candidates:
        if item["key"] not in seen:
            result.append(item)
    return result


def _render_meta_item_inner(item: dict[str, str]) -> str:
    label_html = (
        f'<span class="rc-meta-cell-label">{html.escape(item["label"])}：</span>'
        if item["label"]
        else ""
    )
    if item["url"]:
        value_html = (
            f'<a href="{item["url"]}" target="_blank" rel="noreferrer">'
            f'{html.escape(item["display"])}</a>'
        )
    else:
        value_html = html.escape(item["display"])
    return f"{label_html}{value_html}"


def _render_single_header(doc: ResumeDocument, style: StyleConfig, supports_photo: bool, photo_data_uri: str | None) -> str:
    b = doc.basics
    meta_items = _build_ordered_basics_meta(b)
    header_layout = style.header_layout or "grid3"

    meta_html = ""
    if meta_items:
        if header_layout == "inline":
            spans = "".join(
                f'<span class="rc-meta-cell" data-meta-key="{html.escape(it["key"], quote=True)}">'
                f"{_render_meta_item_inner(it)}</span>"
                for it in meta_items
            )
            meta_html = f'<div class="rc-meta-row">{spans}</div>'
        elif header_layout == "custom":
            widths = b.meta_widths or {}
            cells_list: list[str] = []
            for it in meta_items:
                raw_w = widths.get(it["key"])
                style_attr = ""
                if isinstance(raw_w, (int, float)) and raw_w >= 60:
                    clamped_w = max(60, min(560, int(round(raw_w))))
                    style_attr = f' style="width:{clamped_w}px;max-width:100%;flex-shrink:0"'
                cells_list.append(
                    f'<div class="rc-meta-cell" data-meta-key="{html.escape(it["key"], quote=True)}"{style_attr}>'
                    f"{_render_meta_item_inner(it)}</div>"
                )
            meta_html = f'<div class="rc-meta-custom">{"".join(cells_list)}</div>'
        else:
            grid_cls = "rc-meta-grid-2" if header_layout == "grid2" else "rc-meta-grid-3"
            cells = "".join(
                f'<div class="rc-meta-cell" data-meta-key="{html.escape(it["key"], quote=True)}">'
                f"{_render_meta_item_inner(it)}</div>"
                for it in meta_items
            )
            meta_html = f'<div class="rc-meta-grid {grid_cls}">{cells}</div>'

    role_html = f'<span class="rc-role-badge">{html.escape(b.target_role)}</span>' if b.target_role else ""
    tagline_html = f'<div class="rc-tagline">{html.escape(b.tagline)}</div>' if b.tagline else ""
    photo_html = _render_photo_box(style.show_photo, supports_photo, photo_data_uri)
    has_photo_cls = " rc-has-photo" if photo_html else ""

    return (
        f'<header class="rc-header{has_photo_cls}">'
        '<div class="rc-header-main">'
        f'<div class="rc-name-row"><h1 class="rc-name">{html.escape(b.name)}</h1>{role_html}</div>'
        f"{tagline_html}"
        f'<div class="rc-meta-lines">{meta_html}</div>'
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
    asset_resolver: Callable[[str], str | None] | None = None,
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

    effective_layout = _resolve_effective_layout(active_style, meta)
    level_markers = list(active_style.bullet_level_markers or [])

    if effective_layout == "sidebar":
        b = doc.basics
        photo_html = _render_photo_box(active_style.show_photo, meta.supports_photo, photo_data_uri)
        side_photo_wrap = f'<div class="rc-side-photo-wrap">{photo_html}</div>' if photo_html else ""
        meta_items = [
            f"<div>{_render_meta_item_inner(it)}</div>"
            for it in _build_ordered_basics_meta(b)
        ]

        side_mods = "".join(
            _render_module(m, highlight_unconfirmed, asset_resolver, level_markers)
            for m in ordered_modules
            if _is_left_column_module(m)
        )
        main_mods = "".join(
            _render_module(m, highlight_unconfirmed, asset_resolver, level_markers)
            for m in ordered_modules
            if not _is_left_column_module(m)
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
    elif effective_layout == "banner_two_col":
        header_html = _render_single_header(doc, active_style, meta.supports_photo, photo_data_uri)
        left_mods = "".join(
            _render_module(m, highlight_unconfirmed, asset_resolver, level_markers)
            for m in ordered_modules
            if _is_left_column_module(m)
        )
        right_mods = "".join(
            _render_module(m, highlight_unconfirmed, asset_resolver, level_markers)
            for m in ordered_modules
            if not _is_left_column_module(m)
        )
        page_inner = (
            f"{header_html}"
            '<div class="rc-banner-grid">'
            f'<aside class="rc-banner-left">{left_mods}</aside>'
            f'<main class="rc-banner-right">{right_mods}</main>'
            "</div>"
        )
    else:
        header_html = _render_single_header(doc, active_style, meta.supports_photo, photo_data_uri)
        body_mods = "".join(
            _render_module(m, highlight_unconfirmed, asset_resolver, level_markers)
            for m in ordered_modules
        )
        page_inner = f"{header_html}<main class=\"rc-main\">{body_mods}</main>"

    editable_attr = ' contenteditable="true" spellcheck="false"' if editable else ""
    toolbar_html = _render_editable_toolbar() if editable else ""
    template_id: TemplateId = meta.id
    font_family = active_style.font_family or "sans"
    header_style = active_style.header_style or "template"
    photo_shape = active_style.photo_shape or "rect"
    header_layout = active_style.header_layout or "grid3"
    header_align = active_style.header_align or "auto"
    photo_position = active_style.photo_position or "right"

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
        f'<div class="repocv-doc" data-template="{template_id}" data-layout="{effective_layout}" data-font="{font_family}" '
        f'data-header-style="{header_style}" data-photo-shape="{photo_shape}" '
        f'data-header-layout="{header_layout}" data-header-align="{header_align}" '
        f'data-photo-position="{photo_position}" style="{inline_vars}">\n'
        f'<div class="rc-page"{editable_attr}>\n'
        f"{page_inner}\n"
        "</div>\n"
        "</div>\n"
        "</body>\n"
        "</html>\n"
    )
