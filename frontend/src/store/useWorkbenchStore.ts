import { create } from "zustand";
import { LOCAL_TEMPLATES } from "../engine/templateLoader";
import type { TemplateMeta } from "../types/template";

export interface PageMetrics {
  contentHeightPx: number;
  contentHeightMm: number;
  pageCount: number;
  fillPercent: number;
  overflowMm: number;
}

export interface WorkbenchState {
  templates: TemplateMeta[];
  leftTab: "editor" | "vault";
  rightPanelOpen: boolean;
  canvasZoom: number;
  selectedModuleId: string | null;
  selectedEntryId: string | null;
  selectedBulletId: string | null;
  metrics: PageMetrics;
  activeModal:
    | "none"
    | "conflicts"
    | "export"
    | "settings"
    | "snapshots"
    | "fork"
    | "git_ingest"
    | "folder_ingest"
    | "career_toolbox"
    | "md_guide"
    | "template_gallery";

  setTemplates: (templates: TemplateMeta[]) => void;
  setLeftTab: (tab: "editor" | "vault") => void;
  toggleRightPanel: () => void;
  setCanvasZoom: (zoom: number) => void;
  focusItem: (moduleId: string, entryId?: string | null, bulletId?: string | null) => void;
  setMetrics: (metrics: PageMetrics) => void;
  setActiveModal: (modal: WorkbenchState["activeModal"]) => void;
}

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  templates: LOCAL_TEMPLATES,
  leftTab: "editor",
  rightPanelOpen: true,
  canvasZoom: 0.9,
  selectedModuleId: "mod_exp",
  selectedEntryId: null,
  selectedBulletId: null,
  metrics: {
    contentHeightPx: 0,
    contentHeightMm: 0,
    pageCount: 1,
    fillPercent: 0,
    overflowMm: 0,
  },
  activeModal: "none",

  setTemplates: (templates) => set({ templates }),
  setLeftTab: (leftTab) => set({ leftTab }),
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  setCanvasZoom: (zoom) =>
    set({ canvasZoom: Math.max(0.5, Math.min(1.4, Number(zoom.toFixed(2)))) }),
  focusItem: (moduleId, entryId = null, bulletId = null) =>
    set({
      leftTab: "editor",
      selectedModuleId: moduleId,
      selectedEntryId: entryId,
      selectedBulletId: bulletId,
    }),
  setMetrics: (metrics) => set({ metrics }),
  setActiveModal: (activeModal) => set({ activeModal }),
}));
