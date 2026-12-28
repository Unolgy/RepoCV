import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  Database,
  Eye,
  EyeOff,
  LayoutTemplate,
  Loader2,
  Maximize2,
  MoveHorizontal,
  Minus,
  Plus,
  Sparkles,
} from "lucide-react";
import { ResumeRenderer, type InlineEditTarget } from "../../engine/ResumeRenderer";
import { maskResumeDocument } from "../../engine/privacyMask";
import {
  PageMetricsOverlay,
  A4_HEIGHT_MM,
  A4_HEIGHT_PX,
} from "../../engine/PageMetricsOverlay";
import { isBlankResumeDocument, useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

const A4_WIDTH_PX = 793.7;

export const CanvasStage: React.FC = () => {
  const doc = useResumeStore((s) => s.document);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const templates = useWorkbenchStore((s) => s.templates);
  const canvasZoom = useWorkbenchStore((s) => s.canvasZoom);
  const setCanvasZoom = useWorkbenchStore((s) => s.setCanvasZoom);
  const selectedModuleId = useWorkbenchStore((s) => s.selectedModuleId);
  const selectedEntryId = useWorkbenchStore((s) => s.selectedEntryId);
  const focusItem = useWorkbenchStore((s) => s.focusItem);
  const metrics = useWorkbenchStore((s) => s.metrics);
  const setMetrics = useWorkbenchStore((s) => s.setMetrics);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const compressVertical = useResumeStore((s) => s.compressVertical);
  const compressHorizontal = useResumeStore((s) => s.compressHorizontal);
  const applyDensityPreset = useResumeStore((s) => s.applyDensityPreset);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const resizeInlineImage = useResumeStore((s) => s.resizeInlineImage);
  const reorderBasicsMeta = useResumeStore((s) => s.reorderBasicsMeta);
  const setBasicsMetaWidth = useResumeStore((s) => s.setBasicsMetaWidth);
  const applySampleContent = useResumeStore((s) => s.applySampleContent);
  const openVaultPicker = useWorkbenchStore((s) => s.openVaultPicker);
  const privacyMode = useWorkbenchStore((s) => s.privacyMode);
  const privacyMaskIdentity = useWorkbenchStore((s) => s.privacyMaskIdentity);
  const togglePrivacyMode = useWorkbenchStore((s) => s.togglePrivacyMode);
  const togglePrivacyMaskIdentity = useWorkbenchStore((s) => s.togglePrivacyMaskIdentity);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [autoFit, setAutoFit] = useState(true);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [breakSpacers, setBreakSpacers] = useState<Record<string, number>>({});
  const zoomRef = useRef(canvasZoom);
  zoomRef.current = canvasZoom;

  const hasDoc = Boolean(doc);
  useEffect(() => {
    if (!autoFit || !hasDoc) return;
    const el = stageRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      if (w < 120) return;
      // 210mm ≈ 793.7px (96dpi)，留 56px 呼吸边距（px-6 左右 48px + 8px 余量），保证严格居中不出现横向滚动条
      const ideal = Math.max(0.5, Math.min(1.1, (w - 56) / A4_WIDTH_PX));
      if (Math.abs(ideal - zoomRef.current) > 0.015) {
        setCanvasZoom(ideal);
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [autoFit, setCanvasZoom, hasDoc]);

  const displayDoc = useMemo(() => {
    if (!doc) return null;
    return privacyMode ? maskResumeDocument(doc, privacyMaskIdentity) : doc;
  }, [doc, privacyMode, privacyMaskIdentity]);

  const breakSignature = useMemo(() => {
    if (!displayDoc) return "";
    const s = displayDoc.style;
    const modsSig = displayDoc.modules
      .filter((m) => m.visible)
      .sort((a, b) => a.order - b.order)
      .map((m) => {
        const itemsSig = m.items
          .filter((it) => !it.hidden && it.page_break_before)
          .map((it) => it.id)
          .join(",");
        return `${m.id}:${m.page_break_before ? 1 : 0}:${itemsSig}`;
      })
      .join("|");
    return `${s.template_id}:${s.layout_mode || "template"}:${s.font_size_pt}:${s.line_height}:${s.margin_top_mm}:${s.margin_bottom_mm}:${s.section_gap_px}:${s.entry_gap_px}#${modsSig}`;
  }, [displayDoc]);

  const handleInlineEdit = (target: InlineEditTarget, value: string) => {
    if (privacyMode) return;
    updateDocument((draft) => {
      if (target.kind === "basics") {
        draft.basics[target.field] = value;
      } else if (target.kind === "module") {
        const mod = draft.modules.find((m) => m.id === target.moduleId);
        if (mod) mod[target.field] = value;
      } else if (target.kind === "entry") {
        const entry = draft.modules
          .find((m) => m.id === target.moduleId)
          ?.items.find((it) => it.id === target.entryId);
        if (entry) entry[target.field] = value;
      } else if (target.kind === "bullet") {
        const bullet = draft.modules
          .find((m) => m.id === target.moduleId)
          ?.items.find((it) => it.id === target.entryId)
          ?.bullets.find((b) => b.id === target.bulletId);
        if (bullet) bullet.text = value;
      }
    }, true);
  };

  if (!doc || !displayDoc || !activeVersion) {
    return (
      <div className="flex flex-1 items-center justify-center rc-canvas-dots text-sm text-slate-500">
        正在加载简历画布...
      </div>
    );
  }

  const targetPages = activeVersion.target_pages || 1;
  const fillColor =
    metrics.overflowMm > 0.5
      ? "text-rose-700 bg-rose-50 border-rose-200"
      : metrics.fillPercent >= 82 && metrics.fillPercent <= 98
      ? "text-emerald-700 bg-emerald-50 border-emerald-200"
      : "text-amber-700 bg-amber-50 border-amber-200";

  const handleFitWidth = () => {
    setAutoFit(true);
    const stageWidth = stageRef.current?.clientWidth || 900;
    const ideal = (stageWidth - 56) / A4_WIDTH_PX;
    setCanvasZoom(Math.max(0.5, Math.min(1.1, ideal)));
  };

  const scaledWidthPx = Math.round(A4_WIDTH_PX * canvasZoom);
  const totalUnscaledHeightPx =
    metrics.pageCount * A4_HEIGHT_PX + Math.max(0, metrics.pageCount - 1) * 44;
  const scaledHeightPx = Math.round(totalUnscaledHeightPx * canvasZoom);

  return (
    <section className="relative flex min-w-0 flex-1 flex-col rc-canvas-dots">
      {/* 紧凑画布状态与快捷压缩条（窄中栏自动换行，不出现横向滚动条） */}
      <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-slate-200/80 bg-white/85 px-3 py-1.5 backdrop-blur-sm">
        <div className="flex shrink-0 items-center gap-1.5 text-xs">
          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-700 tabular-nums">
            {metrics.pageCount} 页<span className="hidden xl:inline">（目标 {targetPages} 页）</span>
          </span>
          <span
            className={`rounded-md border px-2 py-0.5 font-medium tabular-nums ${fillColor}`}
          >
            饱满度 {metrics.fillPercent}%
          </span>
          {metrics.overflowMm > 0.5 ? (
            <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white tabular-nums">
              超出 {metrics.overflowMm}mm
            </span>
          ) : (
            <span className="hidden text-[11px] text-slate-500 2xl:inline tabular-nums">
              高度 {metrics.contentHeightMm} / {targetPages * A4_HEIGHT_MM}mm
            </span>
          )}
        </div>

        {/* 原创上下左右快捷压缩与密度档位 */}
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10.5px]">
            <ArrowDownUp className="mr-0.5 h-3 w-3 text-slate-400" />
            <button
              type="button"
              onClick={() => compressVertical(-1)}
              className="rounded px-1 text-slate-600 hover:bg-white hover:text-[#0f6eb4]"
              title="上下压缩（收紧上下边距、行距与模块间距）"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => compressVertical(1)}
              className="rounded px-1 text-slate-600 hover:bg-white hover:text-[#0f6eb4]"
              title="上下舒展（放宽上下边距、行距与模块间距）"
            >
              +
            </button>
          </div>
          <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10.5px]">
            <MoveHorizontal className="mr-0.5 h-3 w-3 text-slate-400" />
            <button
              type="button"
              onClick={() => compressHorizontal(-1)}
              className="rounded px-1 text-slate-600 hover:bg-white hover:text-[#0f6eb4]"
              title="左右压缩边距（正文更宽、减少折行）"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => compressHorizontal(1)}
              className="rounded px-1 text-slate-600 hover:bg-white hover:text-[#0f6eb4]"
              title="左右放宽边距"
            >
              +
            </button>
          </div>
          <div className="hidden items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[10.5px] sm:flex">
            {(
              [
                ["compact", "紧凑"],
                ["normal", "标准"],
                ["relaxed", "舒展"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => applyDensityPreset(k)}
                className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setActiveModal("template_gallery")}
            className="hidden items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50 hover:text-[#0f6eb4] md:inline-flex"
            title="打开模板中心"
          >
            <LayoutTemplate className="h-3 w-3" />
            换模板
          </button>
          <button
            type="button"
            data-testid="toggle-privacy-mode"
            onClick={togglePrivacyMode}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
              privacyMode
                ? "border-amber-400 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            title="一键隐私脱敏预览（不改动原数据，适合截图求评）"
          >
            {privacyMode ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {privacyMode ? "退出脱敏" : "隐私脱敏"}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setAutoFit(false);
              setCanvasZoom(canvasZoom - 0.1);
            }}
            className="rounded p-1 text-slate-600 hover:bg-slate-100"
            title="缩小画布"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-[11px] text-slate-700 tabular-nums">
            {Math.round(canvasZoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              setAutoFit(false);
              setCanvasZoom(canvasZoom + 0.1);
            }}
            className="rounded p-1 text-slate-600 hover:bg-slate-100"
            title="放大画布"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="canvas-fit-width-btn"
            onClick={handleFitWidth}
            className={`ml-1 inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
              autoFit
                ? "border-[#0f6eb4]/40 bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            title="自动适应中间画布宽度"
          >
            <Maximize2 className="h-3 w-3" />
            适宽
          </button>
        </div>
      </div>

      {/* 空白简历一键填入示例引导条 */}
      {!privacyMode && isBlankResumeDocument(doc) && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sky-200 bg-sky-50/90 px-3 py-2 text-xs text-slate-700"
          data-testid="empty-resume-sample-banner"
        >
          <span>当前是一份空白简历，可一键填入示例内容照着改，或从资料库挑选自己的经历。</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="canvas-fill-sample-btn"
              disabled={sampleLoading}
              onClick={async () => {
                setSampleLoading(true);
                try {
                  await applySampleContent();
                } finally {
                  setSampleLoading(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[#0f6eb4] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-60"
            >
              {sampleLoading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              一键填入示例内容
            </button>
            <button
              type="button"
              data-testid="canvas-pick-vault-btn"
              onClick={openVaultPicker}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <Database className="h-3 w-3 text-[#0f6eb4]" />
              从资料库挑选资料
            </button>
          </div>
        </div>
      )}

      {/* 隐私脱敏模式提示条 */}
      {privacyMode && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900"
          data-testid="privacy-banner"
        >
          <span>已开启隐私脱敏预览（原数据未改动，适合截图发群求评；关闭后恢复双击直编）</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
            <input
              type="checkbox"
              checked={privacyMaskIdentity}
              onChange={togglePrivacyMaskIdentity}
              data-testid="toggle-privacy-identity"
              className="rounded border-amber-400 text-amber-600"
            />
            同时隐去姓名 / 学校 / 公司 / 照片
          </label>
        </div>
      )}

      {/* 可滚动多页独立 A4 纸张舞台 */}
      <div
        ref={stageRef}
        className="flex-1 overflow-auto px-6 py-6 rc-scroll"
      >
        <div
          data-testid="canvas-scaled-wrapper"
          className="mx-auto"
          style={{
            width: `${scaledWidthPx}px`,
            height: `${scaledHeightPx}px`,
          }}
        >
          <div
            data-testid="canvas-scaled-inner"
            className="origin-top-left transition-transform duration-150"
            style={{
              width: "210mm",
              transform: `scale(${canvasZoom})`,
            }}
          >
          {/* 实时测高（挂载在第 1 页 DOM 上，不受裁剪影响） */}
          <PageMetricsOverlay
            pageRef={pageRef}
            targetPages={targetPages}
            pageCount={metrics.pageCount}
            breakSignature={breakSignature}
            onBreakSpacersChange={setBreakSpacers}
            onMetricsChange={setMetrics}
          />

          <div className="flex flex-col">
            {Array.from({ length: metrics.pageCount }, (_, pageIdx) => {
              const pageNum = pageIdx + 1;
              const isOverflowBreak =
                pageNum === targetPages && metrics.pageCount > targetPages;
              return (
                <React.Fragment key={pageNum}>
                  {/* 单张独立 A4 纸张卡片 */}
                  <div
                    className="relative overflow-hidden bg-white rc-paper-shadow"
                    style={{ width: "210mm", height: `${A4_HEIGHT_MM}mm` }}
                  >
                    <div
                      style={{
                        transform: `translateY(-${pageIdx * A4_HEIGHT_MM}mm)`,
                      }}
                    >
                      <ResumeRenderer
                        doc={displayDoc}
                        style={displayDoc.style}
                        templates={templates}
                        selectedModuleId={selectedModuleId}
                        selectedEntryId={selectedEntryId}
                        onSelectModule={(modId, entryId) =>
                          focusItem(modId, entryId || null)
                        }
                        pageRef={pageIdx === 0 ? pageRef : undefined}
                        minPages={metrics.pageCount}
                        breakSpacers={breakSpacers}
                        embedded
                        canvasZoom={canvasZoom}
                        onResizePhotoScale={
                          privacyMode ? undefined : (scale) => updateStyle({ photo_scale: scale })
                        }
                        onResizeInlineImage={privacyMode ? undefined : resizeInlineImage}
                        onReorderMeta={privacyMode ? undefined : reorderBasicsMeta}
                        onResizeMetaWidth={privacyMode ? undefined : setBasicsMetaWidth}
                        onInlineEdit={privacyMode ? undefined : handleInlineEdit}
                      />
                    </div>
                    {displayDoc.style.show_page_numbers && (
                      <div
                        data-testid={`canvas-page-number-${pageNum}`}
                        className="pointer-events-none absolute inset-x-0 bottom-[3.5mm] text-center text-[9px] text-slate-400 select-none"
                      >
                        {pageNum} / {metrics.pageCount}
                      </div>
                    )}
                  </div>

                  {/* 页间独立分隔带（仅在 2 页及以上时显示） */}
                  {pageNum < metrics.pageCount && (
                    <div className="flex h-[44px] items-center justify-center gap-3 px-4 select-none">
                      <div
                        className={`h-px flex-1 border-t border-dashed ${
                          isOverflowBreak ? "border-rose-400" : "border-slate-300"
                        }`}
                      />
                      <span
                        className={`rounded-full px-3 py-0.5 text-[11px] font-medium shadow-xs ${
                          isOverflowBreak
                            ? "bg-rose-600 text-white"
                            : "border border-slate-200 bg-white text-slate-500"
                        }`}
                      >
                        {isOverflowBreak
                          ? `第 ${pageNum} 页结束 · 已溢出至第 ${pageNum + 1} 页（超出 ${metrics.overflowMm}mm）`
                          : `第 ${pageNum} 页 / 共 ${metrics.pageCount} 页`}
                      </span>
                      <div
                        className={`h-px flex-1 border-t border-dashed ${
                          isOverflowBreak ? "border-rose-400" : "border-slate-300"
                        }`}
                      />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
          </div>
        </div>
      </div>
    </section>
  );
};
