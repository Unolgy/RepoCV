import React, { useEffect, useRef, useState } from "react";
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

const LEGACY_CUSTOM_TPL_STORAGE_KEY = "repocv_custom_templates_v1";

function readLegacyCustomTemplates(): CustomSavedTemplate[] {
  try {
    const raw = localStorage.getItem(LEGACY_CUSTOM_TPL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 真实字体与中文标题结构的等比微缩简历卡片预览。 */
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
  const isSerif = tpl.default_style?.font_family === "serif";
  const fontClass = isSerif ? "font-serif" : "font-sans";

  if (isSidebar) {
    return (
      <div className={`flex h-40 w-full overflow-hidden rounded-lg border border-slate-200 bg-white text-[5.5px] leading-[1.35] ${fontClass}`}>
        <div className="flex w-[36%] flex-col gap-1.5 p-2 text-white" style={{ backgroundColor: c }}>
          <div className="mx-auto flex h-6 w-6 items-center justify-center rounded-full border border-white/60 bg-white/20 text-[6px] font-bold">
            照
          </div>
          <div className="text-center">
            <div className="text-[7px] font-bold tracking-wide">林知远</div>
            <div className="text-[4.8px] text-white/80">AI 应用工程师</div>
          </div>
          <div className="space-y-0.5 border-t border-white/25 pt-1 text-[4.5px] text-white/85">
            <div>138-0000-0000</div>
            <div className="truncate">dev@example.com</div>
            <div>上海 / 杭州</div>
          </div>
          <div className="space-y-0.5 border-t border-white/25 pt-1">
            <div className="font-semibold text-white">核心技能</div>
            <div className="text-[4.5px] text-white/80">Python · Go · React</div>
            <div className="text-[4.5px] text-white/80">FastAPI · Redis</div>
          </div>
        </div>
        <div className="flex-1 space-y-2 p-2.5 text-slate-700">
          <div className="space-y-0.5">
            <div className="border-b pb-0.5 text-[6px] font-bold" style={{ borderColor: c, color: c }}>
              教育背景
            </div>
            <div className="flex justify-between font-semibold text-slate-900">
              <span>哈佛大学</span>
              <span className="text-slate-400">2022–2026</span>
            </div>
            <div className="text-[4.8px] text-slate-500">计算机科学 · GPA 3.7</div>
          </div>
          <div className="space-y-0.5">
            <div className="border-b pb-0.5 text-[6px] font-bold" style={{ borderColor: c, color: c }}>
              项目经历
            </div>
            <div className="font-semibold text-slate-900">分布式日志检索平台</div>
            <div className="text-[4.6px] text-slate-500">• 引入物化视图降低 P95 延迟</div>
            <div className="text-[4.6px] text-slate-500">• 支撑日均亿级写入稳定运行</div>
          </div>
          <div className="space-y-0.5">
            <div className="border-b pb-0.5 text-[6px] font-bold" style={{ borderColor: c, color: c }}>
              实习经历
            </div>
            <div className="font-semibold text-slate-900">星云科技 · 后端实习</div>
            <div className="text-[4.6px] text-slate-500">• 异步导出改造省 54% 内存</div>
          </div>
        </div>
      </div>
    );
  }

  const renderSectionTitle = (label: string) => {
    if (isClassicBlue) {
      return (
        <div className="flex overflow-hidden rounded-[1.5px]" style={{ backgroundColor: `${c}1f` }}>
          <span className="px-1.5 py-[1px] text-[5.8px] font-bold text-white" style={{ backgroundColor: c }}>
            {label}
          </span>
        </div>
      );
    }
    if (isBanner) {
      return (
        <div className="flex items-center gap-1">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-[5.8px] font-bold" style={{ color: c }}>
            {label}
          </span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
      );
    }
    if (tpl.id === "slate-icon-bar") {
      return (
        <div className="flex items-center gap-1 border-b pb-0.5" style={{ borderColor: c }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c }} />
          <span className="text-[5.8px] font-bold text-slate-900">{label}</span>
        </div>
      );
    }
    if (tpl.id === "navy-classic-photo") {
      return (
        <div className="border-b-2 pb-0.5 text-[5.8px] font-bold" style={{ borderColor: c, color: c }}>
          {label}
        </div>
      );
    }
    return (
      <div className="border-b pb-0.5 text-[5.8px] font-bold" style={{ borderColor: c, color: isMinimal ? "#111827" : c }}>
        {label}
      </div>
    );
  };

  return (
    <div className={`flex h-40 w-full flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-[5.5px] leading-[1.35] text-slate-700 ${fontClass}`}>
      {/* Header */}
      <div
        className={`flex items-center justify-between px-3 py-2 ${
          isBanner ? "border-b border-slate-200 bg-[#f4f7fb]" : ""
        } ${isMinimal ? "flex-col justify-center border-b border-slate-300 text-center" : ""}`}
      >
        <div className={isMinimal ? "space-y-0.5" : "min-w-0 flex-1 space-y-0.5"}>
          <div className="text-[9px] font-bold tracking-tight text-slate-900">林知远</div>
          <div className="text-[5.2px] font-medium" style={{ color: isMinimal ? "#475569" : c }}>
            后端与全栈 / AI 应用工程师
          </div>
          <div className="text-[4.5px] text-slate-400">
            138-0000-0000 · dev@example.com · 杭州
          </div>
        </div>
        {!isMinimal && !isTimeline && (
          <div
            className={`flex shrink-0 items-center justify-center border border-slate-200 bg-slate-50 text-[5px] text-slate-400 ${
              isBanner ? "h-8 w-8 rounded-full" : "h-9 w-7 rounded-[2px]"
            }`}
          >
            证件照
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 space-y-1.5 px-3 py-2">
        {isBannerTwoCol ? (
          <div className="grid h-full grid-cols-[36%_1fr] gap-2">
            <div className="space-y-1.5 border-r border-slate-200 pr-2">
              {renderSectionTitle("专业技能")}
              <div className="text-[4.6px] text-slate-600">Python / Go / TS</div>
              <div className="text-[4.6px] text-slate-600">FastAPI / Redis</div>
              {renderSectionTitle("教育背景")}
              <div className="font-semibold text-slate-900">哈佛大学</div>
              <div className="text-[4.5px] text-slate-500">计算机科学</div>
            </div>
            <div className="space-y-1.5">
              {renderSectionTitle("项目经历")}
              <div className="font-semibold text-slate-900">实时日志检索平台</div>
              <div className="text-[4.6px] text-slate-500">• 查询延迟从 3.4s 降至 280ms</div>
              {renderSectionTitle("实习经历")}
              <div className="font-semibold text-slate-900">星云科技 · 研发实习</div>
              <div className="text-[4.6px] text-slate-500">• 分片导出降内存峰值 54%</div>
            </div>
          </div>
        ) : isTimeline ? (
          <div className="space-y-1.5">
            {[
              ["教育", "哈佛大学 · 计算机科学", "GPA 3.7 · 核心课程全优"],
              ["实习", "星云科技 · 后端开发", "异步导出改造降内存 54%"],
              ["项目", "日志检索与监控平台", "物化视图优化查询延迟"],
            ].map(([lbl, title, sub]) => (
              <div key={lbl} className="grid grid-cols-[20px_1fr] items-start gap-1.5">
                <div className="pt-0.5 text-right text-[5px] font-bold" style={{ color: c }}>
                  {lbl}
                </div>
                <div className="border-l pl-1.5" style={{ borderColor: `${c}66` }}>
                  <div className="font-semibold text-slate-900">{title}</div>
                  <div className="text-[4.5px] text-slate-500">{sub}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="space-y-0.5">
              {renderSectionTitle("教育背景")}
              <div className="flex justify-between font-semibold text-slate-900">
                <span>哈佛大学 · 计算机科学</span>
                <span className="text-[4.5px] font-normal text-slate-400">2022–2026</span>
              </div>
              <div className="text-[4.6px] text-slate-500">GPA 3.69 / 4.0（前 12%）</div>
            </div>
            <div className="space-y-0.5">
              {renderSectionTitle("项目经历")}
              <div className="flex justify-between font-semibold text-slate-900">
                <span>分布式日志检索平台</span>
                <span className="text-[4.5px] font-normal text-slate-400">2025.02–05</span>
              </div>
              <div className="border-l-2 border-slate-200 pl-1.5 text-[4.6px] text-slate-500">
                <div>• 引入物化视图将查询 P95 延迟降至 280ms</div>
                <div>• 分片异步流式导出降低内存峰值 54%</div>
              </div>
            </div>
          </>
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
  const [customList, setCustomList] = useState<CustomSavedTemplate[]>([]);

  const [dragging, setDragging] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [result, setResult] = useState<TemplateRecognizeResponse | null>(null);
  const [saveName, setSaveName] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [lastFile, setLastFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const syncCustomTemplates = async () => {
      try {
        const legacy = readLegacyCustomTemplates();
        if (legacy.length > 0) {
          for (const item of legacy) {
            try {
              await api.saveCustomTemplate({
                name: item.name,
                style_config: item.style_config,
              });
            } catch {
              // skip invalid legacy item
            }
          }
          try {
            localStorage.removeItem(LEGACY_CUSTOM_TPL_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
        const rows = await api.listCustomTemplates();
        if (!cancelled) setCustomList(rows);
      } catch {
        // Fallback if backend is unreachable
        if (!cancelled) setCustomList(readLegacyCustomTemplates());
      }
    };
    void syncCustomTemplates();
    return () => {
      cancelled = true;
    };
  }, []);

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

  const handleSaveRecognized = async () => {
    if (!result) return;
    try {
      const saved = await api.saveCustomTemplate({
        name: saveName.trim() || `自定义 · ${result.matched_template_name}`,
        style_config: result.style_config,
      });
      setCustomList((prev) => [saved, ...prev]);
      setSavedMsg("已保存到「我的模板」（已入库备份）");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "保存模板失败");
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      await api.deleteCustomTemplate(id);
      setCustomList((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "删除模板失败");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="template-gallery-modal"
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
                          onClick={() => void handleDeleteCustom(item.id)}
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
                      onClick={() => void handleSaveRecognized()}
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
