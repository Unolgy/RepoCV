import React, { useRef, useState } from "react";
import {
  Check,
  LayoutTemplate,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { LOCAL_TEMPLATES } from "../../engine/templateLoader";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  CustomSavedTemplate,
  TemplateMeta,
  TemplateRecognizeResponse,
} from "../../types/template";

const CUSTOM_TPL_STORAGE_KEY = "repocv_custom_templates_v1";

function loadCustomTemplates(): CustomSavedTemplate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TPL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomTemplates(list: CustomSavedTemplate[]): void {
  try {
    localStorage.setItem(CUSTOM_TPL_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

/** 纯 CSS 绘制的微型骨架预览图，直观区分 10 套模板结构。 */
const TemplateMiniPreview: React.FC<{ tpl: TemplateMeta }> = ({ tpl }) => {
  const c = tpl.default_accent;
  const isSidebar =
    tpl.layout === "sidebar" || tpl.default_style?.layout_mode === "sidebar";
  const isTimeline =
    tpl.default_style?.layout_mode === "timeline_split" || tpl.id === "coral-timeline";
  const isBannerTwoCol = tpl.default_style?.layout_mode === "banner_two_col";
  const isBanner = tpl.id === "sky-banner" || isBannerTwoCol;
  const isClassicBlue = tpl.id === "classic-blue";
  const isMinimal = tpl.id === "minimal-ats" || tpl.id === "academic-latex";

  if (isSidebar) {
    return (
      <div className="flex h-36 w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="w-[34%] p-2 flex flex-col gap-1.5" style={{ backgroundColor: c }}>
          <div className="mx-auto h-6 w-6 rounded-full bg-white/30" />
          <div className="mx-auto h-1.5 w-10 rounded bg-white/80" />
          <div className="mt-1 space-y-1">
            <div className="h-1 w-full rounded bg-white/40" />
            <div className="h-1 w-4/5 rounded bg-white/40" />
            <div className="h-1 w-3/5 rounded bg-white/40" />
          </div>
          <div className="mt-2 space-y-1">
            <div className="h-1 w-3/4 rounded bg-white/60" />
            <div className="h-1 w-full rounded bg-white/35" />
          </div>
        </div>
        <div className="flex-1 p-2.5 space-y-2">
          <div className="space-y-1">
            <div className="h-1.5 w-12 rounded" style={{ backgroundColor: c }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
          <div className="space-y-1">
            <div className="h-1.5 w-12 rounded" style={{ backgroundColor: c }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-3/4 rounded bg-slate-200" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-36 w-full flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
      {/* Header 骨架 */}
      <div
        className={`flex items-center justify-between px-3 py-2.5 ${
          isBanner ? "bg-[#f4f7fb] border-b border-slate-200" : ""
        } ${isMinimal ? "justify-center text-center border-b border-slate-300" : ""}`}
      >
        <div className={`space-y-1 ${isMinimal ? "flex flex-col items-center" : "flex-1"}`}>
          <div className="h-2.5 w-14 rounded-sm bg-slate-800" />
          <div className="h-1.5 w-20 rounded-sm" style={{ backgroundColor: c, opacity: 0.75 }} />
          <div className="h-1 w-24 rounded-sm bg-slate-200" />
        </div>
        {!isMinimal && !isTimeline && (
          <div
            className={`shrink-0 border border-slate-200 bg-slate-100 ${
              isBanner ? "h-8 w-8 rounded-full" : "h-9 w-7 rounded-[2px]"
            }`}
          />
        )}
      </div>

      {/* Body 骨架 */}
      <div className="flex-1 space-y-2 px-3 py-2">
        {isBannerTwoCol ? (
          <div className="grid h-full grid-cols-[34%_1fr] gap-2">
            <div className="space-y-1.5 border-r border-slate-200 pr-2">
              <div className="h-1.5 w-8 rounded-sm" style={{ backgroundColor: c }} />
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-4/5 rounded bg-slate-200" />
              <div className="mt-1.5 h-1.5 w-8 rounded-sm" style={{ backgroundColor: c }} />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
            <div className="space-y-1.5">
              <div className="h-1.5 w-10 rounded-sm" style={{ backgroundColor: c }} />
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-5/6 rounded bg-slate-200" />
              <div className="mt-1 h-1.5 w-10 rounded-sm" style={{ backgroundColor: c }} />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
          </div>
        ) : isTimeline ? (
          [0, 1, 2].map((i) => (
            <div key={i} className="grid grid-cols-[24px_1fr] gap-2 items-start">
              <div className="pt-0.5 space-y-0.5 flex flex-col items-end">
                <div className="h-1.5 w-5 rounded-sm" style={{ backgroundColor: c }} />
                <div className="h-0.5 w-3" style={{ backgroundColor: c }} />
              </div>
              <div className="border-l border-slate-200 pl-2 space-y-1">
                <div className="h-1 w-full rounded bg-slate-200" />
                <div className="h-1 w-4/5 rounded bg-slate-200" />
              </div>
            </div>
          ))
        ) : (
          [0, 1].map((i) => (
            <div key={i} className="space-y-1">
              {isClassicBlue ? (
                <div className="flex items-center rounded-[2px] overflow-hidden" style={{ backgroundColor: `${c}1f` }}>
                  <div className="h-2.5 w-10" style={{ backgroundColor: c }} />
                </div>
              ) : isBanner ? (
                <div className="flex items-center gap-1.5">
                  <div className="h-px flex-1 bg-slate-200" />
                  <div className="h-1.5 w-8 rounded-sm" style={{ backgroundColor: c }} />
                  <div className="h-px flex-1 bg-slate-200" />
                </div>
              ) : (
                <div className="flex items-center gap-1 border-b pb-0.5" style={{ borderColor: c }}>
                  {tpl.id === "slate-icon-bar" && (
                    <div className="h-2 w-2 rounded-full" style={{ backgroundColor: c }} />
                  )}
                  <div className="h-1.5 w-10 rounded-sm" style={{ backgroundColor: c }} />
                </div>
              )}
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-11/12 rounded bg-slate-200" />
              <div className="h-1 w-3/4 rounded bg-slate-200" />
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const TemplateGalleryModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const doc = useResumeStore((s) => s.document);
  const switchTemplate = useResumeStore((s) => s.switchTemplate);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const templates = useWorkbenchStore((s) => s.templates);

  const tplList = templates.length > 0 ? templates : LOCAL_TEMPLATES;
  const [tab, setTab] = useState<"builtin" | "recognize">("builtin");
  const [customList, setCustomList] = useState<CustomSavedTemplate[]>(() => loadCustomTemplates());

  const [dragging, setDragging] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [result, setResult] = useState<TemplateRecognizeResponse | null>(null);
  const [saveName, setSaveName] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [lastFile, setLastFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!doc) return null;

  const handleFile = async (file: File, forceRefresh = false) => {
    setLastFile(file);
    setRecognizing(true);
    setErrMsg("");
    setSavedMsg("");
    setResult(null);
    try {
      const res = await api.recognizeTemplateStyle(file, forceRefresh);
      setResult(res);
      setSaveName(`识别风格 · ${res.matched_template_name}`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "识别模板失败");
    } finally {
      setRecognizing(false);
    }
  };

  const handleApplyRecognized = () => {
    if (!result) return;
    switchTemplate(result.matched_template_id, result.style_config);
    updateStyle(result.style_config, true);
    onClose();
  };

  const handleSaveRecognized = () => {
    if (!result) return;
    const item: CustomSavedTemplate = {
      id: `ctpl_${Date.now().toString(36)}`,
      name: saveName.trim() || `自定义 · ${result.matched_template_name}`,
      style_config: result.style_config,
      created_at: new Date().toISOString(),
    };
    const next = [item, ...customList];
    setCustomList(next);
    saveCustomTemplates(next);
    setSavedMsg("已保存到「我的模板」");
  };

  const handleDeleteCustom = (id: string) => {
    const next = customList.filter((x) => x.id !== id);
    setCustomList(next);
    saveCustomTemplates(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">模板中心</h2>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab("builtin")}
              className={`rounded-md px-3 py-1 font-medium transition ${
                tab === "builtin" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              内置模板（{tplList.length} 套）
            </button>
            <button
              type="button"
              onClick={() => setTab("recognize")}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium transition ${
                tab === "recognize" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#0f6eb4]" />
              上传 PDF / 图片识别模板
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 rc-scroll">
          {tab === "builtin" ? (
            <>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
                {tplList.map((tpl) => {
                  const active = tpl.id === doc.style.template_id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        switchTemplate(tpl.id, tpl.default_style);
                        onClose();
                      }}
                      className={`group flex flex-col rounded-xl border p-2.5 text-left transition ${
                        active
                          ? "border-[#0f6eb4] bg-sky-50/50 ring-1 ring-[#0f6eb4]/30"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-md"
                      }`}
                    >
                      <div className="relative w-full">
                        <TemplateMiniPreview tpl={tpl} />
                        {active && (
                          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#0f6eb4] text-white shadow">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: tpl.default_accent }}
                        />
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {tpl.name}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-slate-500">
                        {tpl.tagline}
                      </p>
                    </button>
                  );
                })}
              </div>

              {customList.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <div className="text-xs font-semibold text-slate-800">
                    我的自定义模板（{customList.length}）
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {customList.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            switchTemplate(item.style_config.template_id, item.style_config);
                            updateStyle(item.style_config, true);
                            onClose();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-slate-200"
                            style={{ backgroundColor: item.style_config.accent_color }}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-slate-900">
                              {item.name}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              点击应用此风格
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustom(item.id)}
                          className="ml-2 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="删除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFile(f);
                }}
                onClick={() => fileRef.current?.click()}
                className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
                  dragging
                    ? "border-[#0f6eb4] bg-sky-50"
                    : "border-slate-300 bg-slate-50/70 hover:border-[#0f6eb4]/60"
                }`}
              >
                {recognizing ? (
                  <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#0f6eb4]" />
                ) : (
                  <Upload className="mx-auto h-7 w-7 text-[#0f6eb4]" />
                )}
                <div className="mt-2.5 text-sm font-semibold text-slate-800">
                  {recognizing
                    ? "正在识别版式与配色..."
                    : "拖拽或点击上传你喜欢的简历 PDF / 图片"}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  自动分析版式结构、主色调、字体与照片位置，仅复用排版风格，不会读取或替换你的个人内容。
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                    e.target.value = "";
                  }}
                />
              </div>

              {errMsg && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {errMsg}
                </div>
              )}

              {result && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-6 w-6 rounded-full ring-2 ring-slate-200"
                        style={{ backgroundColor: result.extracted_accent_color }}
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <span>{result.preview_summary}</span>
                          {result.cached && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                              已命中缓存
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          版式：{result.style_config.layout_mode || "single"} · 字体：{result.style_config.font_family} · 照片：
                          {result.style_config.show_photo ? "开启" : "关闭"}（
                          {result.style_config.photo_shape}）
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {lastFile && (
                        <button
                          type="button"
                          disabled={recognizing}
                          onClick={() => void handleFile(lastFile, true)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                        >
                          强制重新识别
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleApplyRecognized}
                        className="rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
                      >
                        一键应用到当前简历
                      </button>
                    </div>
                  </div>

                  {result.detected_features.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {result.detected_features.map((feat, i) => (
                        <span
                          key={i}
                          className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-600"
                        >
                          {feat}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <input
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      placeholder="输入模板名称"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveRecognized}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      保存到我的模板
                    </button>
                    {savedMsg && <span className="text-xs text-emerald-600">{savedMsg}</span>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
