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

export const DEFAULT_LEFT_WIDTH = 400;
export const DEFAULT_RIGHT_WIDTH = 315;

function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    const num = raw ? Number(raw) : NaN;
    if (Number.isFinite(num)) return Math.max(min, Math.min(max, Math.round(num)));
  } catch {
    // ignore
  }
  return fallback;
}

function saveStoredWidth(key: string, val: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, String(Math.round(val)));
  } catch {
    // ignore
  }
}

export interface WorkbenchState {
  templates: TemplateMeta[];
  leftTab: "editor" | "vault";
  vaultScope: "resume" | "all";
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  privacyMode: boolean;
  privacyMaskIdentity: boolean;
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
    | "template_gallery"
    | "version_diff"
    | "resume_import"
    | "applications"
    | "mock_interview"
    | "my_resumes"
    | "job_pilot";
  mockInterviewPreset: { company?: string; targetRole?: string; jdText?: string } | null;

  setTemplates: (templates: TemplateMeta[]) => void;
  setLeftTab: (tab: "editor" | "vault") => void;
  setVaultScope: (scope: "resume" | "all") => void;
  openVaultPicker: () => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  setLeftWidth: (w: number) => void;
  setRightWidth: (w: number) => void;
  togglePrivacyMode: () => void;
  togglePrivacyMaskIdentity: () => void;
  setCanvasZoom: (zoom: number) => void;
  focusItem: (moduleId: string, entryId?: string | null, bulletId?: string | null) => void;
  setMetrics: (metrics: PageMetrics) => void;
  setActiveModal: (modal: WorkbenchState["activeModal"]) => void;
  openMockInterview: (preset?: { company?: string; targetRole?: string; jdText?: string }) => void;
}

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  templates: LOCAL_TEMPLATES,
  leftTab: "editor",
  vaultScope: "resume",
  leftPanelOpen: true,
  rightPanelOpen: true,
  leftWidth: readStoredWidth("repocv_left_width", DEFAULT_LEFT_WIDTH, 320, 560),
  rightWidth: readStoredWidth("repocv_right_width", DEFAULT_RIGHT_WIDTH, 260, 460),
  privacyMode: false,
  privacyMaskIdentity: false,
  canvasZoom: 0.85,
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
  mockInterviewPreset: null,

  setTemplates: (templates) => set({ templates }),
  setLeftTab: (leftTab) => set({ leftTab, leftPanelOpen: true }),
  setVaultScope: (vaultScope) => set({ vaultScope }),
  openVaultPicker: () => set({ leftTab: "vault", vaultScope: "all", leftPanelOpen: true }),
  toggleLeftPanel: () => set((s) => ({ leftPanelOpen: !s.leftPanelOpen })),
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  setLeftWidth: (w) => {
    const clamped = Math.max(320, Math.min(560, Math.round(w)));
    saveStoredWidth("repocv_left_width", clamped);
    set({ leftWidth: clamped });
  },
  setRightWidth: (w) => {
    const clamped = Math.max(260, Math.min(460, Math.round(w)));
    saveStoredWidth("repocv_right_width", clamped);
    set({ rightWidth: clamped });
  },
  togglePrivacyMode: () => set((s) => ({ privacyMode: !s.privacyMode })),
  togglePrivacyMaskIdentity: () =>
    set((s) => ({ privacyMaskIdentity: !s.privacyMaskIdentity })),
  setCanvasZoom: (zoom) =>
    set({ canvasZoom: Math.max(0.5, Math.min(1.4, Number(zoom.toFixed(2)))) }),
  focusItem: (moduleId, entryId = null, bulletId = null) =>
    set({
      leftTab: "editor",
      leftPanelOpen: true,
      selectedModuleId: moduleId,
      selectedEntryId: entryId,
      selectedBulletId: bulletId,
    }),
  setMetrics: (metrics) => set({ metrics }),
  setActiveModal: (activeModal) => set({ activeModal }),
  openMockInterview: (preset) =>
    set({
      mockInterviewPreset: preset ?? null,
      activeModal: "mock_interview",
    }),
}));
