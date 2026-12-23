"""上传 PDF/图片自动识别简历模板风格（SQLite 持久化缓存 + 本地确定性像素/版面分析 + 可选 VLM 增强）。"""

from __future__ import annotations

import colorsys
import io
import re
from collections import Counter
from pathlib import Path

import fitz
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from app.schemas.resume import (
    FontFamilyStyle,
    HeaderStyle,
    LayoutMode,
    PhotoShape,
    StyleConfig,
    TemplateId,
)
from app.schemas.template import TemplateRecognizeResponse
from app.services.ai_cache import build_cache_key, get_cached_result, set_cached_result
from app.services.llm_client import LlmClient
from app.services.renderer import get_template_meta, load_template_manifest

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_VALID_TEMPLATES: set[str] = {
    "classic-blue",
    "minimal-ats",
    "academic-latex",
    "modern-sidebar",
    "fresh-teal",
    "coral-timeline",
    "sky-banner",
    "slate-icon-bar",
    "emerald-line",
    "navy-classic-photo",
}
_VALID_FONTS: set[str] = {"sans", "serif", "kaiti", "mono_accent"}
_VALID_HEADERS: set[str] = {"template", "bar", "left_bar", "underline", "pill"}
_VALID_SHAPES: set[str] = {"rect", "rounded", "circle"}
_VALID_LAYOUTS: set[str] = {"single", "sidebar", "banner_two_col", "timeline_split"}
_PROMPT_VERSION = "v2"


def _to_image(file_bytes: bytes, file_name: str) -> tuple[Image.Image, bytes, str]:
    ext = Path(file_name or "").suffix.lower()
    if ext == ".pdf" or file_bytes[:4] == b"%PDF":
        pdf = fitz.open(stream=file_bytes, filetype="pdf")
        if pdf.page_count == 0:
            raise ValueError("PDF 文件为空")
        pix = pdf[0].get_pixmap(dpi=110, alpha=False)
        png_bytes = pix.tobytes("png")
        pdf.close()
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        return img, png_bytes, "image/png"

    img = ImageOps.exif_transpose(Image.open(io.BytesIO(file_bytes))).convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    return img, buf.getvalue(), "image/jpeg"


