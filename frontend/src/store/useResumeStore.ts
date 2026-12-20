import { create } from "zustand";
import { api } from "../api/client";
import type {
  BulletItem,
  LintReport,
  ResumeDocument,
  ResumeEntryItem,
  ResumeModule,
  ResumeSnapshot,
  ResumeVersion,
  ResumeVersionSummary,
  StyleConfig,
  TemplateId,
} from "../types/resume";

const MAX_HISTORY = 60;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lintTimer: ReturnType<typeof setTimeout> | null = null;

function cloneDoc(doc: ResumeDocument): ResumeDocument {
  return JSON.parse(JSON.stringify(doc)) as ResumeDocument;
}

export interface ResumeState {
  versions: ResumeVersionSummary[];
  activeVersion: ResumeVersion | null;
  document: ResumeDocument | null;
  past: ResumeDocument[];
  future: ResumeDocument[];
  snapshots: ResumeSnapshot[];
  lintReport: LintReport | null;
  saveStatus: "idle" | "saving" | "saved" | "error";
  saveError: string;
  loading: boolean;

  loadInitial: () => Promise<void>;
  selectVersion: (id: string) => Promise<void>;
  forkVersion: (title: string, targetRole?: string, targetPages?: number) => Promise<void>;
  deleteVersion: (id: string) => Promise<void>;
  renameActiveVersion: (title: string) => Promise<void>;
  setTargetPages: (pages: number) => Promise<void>;
  importFromJson: (raw: string) => Promise<void>;

  updateDocument: (mutator: (draft: ResumeDocument) => void, recordHistory?: boolean) => void;
  updateStyle: (patch: Partial<StyleConfig>, recordHistory?: boolean) => void;
  switchTemplate: (templateId: TemplateId, defaultStyle: StyleConfig) => void;
  reorderModules: (activeId: string, overId: string) => void;
  toggleModuleVisibility: (moduleId: string) => void;
  insertEntryFromFact: (
    moduleType: ResumeModule["type"],
    entry: ResumeEntryItem,
    factId: string
  ) => void;

  undo: () => void;
  redo: () => void;
  flushSave: () => Promise<void>;
  refreshLint: () => Promise<void>;

  loadSnapshots: () => Promise<void>;
  createSnapshot: (label: string) => Promise<void>;
  restoreSnapshot: (snapshotId: string) => Promise<void>;

  addBullet: (moduleId: string, entryId: string, text?: string) => string;
  removeBullet: (moduleId: string, entryId: string, bulletId: string) => void;
  toggleFactRefOnBullet: (
    moduleId: string,
    entryId: string,
    bulletId: string,
    factId: string
  ) => void;
}

