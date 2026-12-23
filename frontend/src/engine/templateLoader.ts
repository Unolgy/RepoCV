import manifestData from "../../../shared/templates/manifest.json";
import baseCss from "../../../shared/templates/base.css?raw";
import classicBlueCss from "../../../shared/templates/classic-blue.css?raw";
import minimalAtsCss from "../../../shared/templates/minimal-ats.css?raw";
import academicLatexCss from "../../../shared/templates/academic-latex.css?raw";
import modernSidebarCss from "../../../shared/templates/modern-sidebar.css?raw";
import freshTealCss from "../../../shared/templates/fresh-teal.css?raw";
import coralTimelineCss from "../../../shared/templates/coral-timeline.css?raw";
import skyBannerCss from "../../../shared/templates/sky-banner.css?raw";
import slateIconBarCss from "../../../shared/templates/slate-icon-bar.css?raw";
import emeraldLineCss from "../../../shared/templates/emerald-line.css?raw";
import navyClassicPhotoCss from "../../../shared/templates/navy-classic-photo.css?raw";
import type { CSSProperties } from "react";
import type { StyleConfig, TemplateId } from "../types/resume";
import type { TemplateMeta } from "../types/template";

export const LOCAL_TEMPLATES: TemplateMeta[] = manifestData as TemplateMeta[];

const CSS_MAP: Record<TemplateId, string> = {
  "classic-blue": classicBlueCss,
  "minimal-ats": minimalAtsCss,
  "academic-latex": academicLatexCss,
  "modern-sidebar": modernSidebarCss,
  "fresh-teal": freshTealCss,
  "coral-timeline": coralTimelineCss,
  "sky-banner": skyBannerCss,
  "slate-icon-bar": slateIconBarCss,
  "emerald-line": emeraldLineCss,
  "navy-classic-photo": navyClassicPhotoCss,
};

export function ensureTemplateStylesInjected(): void {
  const styleId = "repocv-ssot-templates";
  if (typeof document === "undefined") return;
  if (document.getElementById(styleId)) return;
  const el = document.createElement("style");
  el.id = styleId;
  el.textContent = [
    baseCss,
    ...Object.values(CSS_MAP),
  ].join("\n\n");
  document.head.appendChild(el);
}

export function mixWithWhite(hexColor: string, ratio: number): string {
  const clean = hexColor.replace(/^#/, "");
  if (clean.length !== 6) return "#e6f2fa";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const mr = Math.round(r * (1 - ratio) + 255 * ratio);
  const mg = Math.round(g * (1 - ratio) + 255 * ratio);
  const mb = Math.round(b * (1 - ratio) + 255 * ratio);
  return `#${mr.toString(16).padStart(2, "0")}${mg.toString(16).padStart(2, "0")}${mb.toString(16).padStart(2, "0")}`;
}

export function buildStyleVars(style: StyleConfig): CSSProperties {
  const accent = style.accent_color;
  return {
    "--rc-accent": accent,
    "--rc-accent-soft": mixWithWhite(accent, 0.91),
    "--rc-accent-bar": mixWithWhite(accent, 0.88),
    "--rc-accent-border": mixWithWhite(accent, 0.72),
    "--rc-font-size": `${style.font_size_pt}pt`,
    "--rc-line-height": String(style.line_height),
    "--rc-pad-top": `${style.margin_top_mm}mm`,
    "--rc-pad-bottom": `${style.margin_bottom_mm}mm`,
    "--rc-pad-x": `${style.margin_x_mm}mm`,
    "--rc-section-gap": `${style.section_gap_px}px`,
    "--rc-entry-gap": `${style.entry_gap_px}px`,
    "--rc-photo-scale": String(style.photo_scale ?? 1),
    "--rc-sidebar-width": `${style.sidebar_width_pct ?? 32}%`,
  } as CSSProperties;
}

export function resolveEffectiveLayout(
  style: StyleConfig,
  meta: TemplateMeta
): "single" | "sidebar" | "banner_two_col" | "timeline_split" {
  if (style.layout_mode && style.layout_mode !== "template") {
    return style.layout_mode;
  }
  const tplLayout = meta.default_style?.layout_mode;
  if (tplLayout && tplLayout !== "template") {
    return tplLayout;
  }
  return meta.layout === "sidebar" ? "sidebar" : "single";
}

export function getTemplateMeta(templateId: TemplateId, pool?: TemplateMeta[]): TemplateMeta {
  const source = pool && pool.length > 0 ? pool : LOCAL_TEMPLATES;
  return source.find((t) => t.id === templateId) || source[0] || LOCAL_TEMPLATES[0];
}