def _extract_dominant_accent(img: Image.Image) -> str:
    """过滤近白、近黑与低饱和灰背景像素，确定性提取最高频主强调色。"""
    thumb = img.resize((160, 226), Image.Resampling.BILINEAR)
    pixels = list(thumb.getdata())
    buckets: Counter[tuple[int, int, int]] = Counter()
    for r, g, b in pixels:
        _h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        if v > 0.90 or v < 0.14 or s < 0.24:
            continue
        buckets[(r // 24 * 24 + 12, g // 24 * 24 + 12, b // 24 * 24 + 12)] += 1

    if not buckets:
        return "#1f2937"
    r, g, b = buckets.most_common(1)[0][0]
    r = max(18, min(230, r))
    g = max(18, min(230, g))
    b = max(18, min(230, b))
    return f"#{r:02x}{g:02x}{b:02x}"


def _region_stats(img: Image.Image, box: tuple[float, float, float, float]) -> tuple[float, float]:
    """计算归一化区域内 (平均亮度 0-1, 非白像素占比 0-1)。"""
    w, h = img.size
    crop = img.crop(
        (int(w * box[0]), int(h * box[1]), max(1, int(w * box[2])), max(1, int(h * box[3])))
    )
    small = crop.resize((40, 40), Image.Resampling.BILINEAR)
    pxs = list(small.getdata())
    luma_sum = 0.0
    non_white = 0
    for r, g, b in pxs:
        lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
        luma_sum += lum
        if lum < 0.93:
            non_white += 1
    n = max(1, len(pxs))
    return luma_sum / n, non_white / n


def _guess_template_from_heuristics(
    accent_hex: str,
    img: Image.Image,
) -> tuple[TemplateId, LayoutMode, bool, PhotoShape, HeaderStyle, list[str]]:
    features: list[str] = []
    left_lum, _ = _region_stats(img, (0.0, 0.08, 0.28, 0.92))
    top_lum, top_non_white = _region_stats(img, (0.05, 0.02, 0.95, 0.16))
    photo_lum, photo_non_white = _region_stats(img, (0.76, 0.03, 0.94, 0.17))
    _left_col_lum, left_col_nw = _region_stats(img, (0.03, 0.24, 0.19, 0.85))
    _mid_col_lum, mid_col_nw = _region_stats(img, (0.24, 0.24, 0.88, 0.85))

    has_photo = photo_non_white > 0.42 and photo_lum < 0.85
    if has_photo:
        features.append("检测到右上角证件照区域")

    r = int(accent_hex[1:3], 16) / 255.0
    g = int(accent_hex[3:5], 16) / 255.0
    b = int(accent_hex[5:7], 16) / 255.0
    hue, sat, val = colorsys.rgb_to_hsv(r, g, b)
    hue_deg = hue * 360.0

    # 1. 深色左侧边栏 → modern-sidebar
    if left_lum < 0.62:
        features.append("检测到深色左侧双栏结构")
        return "modern-sidebar", "sidebar", has_photo, "rounded", "template", features

    # 2. 顶部浅灰/浅蓝通栏抬底 → sky-banner（通栏+双栏）
    if top_non_white > 0.55 and 0.82 < top_lum < 0.97:
        features.append("检测到顶部通栏浅色抬头背景")
        return "sky-banner", "banner_two_col", has_photo, "circle" if has_photo else "rect", "template", features

    # 3. 左侧稀疏标题列 + 右侧高密度内容 → timeline_split
    if left_col_nw < 0.08 and mid_col_nw > 0.12 and sat > 0.25:
        features.append("检测到左列标题轴线排版")
        return "coral-timeline", "timeline_split", has_photo, "rounded", "template", features

    # 4. 按主色色相与饱和度匹配最优骨架
    if sat < 0.18:
        features.append("极简黑白灰高对比度风格")
        return "minimal-ats", "single", has_photo, "rect", "template", features
    if hue_deg <= 24 or hue_deg >= 335:
        features.append("暖红/珊瑚色强调主调")
        return "coral-timeline", "timeline_split", has_photo, "rounded", "template", features
    if 95 <= hue_deg <= 165:
        features.append("翡翠绿清新细线主调")
        return "emerald-line", "timeline_split", has_photo, "rect", "template", features
    if 166 <= hue_deg <= 195:
        features.append("青绿柔和留白主调")
        return "fresh-teal", "banner_two_col", has_photo, "rect", "template", features
    if val < 0.48:
        features.append("深海蓝稳重双线主调")
        return "navy-classic-photo", "single", has_photo, "rect", "template", features
    if 200 <= hue_deg <= 245:
        features.append("经典商务蓝通栏主调")
        return "classic-blue", "single", has_photo, "rect", "template", features

    features.append("通用商务细线风格")
    return "slate-icon-bar", "single", has_photo, "rect", "template", features


def recognize_template_from_bytes(
    db: Session,
    file_bytes: bytes,
    file_name: str,
    *,
    force_refresh: bool = False,
) -> TemplateRecognizeResponse:
    """从上传的简历 PDF 或图片识别主色、版式骨架与排版参数（命中 SQLite 缓存时 100% 一致秒返）。"""
    llm = LlmClient(db)
    sig = llm.vision_model_signature()
    cache_key = build_cache_key("template_recognize", file_bytes, sig, _PROMPT_VERSION)

    if not force_refresh:
        cached_payload = get_cached_result(db, cache_key)
        if cached_payload is not None:
            try:
                res = TemplateRecognizeResponse.model_validate(cached_payload)
                res.cached = True
                return res
            except Exception:
                pass

    img, img_bytes, mime_type = _to_image(file_bytes, file_name)
    local_accent = _extract_dominant_accent(img)
    accent = local_accent
    tpl_id, layout_mode, has_photo, photo_shape, header_style, features = _guess_template_from_heuristics(
        local_accent, img
    )
    font_family: FontFamilyStyle = "sans"
    used_vlm = False

    if llm.is_vision_configured():
        available = ", ".join(m.id for m in load_template_manifest())
        vlm_res = llm.vision_json(
            (
                "你是专业简历版式分析助手。观察上传简历的视觉风格（不要提取任何个人隐私文字），"
                f"从以下模板 ID 中选最像的一个：{available}。"
                '只输出严格 JSON：{"matched_template_id":"","layout_mode":"single|sidebar|banner_two_col|timeline_split",'
                '"accent_color":"#RRGGBB","font_family":"sans|serif|kaiti|mono_accent",'
                '"header_style":"template|bar|left_bar|underline|pill","show_photo":true,'
                '"photo_shape":"rect|rounded|circle","summary":"一句话风格总结"}。'
            ),
            "分析这份简历的版式骨架、主强调色、字体风格与证件照形状。",
            img_bytes,
            mime_type=mime_type,
            temperature=0.0,
        )
        if isinstance(vlm_res, dict):
            used_vlm = True
            cand_tpl = str(vlm_res.get("matched_template_id", "")).strip()
            if cand_tpl in _VALID_TEMPLATES:
                tpl_id = cand_tpl  # type: ignore[assignment]
            cand_layout = str(vlm_res.get("layout_mode", "")).strip()
            if cand_layout in _VALID_LAYOUTS:
                layout_mode = cand_layout  # type: ignore[assignment]
            # 主色锚定本地像素提取结果（仅当本地未检出彩色时才采纳 VLM 颜色，避免多次色飘）
            cand_color = str(vlm_res.get("accent_color", "")).strip()
            if local_accent == "#1f2937" and _HEX_RE.match(cand_color):
                accent = cand_color.lower()
            cand_font = str(vlm_res.get("font_family", "")).strip()
            if cand_font in _VALID_FONTS:
                font_family = cand_font  # type: ignore[assignment]
            cand_header = str(vlm_res.get("header_style", "")).strip()
            if cand_header in _VALID_HEADERS:
                header_style = cand_header  # type: ignore[assignment]
            cand_shape = str(vlm_res.get("photo_shape", "")).strip()
            if cand_shape in _VALID_SHAPES:
                photo_shape = cand_shape  # type: ignore[assignment]
            if isinstance(vlm_res.get("show_photo"), bool):
                has_photo = vlm_res["show_photo"]
            vlm_sum = str(vlm_res.get("summary", "")).strip()
            if vlm_sum:
                features.insert(0, f"视觉分析：{vlm_sum}")

    meta = get_template_meta(tpl_id)
    style = StyleConfig(
        template_id=meta.id,
        accent_color=accent if _HEX_RE.match(accent) else meta.default_accent,
        font_size_pt=meta.default_style.font_size_pt,
        line_height=meta.default_style.line_height,
        margin_top_mm=meta.default_style.margin_top_mm,
        margin_bottom_mm=meta.default_style.margin_bottom_mm,
        margin_x_mm=meta.default_style.margin_x_mm,
        section_gap_px=meta.default_style.section_gap_px,
        entry_gap_px=meta.default_style.entry_gap_px,
        show_photo=has_photo,
        font_family=font_family,
        header_style=header_style,
        photo_shape=photo_shape,
        layout_mode=layout_mode,
    )
    summary = (
        f"匹配模板「{meta.name}」，主色 {style.accent_color}"
        + ("，含证件照位" if has_photo else "")
        + ("（AI 视觉识别）" if used_vlm else "（本地色彩与版面识别）")
    )
    resp = TemplateRecognizeResponse(
        matched_template_id=meta.id,
        matched_template_name=meta.name,
        extracted_accent_color=style.accent_color,
        style_config=style,
        detected_features=features[:6],
        used_vlm=used_vlm,
        cached=False,
        preview_summary=summary,
    )
    set_cached_result(
        db,
        cache_key,
        task_type="template_recognize",
        model_signature=sig,
        payload=resp.model_dump(mode="json"),
    )
    return resp