export const useResumeStore = create<ResumeState>((set, get) => {
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    set({ saveStatus: "saving", saveError: "" });
    saveTimer = setTimeout(() => {
      void get().flushSave();
    }, 650);
  };

  const scheduleLint = () => {
    if (lintTimer) clearTimeout(lintTimer);
    lintTimer = setTimeout(() => {
      void get().refreshLint();
    }, 900);
  };

  return {
    versions: [],
    activeVersion: null,
    document: null,
    past: [],
    future: [],
    snapshots: [],
    lintReport: null,
    saveStatus: "idle",
    saveError: "",
    loading: false,

    loadInitial: async () => {
      set({ loading: true });
      try {
        const versions = await api.listResumes();
        set({ versions });
        if (versions.length > 0) {
          // 默认优先打开一页版（非母版）以呈现清爽单页效果
          const preferred = versions.find((v) => !v.is_master) || versions[0];
          await get().selectVersion(preferred.id);
        }
      } finally {
        set({ loading: false });
      }
    },

    selectVersion: async (id: string) => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        await get().flushSave();
      }
      const ver = await api.getResume(id);
      set({
        activeVersion: ver,
        document: cloneDoc(ver.document_json),
        past: [],
        future: [],
        saveStatus: "saved",
        saveError: "",
      });
      await Promise.all([get().refreshLint(), get().loadSnapshots()]);
    },

    forkVersion: async (title, targetRole, targetPages) => {
      const cur = get().activeVersion;
      if (!cur) return;
      await get().flushSave();
      const child = await api.forkResume(cur.id, {
        title,
        target_role: targetRole,
        target_pages: targetPages,
      });
      const versions = await api.listResumes();
      set({
        versions,
        activeVersion: child,
        document: cloneDoc(child.document_json),
        past: [],
        future: [],
        saveStatus: "saved",
      });
      await Promise.all([get().refreshLint(), get().loadSnapshots()]);
    },

    deleteVersion: async (id: string) => {
      await api.deleteResume(id);
      const versions = await api.listResumes();
      set({ versions });
      if (get().activeVersion?.id === id && versions.length > 0) {
        await get().selectVersion(versions[0].id);
      }
    },

    renameActiveVersion: async (title: string) => {
      const cur = get().activeVersion;
      if (!cur || !title.trim()) return;
      const updated = await api.updateResume(cur.id, { title: title.trim() });
      const versions = await api.listResumes();
      set({ activeVersion: updated, versions });
    },

    setTargetPages: async (pages: number) => {
      const cur = get().activeVersion;
      if (!cur) return;
      const updated = await api.updateResume(cur.id, { target_pages: pages });
      const versions = await api.listResumes();
      set({ activeVersion: updated, versions });
    },

    importFromJson: async (raw: string) => {
      const parsed = JSON.parse(raw);
      const created = await api.importJson(parsed);
      const versions = await api.listResumes();
      set({
        versions,
        activeVersion: created,
        document: cloneDoc(created.document_json),
        past: [],
        future: [],
        saveStatus: "saved",
      });
      await Promise.all([get().refreshLint(), get().loadSnapshots()]);
    },

    updateDocument: (mutator, recordHistory = true) => {
      const cur = get().document;
      if (!cur) return;
      const prevSnapshot = cloneDoc(cur);
      const next = cloneDoc(cur);
      mutator(next);
      set((state) => ({
        document: next,
        past: recordHistory ? [...state.past.slice(-(MAX_HISTORY - 1)), prevSnapshot] : state.past,
        future: recordHistory ? [] : state.future,
      }));
      scheduleSave();
      scheduleLint();
    },

    updateStyle: (patch, recordHistory = true) => {
      get().updateDocument((draft) => {
        draft.style = { ...draft.style, ...patch };
      }, recordHistory);
    },

    switchTemplate: (templateId, defaultStyle) => {
      get().updateDocument((draft) => {
        draft.style = {
          ...defaultStyle,
          template_id: templateId,
          show_photo: draft.style.show_photo,
        };
      }, true);
    },

    reorderModules: (activeId, overId) => {
      if (activeId === overId) return;
      get().updateDocument((draft) => {
        const sorted = [...draft.modules].sort((a, b) => a.order - b.order);
        const oldIdx = sorted.findIndex((m) => m.id === activeId);
        const newIdx = sorted.findIndex((m) => m.id === overId);
        if (oldIdx === -1 || newIdx === -1) return;
        const [moved] = sorted.splice(oldIdx, 1);
        sorted.splice(newIdx, 0, moved);
        draft.modules = sorted.map((m, idx) => ({ ...m, order: idx }));
      }, true);
    },

    toggleModuleVisibility: (moduleId) => {
      get().updateDocument((draft) => {
        const target = draft.modules.find((m) => m.id === moduleId);
        if (target) target.visible = !target.visible;
      }, true);
    },

    insertEntryFromFact: (moduleType, entry, factId) => {
      get().updateDocument((draft) => {
        let mod = draft.modules.find((m) => m.type === moduleType);
        if (!mod) {
          const titleMap: Record<ResumeModule["type"], string> = {
            summary: "个人定位",
            education: "教育背景",
            skills: "专业技能",
            experience: "实习经历",
            projects: "核心项目经历",
            awards: "竞赛荣誉",
            certifications: "证书资质",
            custom: "补充信息",
          };
          mod = {
            id: `mod_${moduleType}_${Date.now().toString(36)}`,
            type: moduleType,
            title: titleMap[moduleType],
            visible: true,
            order: draft.modules.length,
            content: "",
            fact_refs: [],
            items: [],
          };
          draft.modules.push(mod);
        }
        mod.visible = true;
        if (!entry.fact_refs.includes(factId)) {
          entry.fact_refs.push(factId);
        }
        mod.items.unshift(entry);
      }, true);
    },

    undo: () => {
      const { past, document, future } = get();
      if (!document || past.length === 0) return;
      const previous = past[past.length - 1];
      set({
        document: previous,
        past: past.slice(0, -1),
        future: [cloneDoc(document), ...future.slice(0, MAX_HISTORY - 1)],
      });
      scheduleSave();
      scheduleLint();
    },

    redo: () => {
      const { past, document, future } = get();
      if (!document || future.length === 0) return;
      const next = future[0];
      set({
        document: next,
        past: [...past.slice(-(MAX_HISTORY - 1)), cloneDoc(document)],
        future: future.slice(1),
      });
      scheduleSave();
      scheduleLint();
    },

    flushSave: async () => {
      const { activeVersion, document } = get();
      if (!activeVersion || !document) return;
      try {
        const updated = await api.updateResume(activeVersion.id, {
          template_id: document.style.template_id,
          style_config_json: document.style,
          document_json: document,
        });
        const versions = get().versions.map((v) =>
          v.id === updated.id
            ? {
                ...v,
                template_id: updated.template_id,
                unconfirmed_count: updated.unconfirmed_count,
                anti_slop_score: updated.anti_slop_score,
                updated_at: updated.updated_at,
              }
            : v
        );
        set({
          activeVersion: updated,
          versions,
          saveStatus: "saved",
          saveError: "",
        });
      } catch (err) {
        set({
          saveStatus: "error",
          saveError: err instanceof Error ? err.message : "自动保存失败",
        });
      }
    },

    refreshLint: async () => {
      const cur = get().activeVersion;
      if (!cur) return;
      try {
        const report = await api.lintResume(cur.id);
        set({ lintReport: report });
      } catch {
        // 静默忽略网络抖动
      }
    },

    loadSnapshots: async () => {
      const cur = get().activeVersion;
      if (!cur) return;
      const snapshots = await api.listSnapshots(cur.id);
      set({ snapshots });
    },

    createSnapshot: async (label: string) => {
      const cur = get().activeVersion;
      if (!cur) return;
      await get().flushSave();
      await api.createSnapshot(cur.id, label);
      await get().loadSnapshots();
    },

    restoreSnapshot: async (snapshotId: string) => {
      const cur = get().activeVersion;
      if (!cur) return;
      const restored = await api.restoreSnapshot(cur.id, snapshotId);
      set({
        activeVersion: restored,
        document: cloneDoc(restored.document_json),
        saveStatus: "saved",
      });
      await get().refreshLint();
    },

    addBullet: (moduleId, entryId, text = "") => {
      const id = `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const bullet: BulletItem = {
        id,
        text,
        fact_refs: [],
        has_unconfirmed: false,
        slop_warnings: [],
      };
      get().updateDocument((draft) => {
        const entry = draft.modules
          .find((m) => m.id === moduleId)
          ?.items.find((it) => it.id === entryId);
        if (entry) entry.bullets.push(bullet);
      }, true);
      return id;
    },

    removeBullet: (moduleId, entryId, bulletId) => {
      get().updateDocument((draft) => {
        const entry = draft.modules
          .find((m) => m.id === moduleId)
          ?.items.find((it) => it.id === entryId);
        if (entry) {
          entry.bullets = entry.bullets.filter((b) => b.id !== bulletId);
        }
      }, true);
    },

    toggleFactRefOnBullet: (moduleId, entryId, bulletId, factId) => {
      get().updateDocument((draft) => {
        const bullet = draft.modules
          .find((m) => m.id === moduleId)
          ?.items.find((it) => it.id === entryId)
          ?.bullets.find((b) => b.id === bulletId);
        if (!bullet) return;
        if (bullet.fact_refs.includes(factId)) {
          bullet.fact_refs = bullet.fact_refs.filter((id) => id !== factId);
        } else {
          bullet.fact_refs.push(factId);
        }
      }, true);
    },
  };
});
