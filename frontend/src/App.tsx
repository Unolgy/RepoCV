import React, { useEffect, useState } from "react";
import { api } from "./api/client";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { TopBar } from "./components/layout/TopBar";
import { LeftSidebar } from "./components/editor/LeftSidebar";
import { CanvasStage } from "./components/preview/CanvasStage";
import { RightDiagnosticPanel } from "./components/copilot/RightDiagnosticPanel";
import { WorkbenchModals } from "./components/modals/Modals";
import { LOCAL_TEMPLATES } from "./engine/templateLoader";
import { useResumeStore } from "./store/useResumeStore";
import { useVaultStore } from "./store/useVaultStore";
import {
  DEFAULT_LEFT_WIDTH,
  DEFAULT_RIGHT_WIDTH,
  useWorkbenchStore,
} from "./store/useWorkbenchStore";

export const App: React.FC = () => {
  const loadInitial = useResumeStore((s) => s.loadInitial);
  const saveStatus = useResumeStore((s) => s.saveStatus);
  const saveError = useResumeStore((s) => s.saveError);
  const flushSave = useResumeStore((s) => s.flushSave);
  const undo = useResumeStore((s) => s.undo);
  const redo = useResumeStore((s) => s.redo);
  const loadVault = useVaultStore((s) => s.loadVault);
  const setTemplates = useWorkbenchStore((s) => s.setTemplates);
  const leftPanelOpen = useWorkbenchStore((s) => s.leftPanelOpen);
  const rightPanelOpen = useWorkbenchStore((s) => s.rightPanelOpen);
  const leftWidth = useWorkbenchStore((s) => s.leftWidth);
  const rightWidth = useWorkbenchStore((s) => s.rightWidth);
  const setLeftWidth = useWorkbenchStore((s) => s.setLeftWidth);
  const setRightWidth = useWorkbenchStore((s) => s.setRightWidth);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);

  const [bootError, setBootError] = useState("");
  const [draggingSide, setDraggingSide] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    const boot = async () => {
      try {
        const [tpls] = await Promise.all([
          api.listTemplates().catch(() => LOCAL_TEMPLATES),
          loadVault(),
          loadInitial(),
        ]);
        setTemplates(tpls);
      } catch (err) {
        setBootError(err instanceof Error ? err.message : "无法连接到本地后端服务");
      }
    };
    void boot();
  }, [loadInitial, loadVault, setTemplates]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  const startResize = (side: "left" | "right") => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const initW = side === "left" ? leftWidth : rightWidth;
    setDraggingSide(side);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (side === "left") setLeftWidth(initW + dx);
      else setRightWidth(initW - dx);
    };
    const onUp = () => {
      setDraggingSide(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  if (bootError) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-[#f3f5f8] p-6 text-center">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-base font-semibold text-slate-900">无法连接本地服务</h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">{bootError}</p>
          <p className="mt-2 text-xs text-slate-400">
            请确认后端服务已在 http://127.0.0.1:8765 运行后刷新页面。
          </p>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary fallbackTitle="工作台渲染出现异常">
      <div
        className={`flex h-screen w-screen flex-col overflow-hidden bg-[#f3f5f8] ${
          draggingSide ? "select-none cursor-col-resize" : ""
        }`}
      >
        <TopBar onOpenExportModal={() => setActiveModal("export")} />
        {saveStatus === "error" && (
          <div className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-800">
            <span>自动保存失败（草稿已暂存浏览器本地）：{saveError || "请检查后端连接"}</span>
            <button
              type="button"
              onClick={() => void flushSave()}
              className="shrink-0 rounded border border-rose-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
            >
              立即重试保存
            </button>
          </div>
        )}
        <main className="flex min-h-0 flex-1 overflow-hidden">
        {leftPanelOpen && (
          <>
            <LeftSidebar />
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整左侧栏宽度"
              data-testid="resize-left-pane"
              onPointerDown={startResize("left")}
              onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
              title="拖动调整左侧栏宽度（双击恢复默认）"
              className={`w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[#0f6eb4]/50 ${
                draggingSide === "left" ? "bg-[#0f6eb4]" : "bg-transparent"
              }`}
            />
          </>
        )}
        <CanvasStage />
        {rightPanelOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整右侧栏宽度"
              data-testid="resize-right-pane"
              onPointerDown={startResize("right")}
              onDoubleClick={() => setRightWidth(DEFAULT_RIGHT_WIDTH)}
              title="拖动调整右侧栏宽度（双击恢复默认）"
              className={`w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[#0f6eb4]/50 ${
                draggingSide === "right" ? "bg-[#0f6eb4]" : "bg-transparent"
              }`}
            />
            <RightDiagnosticPanel />
          </>
        )}
      </main>
        <WorkbenchModals />
      </div>
    </ErrorBoundary>
  );
};

export default App;
