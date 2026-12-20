import React, { useRef } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { ResumeRenderer } from "../../engine/ResumeRenderer";
import { PageMetricsOverlay, A4_HEIGHT_MM } from "../../engine/PageMetricsOverlay";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export const CanvasStage: React.FC = () => {
  const doc = useResumeStore((s) => s.document);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const templates = useWorkbenchStore((s) => s.templates);
  const canvasZoom = useWorkbenchStore((s) => s.canvasZoom);
  const setCanvasZoom = useWorkbenchStore((s) => s.setCanvasZoom);
  const selectedModuleId = useWorkbenchStore((s) => s.selectedModuleId);
  const focusItem = useWorkbenchStore((s) => s.focusItem);
  const metrics = useWorkbenchStore((s) => s.metrics);
  const setMetrics = useWorkbenchStore((s) => s.setMetrics);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  if (!doc || !activeVersion) {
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
    const stageWidth = stageRef.current?.clientWidth || 900;
    // 210mm ≈ 793.7px (at 96dpi)
    const ideal = (stageWidth - 64) / 794;
    setCanvasZoom(Math.max(0.55, Math.min(1.15, ideal)));
  };

  return (
    <section className="relative flex min-w-0 flex-1 flex-col rc-canvas-dots">
      {/* 紧凑画布状态条 */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 overflow-x-auto whitespace-nowrap border-b border-slate-200/80 bg-white/85 px-3 backdrop-blur-sm">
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
              实测高度 {metrics.contentHeightMm}mm / {targetPages * A4_HEIGHT_MM}mm
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setCanvasZoom(canvasZoom - 0.1)}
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
            onClick={() => setCanvasZoom(canvasZoom + 0.1)}
            className="rounded p-1 text-slate-600 hover:bg-slate-100"
            title="放大画布"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            className="ml-1 inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
            title="自适应宽度"
          >
            <Maximize2 className="h-3 w-3" />
            适宽
          </button>
        </div>
      </div>

      {/* 可滚动 1:1 A4 纸张舞台 */}
      <div
        ref={stageRef}
        className="flex-1 overflow-auto px-6 py-6 rc-scroll"
      >
        <div
          className="mx-auto origin-top transition-transform duration-150"
          style={{
            width: "210mm",
            transform: `scale(${canvasZoom})`,
            marginBottom: `${Math.max(0, (metrics.contentHeightPx * (canvasZoom - 1)) + 32)}px`,
          }}
        >
          <div className="relative">
            <ResumeRenderer
              doc={doc}
              style={doc.style}
              templates={templates}
              selectedModuleId={selectedModuleId}
              onSelectModule={(modId, entryId) => focusItem(modId, entryId || null)}
              pageRef={pageRef}
            />
            <PageMetricsOverlay
              pageRef={pageRef}
              targetPages={targetPages}
              pageCount={metrics.pageCount}
              onMetricsChange={setMetrics}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
