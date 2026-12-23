import React, { useEffect, useState } from "react";
import { api } from "./api/client";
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
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-[#f3f5f8] ${
        draggingSide ? "select-none cursor-col-resize" : ""
      }`}
    >
      <TopBar onOpenExportModal={() => setActiveModal("export")} />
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
  );
};

export default App;
