import React, { useState } from "react";
import { Check, Languages, Loader2, RotateCcw } from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { getTemplateMeta, LOCAL_TEMPLATES, resolveEffectiveLayout } from "../../engine/templateLoader";
import { LEVEL_MARKER_OPTIONS, normalizeLevelMarkers } from "../../engine/bulletMarkers";
import type { BulletMarker } from "../../types/resume";

const SKIN_SWATCHES = [
  "#111827", "#334155", "#475569", "#1e3a5f", "#0f4c5c", "#0f6eb4",
  "#2589d6", "#1d4ed8", "#0284c7", "#0d7a72", "#0f8a5f", "#047857",
  "#4d7c0f", "#16a34a", "#e05a47", "#dc2626", "#be123c", "#db2777",
  "#ea580c", "#b45309", "#854d0e", "#7c3aed", "#4f46e5", "#6d28d9",
];

interface StylePopoverProps {
  onClose: () => void;
}

export const StylePopover: React.FC<StylePopoverProps> = ({ onClose }) => {
  const doc = useResumeStore((s) => s.document);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const selectVersion = useResumeStore((s) => s.selectVersion);
  const flushSave = useResumeStore((s) => s.flushSave);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const toggleHeaderLanguage = useResumeStore((s) => s.toggleHeaderLanguage);
  const templates = useWorkbenchStore((s) => s.templates);
  const [translating, setTranslating] = useState<"en" | "zh" | null>(null);

  const runTranslate = async (lang: "en" | "zh") => {
    if (!activeVersion || translating) return;
    setTranslating(lang);
    try {
      await flushSave();
      const res = await api.translateResume(activeVersion.id, {
        target_lang: lang,
        create_new_version: true,
      });
      const list = await api.listResumes();
      useResumeStore.setState({ versions: list });
      await selectVersion(res.resume_id);
      onClose();
    } finally {
      setTranslating(null);
    }
  };

  if (!doc) return null;
  const tplList = templates.length > 0 ? templates : LOCAL_TEMPLATES;
  const activeMeta = getTemplateMeta(doc.style.template_id, tplList);
  const effectiveLayout = resolveEffectiveLayout(doc.style, activeMeta);
  const levelMarkers = normalizeLevelMarkers(doc.style.bullet_level_markers);

  return (
    <div className="max-h-[82vh] w-[340px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xl rc-scroll">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">版面样式</h3>
        <button
          type="button"
          onClick={() => updateStyle(activeMeta.default_style)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          恢复默认
        </button>
      </div>

      {/* 24 色推荐皮肤 */}
      <div className="mb-3.5">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-medium text-slate-500">主题皮肤色</span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-slate-600">{doc.style.accent_color}</span>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10.5px] text-slate-600 hover:bg-slate-50">
              自定义
              <input
                type="color"
                value={doc.style.accent_color}
                onChange={(e) => updateStyle({ accent_color: e.target.value }, false)}
                className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {SKIN_SWATCHES.map((color) => {
            const active = doc.style.accent_color.toLowerCase() === color.toLowerCase();
            return (
              <button
                key={color}
                type="button"
                onClick={() => updateStyle({ accent_color: color })}
                className={`flex h-6 w-full items-center justify-center rounded-md border transition ${
                  active ? "border-slate-900 ring-2 ring-slate-900/20" : "border-white/70 hover:scale-105"
                }`}
                style={{ backgroundColor: color }}
                title={color}
              >
                {active && <Check className="h-3 w-3 text-white drop-shadow" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 排版参数滑块 */}
      <div className="space-y-2.5 border-t border-slate-100 pt-3">
        {/* 版面结构骨架（与颜色/模板解耦，可任意组合） */}
        <div className="space-y-1 text-[11px]">
          <span className="font-medium text-slate-600">版面结构</span>
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                ["template", "默认"],
                ["single", "单栏"],
                ["sidebar", "左双栏"],
                ["banner_two_col", "顶+双"],
                ["timeline_split", "时间轴"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                data-testid={`layout-mode-${k}`}
                onClick={() => updateStyle({ layout_mode: k })}
                className={`rounded py-1 text-[10.5px] transition ${
                  (doc.style.layout_mode || "template") === k
                    ? "bg-[#0f6eb4] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {(effectiveLayout === "sidebar" || effectiveLayout === "banner_two_col") && (
            <div className="flex items-center justify-between pt-1 text-[10.5px]">
              <span className="text-slate-500">左栏占比</span>
              <div className="flex gap-1">
                {[28, 32, 36].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => updateStyle({ sidebar_width_pct: pct })}
                    className={`rounded px-2 py-0.5 tabular-nums ${
                      (doc.style.sidebar_width_pct ?? 32) === pct
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 字体风格 */}
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-600">字体风格</span>
          <div className="flex gap-1">
            {(
              [
                ["sans", "黑体"],
                ["serif", "宋体"],
                ["kaiti", "楷体"],
                ["mono_accent", "极客"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => updateStyle({ font_family: k })}
                className={`rounded px-2 py-0.5 text-[10.5px] ${
                  (doc.style.font_family || "sans") === k
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* 全局 1/2/3 级要点符号预设 */}
        <div className="space-y-1 text-[11px]">
          <span className="font-medium text-slate-600">要点层级符号</span>
          <div className="grid grid-cols-3 gap-1.5">
            {([0, 1, 2] as const).map((lvl) => (
              <label key={lvl} className="block space-y-0.5">
                <span className="block text-[9.5px] text-slate-400">
                  {lvl === 0 ? "一级" : lvl === 1 ? "二级" : "三级"}
                </span>
                <select
                  aria-label={`第${lvl + 1}级要点符号`}
                  data-testid={`level-marker-select-${lvl}`}
                  value={levelMarkers[lvl]}
                  onChange={(e) => {
                    const next = [...levelMarkers] as BulletMarker[];
                    next[lvl] = e.target.value as BulletMarker;
                    updateStyle({ bullet_level_markers: next });
                  }}
                  className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10.5px] text-slate-700 outline-none focus:border-[#0f6eb4]"
                >
                  {LEVEL_MARKER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>

        {/* 标题样式 */}
        <div className="space-y-1 text-[11px]">
          <span className="text-slate-600">标题样式</span>
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                ["template", "默认"],
                ["bar", "通栏"],
                ["left_bar", "竖条"],
                ["underline", "下划线"],
                ["pill", "胶囊"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => updateStyle({ header_style: k })}
                className={`rounded py-1 text-[10.5px] ${
                  (doc.style.header_style || "template") === k
                    ? "bg-[#0f6eb4] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* 排版开关：页脚页码 */}
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-600">页脚页码</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10.5px] text-slate-700">
            <input
              type="checkbox"
              data-testid="toggle-show-page-numbers"
              checked={Boolean(doc.style.show_page_numbers)}
              onChange={(e) => updateStyle({ show_page_numbers: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0f6eb4]"
            />
            <span>底部居中显示 1 / N</span>
          </label>
        </div>

        {/* 模块标题语言 */}
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-600">标题语言</span>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => toggleHeaderLanguage("zh")}
              className="rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-700 hover:bg-slate-50"
            >
              中文标题
            </button>
            <button
              type="button"
              onClick={() => toggleHeaderLanguage("en")}
              className="rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-700 hover:bg-slate-50"
            >
              English
            </button>
          </div>
        </div>

        {/* 一键整份翻译为双语新版本 */}
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1 text-slate-600">
            <Languages className="h-3 w-3 text-[#0f6eb4]" />
            整份翻译
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              disabled={translating !== null}
              onClick={() => void runTranslate("en")}
              className="inline-flex items-center gap-1 rounded border border-[#0f6eb4]/35 bg-sky-50 px-2 py-0.5 text-[10.5px] font-medium text-[#0f6eb4] hover:bg-sky-100 disabled:opacity-50"
            >
              {translating === "en" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
              派生英文版
            </button>
            <button
              type="button"
              disabled={translating !== null}
              onClick={() => void runTranslate("zh")}
              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {translating === "zh" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
              派生中文版
            </button>
          </div>
        </div>

        <SliderRow
          label="正文字号"
          value={doc.style.font_size_pt}
          min={8.2}
          max={11.0}
          step={0.1}
          unit="pt"
          onChange={(v) => updateStyle({ font_size_pt: v }, false)}
          onReset={() => updateStyle({ font_size_pt: activeMeta.default_style.font_size_pt })}
        />
        <SliderRow
          label="行高"
          value={doc.style.line_height}
          min={1.2}
          max={1.7}
          step={0.02}
          unit=""
          onChange={(v) => updateStyle({ line_height: v }, false)}
          onReset={() => updateStyle({ line_height: activeMeta.default_style.line_height })}
        />
        <SliderRow
          label="上边距"
          value={doc.style.margin_top_mm}
          min={7.5}
          max={22.0}
          step={0.5}
          unit="mm"
          onChange={(v) => updateStyle({ margin_top_mm: v }, false)}
          onReset={() => updateStyle({ margin_top_mm: activeMeta.default_style.margin_top_mm })}
        />
        <SliderRow
          label="下边距"
          value={doc.style.margin_bottom_mm}
          min={7.5}
          max={22.0}
          step={0.5}
          unit="mm"
          onChange={(v) => updateStyle({ margin_bottom_mm: v }, false)}
          onReset={() => updateStyle({ margin_bottom_mm: activeMeta.default_style.margin_bottom_mm })}
        />
        <SliderRow
          label="左右边距"
          value={doc.style.margin_x_mm}
          min={9.0}
          max={22.0}
          step={0.5}
          unit="mm"
          onChange={(v) => updateStyle({ margin_x_mm: v }, false)}
          onReset={() => updateStyle({ margin_x_mm: activeMeta.default_style.margin_x_mm })}
        />
        <SliderRow
          label="模块间距"
          value={doc.style.section_gap_px}
          min={4}
          max={18}
          step={0.5}
          unit="px"
          onChange={(v) => updateStyle({ section_gap_px: v }, false)}
          onReset={() => updateStyle({ section_gap_px: activeMeta.default_style.section_gap_px })}
        />
        <SliderRow
          label="条目间距"
          value={doc.style.entry_gap_px}
          min={3}
          max={16}
          step={0.5}
          unit="px"
          onChange={(v) => updateStyle({ entry_gap_px: v }, false)}
          onReset={() => updateStyle({ entry_gap_px: activeMeta.default_style.entry_gap_px })}
        />
      </div>

      <div className="mt-3.5 flex justify-end border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          完成
        </button>
      </div>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  onReset?: () => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  onReset,
}) => (
  <div>
    <div className="mb-1 flex items-center justify-between text-[11px]">
      <span className="text-slate-600">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-slate-800">
          {Number.isInteger(step) ? value : value.toFixed(step < 0.1 ? 2 : 1)}
          {unit}
        </span>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="rounded border border-slate-200 px-1.5 py-0.2 text-[9.5px] text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            重置
          </button>
        )}
      </div>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#0f6eb4]"
    />
  </div>
);
