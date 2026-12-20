"""两级智能一页控页计算器（L1 样式无损收敛 + L2 孤字压行候选提示）。"""

from __future__ import annotations

import re

from app.schemas.resume import (
    L2TrimCandidate,
    ResumeDocument,
    SmartOnePagePlan,
    StyleConfig,
)

A4_HEIGHT_MM = 297.0


def _visible_chars(text: str) -> int:
    clean = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    return sum(1 for ch in clean if not ch.isspace())


def _visible_width_units(text: str) -> float:
    clean = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    total = 0.0
    for ch in clean:
        total += 1.0 if ord(ch) > 127 else 0.55
    return total


def build_smart_one_page_plan(
    doc: ResumeDocument,
    *,
    content_height_mm: float,
    target_pages: int = 1,
    style_override: StyleConfig | None = None,
) -> SmartOnePagePlan:
    """根据实测内容高度计算 L1 无损收敛参数（严守正文 >= 8.2pt）与 L2 精简候选。"""
    base_style = (style_override or doc.style).model_copy(deep=True)
    rec = base_style.model_copy(deep=True)
    target_height_mm = A4_HEIGHT_MM * target_pages
    overflow_mm = round(max(0.0, content_height_mm - target_height_mm), 1)
    fits_target = content_height_mm <= target_height_mm + 0.5

    adjustments: list[str] = []
    saved_mm = 0.0
    needed = overflow_mm

    # 若已经放得下且略低于目标饱满度（如单页 < 80%），保持当前样式不强行压缩
    if not fits_target:
        # 1. 上下页边距优先温和收敛（下限 8.5mm）
        if needed > 0 and rec.margin_top_mm > 8.5:
            new_top = max(8.5, round(rec.margin_top_mm - min(needed * 0.25, 3.0), 1))
            if new_top < rec.margin_top_mm:
                delta = round(rec.margin_top_mm - new_top, 1)
                adjustments.append(f"上边距 {rec.margin_top_mm}mm → {new_top}mm（节省约 {delta}mm）")
                rec.margin_top_mm = new_top
                saved_mm += delta
                needed = max(0.0, overflow_mm - saved_mm)

        if needed > 0 and rec.margin_bottom_mm > 8.5:
            new_bottom = max(8.5, round(rec.margin_bottom_mm - min(needed * 0.25, 2.5), 1))
            if new_bottom < rec.margin_bottom_mm:
                delta = round(rec.margin_bottom_mm - new_bottom, 1)
                adjustments.append(f"下边距 {rec.margin_bottom_mm}mm → {new_bottom}mm（节省约 {delta}mm）")
                rec.margin_bottom_mm = new_bottom
                saved_mm += delta
                needed = max(0.0, overflow_mm - saved_mm)

        # 2. 模块与条目间距收敛（下限 5px / 4px）
        if needed > 0 and rec.section_gap_px > 5.0:
            new_sg = max(5.0, round(rec.section_gap_px - min(needed * 0.4, 4.0), 1))
            if new_sg < rec.section_gap_px:
                delta = round((rec.section_gap_px - new_sg) * 0.2646 * 5, 1)
                adjustments.append(f"模块间距 {rec.section_gap_px}px → {new_sg}px（节省约 {delta}mm）")
                rec.section_gap_px = new_sg
                saved_mm += delta
                needed = max(0.0, overflow_mm - saved_mm)

        if needed > 0 and rec.entry_gap_px > 4.0:
            new_eg = max(4.0, round(rec.entry_gap_px - min(needed * 0.35, 3.0), 1))
            if new_eg < rec.entry_gap_px:
                delta = round((rec.entry_gap_px - new_eg) * 0.2646 * 4, 1)
                adjustments.append(f"条目间距 {rec.entry_gap_px}px → {new_eg}px（节省约 {delta}mm）")
                rec.entry_gap_px = new_eg
                saved_mm += delta
                needed = max(0.0, overflow_mm - saved_mm)

        # 3. 左右页边距适度放宽内容宽度以减少折行（下限 10.5mm）
        if needed > 0 and rec.margin_x_mm > 10.5:
            new_mx = max(10.5, round(rec.margin_x_mm - min(needed * 0.22, 3.0), 1))
            if new_mx < rec.margin_x_mm:
                delta = round((rec.margin_x_mm - new_mx) * 2.2, 1)
                adjustments.append(f"左右边距 {rec.margin_x_mm}mm → {new_mx}mm（加宽正文减少折行，节省约 {delta}mm）")
                rec.margin_x_mm = new_mx
                saved_mm += delta
                needed = max(0.0, overflow_mm - saved_mm)

        # 4. 行高温和收敛（下限 1.26）
        if needed > 0 and rec.line_height > 1.26:
            step = min(0.14, round(needed / 180.0 + 0.04, 2))
            new_lh = max(1.26, round(rec.line_height - step, 2))
            if new_lh < rec.line_height:
                delta = round((rec.line_height - new_lh) * 140.0, 1)
                adjustments.append(f"行高 {rec.line_height} → {new_lh}（节省约 {delta}mm）")
                rec.line_height = new_lh
                saved_mm += delta
                needed = max(0.0, overflow_mm - saved_mm)

        # 5. 正文字号底线收敛（严守 >= 8.2pt）
        if needed > 0 and rec.font_size_pt > 8.2:
            step = min(0.8, round(needed / 45.0 + 0.2, 1))
            new_fs = max(8.2, round(rec.font_size_pt - step, 1))
            if new_fs < rec.font_size_pt:
                delta = round((rec.font_size_pt - new_fs) * 32.0, 1)
                adjustments.append(f"字号 {rec.font_size_pt}pt → {new_fs}pt（严守 ≥ 8.2pt 底线，节省约 {delta}mm）")
                rec.font_size_pt = new_fs
                saved_mm += delta

    saved_mm = round(saved_mm, 1)
    projected_height_mm = round(max(120.0, content_height_mm - saved_mm), 1)
    projected_fits = projected_height_mm <= target_height_mm + 0.5

    # L2：孤字折行与过长要点候选
    l2_candidates: list[L2TrimCandidate] = []
    for mod in doc.modules:
        if not mod.visible:
            continue
        for item in mod.items:
            for bullet in item.bullets:
                width_u = _visible_width_units(bullet.text)
                c_count = _visible_chars(bullet.text)
                reason = ""
                if 53 <= width_u <= 59 or 106 <= width_u <= 114:
                    reason = "接近行尾折行边界，精简 3–5 字可省去 1 个孤字短行"
                elif c_count >= 95:
                    reason = "单条要点信息过长，建议拆分为短句或删除弱相关背景"
                if reason:
                    l2_candidates.append(
                        L2TrimCandidate(
                            module_id=mod.id,
                            entry_id=item.id,
                            bullet_id=bullet.id,
                            current_text=bullet.text,
                            reason=reason,
                            char_count=c_count,
                        )
                    )

    return SmartOnePagePlan(
        current_height_mm=round(content_height_mm, 1),
        target_height_mm=target_height_mm,
        overflow_mm=overflow_mm,
        fits_target=fits_target,
        estimated_saved_mm=saved_mm,
        projected_height_mm=projected_height_mm,
        projected_fits=projected_fits,
        recommended_style=rec,
        adjustments=adjustments,
        l2_candidates=l2_candidates[:8],
    )
