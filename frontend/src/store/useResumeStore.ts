import { create } from "zustand";
import { getAccessToken } from "../api/auth";
import { api } from "../api/client";
import { useVaultStore } from "./useVaultStore";
import { buildOrderedBasicsMeta, moveMetaKey } from "../engine/basicsMeta";
import type {
  BulletItem,
  LintReport,
  ModuleType,
  ResumeDocument,
  ResumeEntryItem,
  ResumeModule,
  ResumeSnapshot,
  ResumeVersion,
  ResumeVersionSummary,
  StyleConfig,
  TemplateId,
} from "../types/resume";

const HEADER_TITLES_ZH: Record<ModuleType, string> = {
  job_intent: "求职意向",
  summary: "自我评价",
  education: "教育背景",
  skills: "专业技能",
  experience: "实习经历",
  work: "工作经历",
  projects: "核心项目经历",
  campus: "校园经历",
  awards: "荣誉证书",
  certifications: "证书资质",
  hobbies: "兴趣爱好",
  exam_info: "报考信息",
  custom: "补充信息",
};

const HEADER_TITLES_EN: Record<ModuleType, string> = {
  job_intent: "Target Role",
  summary: "Summary",
  education: "Education",
  skills: "Skills",
  experience: "Internships",
  work: "Work Experience",
  projects: "Projects",
  campus: "Campus Experience",
  awards: "Honors & Awards",
  certifications: "Certifications",
  hobbies: "Interests",
  exam_info: "Exam Info",
  custom: "Additional Info",
};

export function isBlankResumeDocument(doc: ResumeDocument | null): boolean {
  if (!doc) return false;
  if ((doc.basics.name || "").trim() || (doc.basics.target_role || "").trim()) {
    return false;
  }
  for (const mod of doc.modules) {
    if (!mod.visible) continue;
    if ((mod.content || "").trim()) return false;
    for (const it of mod.items) {
      if (it.hidden) continue;
      if (
        (it.title || "").trim() ||
        (it.school || "").trim() ||
        (it.detail || "").trim() ||
        (it.skills_text || "").trim() ||
        (it.summary || "").trim() ||
        it.bullets.some((b) => (b.text || "").trim())
      ) {
        return false;
      }
    }
  }
  return true;
}

export function collectDocumentFactRefs(doc: ResumeDocument | null): Set<string> {
  const refs = new Set<string>();
  if (!doc) return refs;
  for (const fid of doc.basics.fact_refs || []) if (fid) refs.add(fid);
  for (const mod of doc.modules) {
    for (const fid of mod.fact_refs || []) if (fid) refs.add(fid);
    for (const it of mod.items) {
      for (const fid of it.fact_refs || []) if (fid) refs.add(fid);
      for (const b of it.bullets) {
        for (const fid of b.fact_refs || []) if (fid) refs.add(fid);
      }
    }
  }
  return refs;
}

export function buildDefaultEntryForModule(type: ModuleType): ResumeEntryItem[] {
  const nid = `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  if (type === "job_intent") {
    return [
      { id: `${nid}_1`, title: "意向岗位", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "后端 / AI 应用开发", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
      { id: `${nid}_2`, title: "意向城市", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "杭州 / 上海", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
      { id: `${nid}_3`, title: "期望薪资", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "面议", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
      { id: `${nid}_4`, title: "到岗时间", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "随时到岗", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
    ];
  }
  if (type === "exam_info") {
    return [
      { id: `${nid}_1`, title: "报考院校", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
      { id: `${nid}_2`, title: "报考专业", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
    ];
  }
  if (type === "work" || type === "campus" || type === "experience" || type === "projects") {
    return [
      {
        id: nid,
        title: type === "campus" ? "组织 / 社团名称" : type === "projects" ? "新项目名称" : "公司名称",
        subtitle: "",
        role: type === "campus" ? "职务 / 角色" : type === "projects" ? "核心开发者" : "职位名称",
        date_range: "2024.09 - 至今",
        school: "",
        tags: [],
        major: "",
        degree: "",
        detail: "",
        category: "",
        skills_text: "",
        link_display: "",
        link_url: "",
        summary: "",
        bullets: [{ id: `b_${nid}`, text: "", fact_refs: [], has_unconfirmed: false, slop_warnings: [] }],
        fact_refs: [],
      },
    ];
  }
  if (type === "awards" || type === "certifications") {
    return [
      { id: nid, title: "荣誉或证书名称", subtitle: "", role: "", date_range: "2025.05", school: "", tags: [], major: "", degree: "", detail: "级别 / 说明", category: "", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
    ];
  }
  if (type === "skills") {
    return [
      { id: nid, title: "", subtitle: "", role: "", date_range: "", school: "", tags: [], major: "", degree: "", detail: "", category: "核心技能", skills_text: "", link_display: "", link_url: "", summary: "", bullets: [], fact_refs: [] },
    ];
  }
  return [];
}

const MAX_HISTORY = 60;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lintTimer: ReturnType<typeof setTimeout> | null = null;

function clearSaveTimer() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
}

function writeUnsavedDraft(resumeId: string, document: ResumeDocument) {
  try {
    window.localStorage.setItem(
      `repocv_unsaved_draft_${resumeId}`,
      JSON.stringify({
        updatedAt: Date.now(),
        savedAt: new Date().toLocaleString(),
        document,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function removeUnsavedDraft(resumeId: string) {
  try {
    window.localStorage.removeItem(`repocv_unsaved_draft_${resumeId}`);
  } catch {
    // ignore
  }
}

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
  pendingLocalDraft: { resumeId: string; savedAt: string; document: ResumeDocument } | null;

  loadInitial: () => Promise<void>;
  selectVersion: (id: string) => Promise<void>;
  createBlankResume: (opts: {
    title: string;
    targetRole?: string;
    targetPages?: number;
    templateId?: TemplateId;
    useSample?: boolean;
    factIds?: string[];
  }) => Promise<ResumeVersion>;
  applySampleContent: () => Promise<void>;
  duplicateVersion: (sourceId: string, newTitle?: string) => Promise<ResumeVersion>;
  renameVersionById: (id: string, title: string) => Promise<void>;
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
  ensureOrTogglePresetModule: (type: ModuleType, title: string) => string;
  addCustomModule: (title: string) => string;
  removeModule: (moduleId: string) => void;
  moveEntry: (moduleId: string, entryId: string, direction: "up" | "down") => void;
  toggleEntryHidden: (moduleId: string, entryId: string) => void;
  toggleHeaderLanguage: (lang: "zh" | "en") => void;
  compressVertical: (direction: -1 | 1) => void;
  compressHorizontal: (direction: -1 | 1) => void;
  applyDensityPreset: (preset: "compact" | "normal" | "relaxed") => void;
  insertEntryFromFact: (
    moduleType: ResumeModule["type"],
    entry: ResumeEntryItem,
    factId: string
  ) => void;

  undo: () => void;
  redo: () => void;
  hasPendingSave: () => boolean;
  flushSave: () => Promise<void>;
  flushOnUnload: () => void;
  refreshLint: () => Promise<void>;
  restoreLocalDraft: () => void;
  discardLocalDraft: () => void;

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
  resizeInlineImage: (src: string, widthPx: number | null) => void;
  reorderBasicsMeta: (fromKey: string, toKey: string) => void;
  resetBasicsMetaOrder: () => void;
  setBasicsMetaWidth: (key: string, widthPx: number | null) => void;
  resetBasicsMetaWidths: () => void;
  applyExternalDocument: (nextDoc: ResumeDocument) => void;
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
    pendingLocalDraft: null,

    loadInitial: async () => {
      set({ loading: true });
      try {
        const versions = await api.listResumes();
        set({ versions });
        if (versions.length > 0) {
          let lastId = "";
          try {
            lastId = window.localStorage.getItem("repocv_last_resume_id") || "";
          } catch {
            lastId = "";
          }
          const remembered = lastId ? versions.find((v) => v.id === lastId) : undefined;
          // 优先恢复上次打开的简历；否则默认打开一页版（非母版）
          const preferred = remembered || versions.find((v) => !v.is_master) || versions[0];
          await get().selectVersion(preferred.id);
        }
      } finally {
        set({ loading: false });
      }
    },

    selectVersion: async (id: string) => {
      if (get().hasPendingSave()) {
        clearSaveTimer();
        try {
          await get().flushSave();
        } catch {
          // flushSave 已写本地草稿，不阻断切换
        }
      }
      const ver = await api.getResume(id);
      try {
        window.localStorage.setItem("repocv_last_resume_id", id);
      } catch {
        // ignore storage errors
      }
      let pendingLocalDraft: { resumeId: string; savedAt: string; document: ResumeDocument } | null = null;
      try {
        const rawDraft = window.localStorage.getItem(`repocv_unsaved_draft_${id}`);
        if (rawDraft) {
          const parsed = JSON.parse(rawDraft) as {
            updatedAt?: number;
            savedAt?: string;
            document?: ResumeDocument;
          };
          if (parsed && parsed.document && Array.isArray(parsed.document.modules)) {
            if (JSON.stringify(parsed.document) === JSON.stringify(ver.document_json)) {
              removeUnsavedDraft(id);
            } else {
              const ts = parsed.savedAt || (parsed.updatedAt ? new Date(parsed.updatedAt).toLocaleString() : "未知时间");
              pendingLocalDraft = { resumeId: id, savedAt: ts, document: parsed.document };
            }
          }
        }
      } catch {
        pendingLocalDraft = null;
      }
      set({
        activeVersion: ver,
        document: cloneDoc(ver.document_json),
        past: [],
        future: [],
        saveStatus: "saved",
        saveError: "",
        pendingLocalDraft,
      });
      await Promise.all([get().refreshLint(), get().loadSnapshots()]);
    },

    createBlankResume: async ({
      title,
      targetRole,
      targetPages = 1,
      templateId,
      useSample = false,
      factIds,
    }) => {
      await get().flushSave();
      const created = await api.createResume({
        title: title.trim() || "未命名简历",
        target_role: targetRole?.trim() || "",
        target_pages: targetPages,
        template_id: templateId,
        use_sample: useSample,
        fact_ids: factIds && factIds.length > 0 ? factIds : undefined,
      });
      const versions = await api.listResumes();
      set({ versions });
      await get().selectVersion(created.id);
      return created;
    },

    applySampleContent: async () => {
      const sample = await api.getSampleDocument();
      get().updateDocument((draft) => {
        draft.basics = structuredClone(sample.basics);
        draft.modules = structuredClone(sample.modules);
      }, true);
    },

    duplicateVersion: async (sourceId, newTitle) => {
      await get().flushSave();
      const src = get().versions.find((v) => v.id === sourceId);
      const copyTitle = newTitle?.trim() || `${src?.title || "简历"}（副本）`;
      const created = await api.forkResume(sourceId, {
        title: copyTitle,
        target_role: src?.target_role,
        target_pages: src?.target_pages,
      });
      const versions = await api.listResumes();
      set({ versions });
      return created;
    },

    renameVersionById: async (id, title) => {
      const clean = title.trim();
      if (!clean) return;
      const updated = await api.updateResume(id, { title: clean });
      const versions = await api.listResumes();
      set((state) => ({
        versions,
        activeVersion: state.activeVersion?.id === id ? updated : state.activeVersion,
      }));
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
      if (get().activeVersion?.id === id) {
        clearSaveTimer();
      }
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
      if (get().hasPendingSave()) {
        try {
          await get().flushSave();
        } catch {
          // flushSave 已写本地草稿，不阻断导入
        }
      }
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

    ensureOrTogglePresetModule: (type, title) => {
      let resultId = "";
      get().updateDocument((draft) => {
        const existing = draft.modules.find((m) => m.type === type);
        if (existing) {
          existing.visible = !existing.visible;
          resultId = existing.id;
          return;
        }
        const nid = `mod_${type}_${Date.now().toString(36)}`;
        const isTextMod = type === "summary" || type === "hobbies";
        draft.modules.push({
          id: nid,
          type,
          title: title || HEADER_TITLES_ZH[type],
          visible: true,
          order: draft.modules.length,
          content: isTextMod ? (type === "hobbies" ? "技术阅读、开源协作、跑步" : "") : "",
          text_align: "left",
          fact_refs: [],
          items: buildDefaultEntryForModule(type),
        });
        resultId = nid;
      }, true);
      return resultId;
    },

    addCustomModule: (title) => {
      const clean = title.trim() || "自定义模块";
      const nid = `mod_custom_${Date.now().toString(36)}`;
      get().updateDocument((draft) => {
        draft.modules.push({
          id: nid,
          type: "custom",
          title: clean,
          visible: true,
          order: draft.modules.length,
          content: "",
          text_align: "left",
          fact_refs: [],
          items: [
            {
              id: `it_${Date.now().toString(36)}`,
              title: "条目标题",
              subtitle: "",
              role: "",
              date_range: "",
              school: "",
              tags: [],
              major: "",
              degree: "",
              detail: "",
              category: "",
              skills_text: "",
              link_display: "",
              link_url: "",
              summary: "",
              bullets: [
                {
                  id: `b_${Date.now().toString(36)}`,
                  text: "",
                  fact_refs: [],
                  has_unconfirmed: false,
                  slop_warnings: [],
                },
              ],
              fact_refs: [],
            },
          ],
        });
      }, true);
      return nid;
    },

    removeModule: (moduleId) => {
      get().updateDocument((draft) => {
        draft.modules = draft.modules
          .filter((m) => m.id !== moduleId)
          .map((m, idx) => ({ ...m, order: idx }));
      }, true);
    },

    moveEntry: (moduleId, entryId, direction) => {
      get().updateDocument((draft) => {
        const mod = draft.modules.find((m) => m.id === moduleId);
        if (!mod) return;
        const idx = mod.items.findIndex((it) => it.id === entryId);
        if (idx === -1) return;
        const nextIdx = direction === "up" ? idx - 1 : idx + 1;
        if (nextIdx < 0 || nextIdx >= mod.items.length) return;
        const [moved] = mod.items.splice(idx, 1);
        mod.items.splice(nextIdx, 0, moved);
      }, true);
    },

    toggleEntryHidden: (moduleId, entryId) => {
      get().updateDocument((draft) => {
        const item = draft.modules
          .find((m) => m.id === moduleId)
          ?.items.find((it) => it.id === entryId);
        if (item) item.hidden = !item.hidden;
      }, true);
    },

    toggleHeaderLanguage: (lang) => {
      const map = lang === "en" ? HEADER_TITLES_EN : HEADER_TITLES_ZH;
      get().updateDocument((draft) => {
        for (const m of draft.modules) {
          if (m.type !== "custom" && map[m.type]) {
            m.title = map[m.type];
          }
        }
      }, true);
    },

    compressVertical: (direction) => {
      const clamp = (v: number, min: number, max: number) =>
        Number(Math.max(min, Math.min(max, v)).toFixed(2));
      get().updateDocument((draft) => {
        const s = draft.style;
        s.margin_top_mm = clamp(s.margin_top_mm + direction * 0.8, 7.5, 22);
        s.margin_bottom_mm = clamp(s.margin_bottom_mm + direction * 0.8, 7.5, 22);
        s.line_height = clamp(s.line_height + direction * 0.04, 1.2, 1.72);
        s.section_gap_px = clamp(s.section_gap_px + direction * 1.0, 4, 18);
        s.entry_gap_px = clamp(s.entry_gap_px + direction * 0.8, 3, 16);
      }, true);
    },

    compressHorizontal: (direction) => {
      const clamp = (v: number, min: number, max: number) =>
        Number(Math.max(min, Math.min(max, v)).toFixed(1));
      get().updateDocument((draft) => {
        const s = draft.style;
        // direction = -1 表示“左右压缩边距（正文更宽，行数更少）”
        s.margin_x_mm = clamp(s.margin_x_mm + direction * 1.2, 9.0, 22.0);
      }, true);
    },

    applyDensityPreset: (preset) => {
      const presets = {
        compact: {
          margin_top_mm: 8.5,
          margin_bottom_mm: 8.0,
          margin_x_mm: 10.5,
          line_height: 1.28,
          section_gap_px: 6,
          entry_gap_px: 4.5,
        },
        normal: {
          margin_top_mm: 11.0,
          margin_bottom_mm: 10.0,
          margin_x_mm: 13.0,
          line_height: 1.4,
          section_gap_px: 8.5,
          entry_gap_px: 6.5,
        },
        relaxed: {
          margin_top_mm: 14.0,
          margin_bottom_mm: 13.0,
          margin_x_mm: 15.5,
          line_height: 1.54,
          section_gap_px: 12,
          entry_gap_px: 9,
        },
      } as const;
      get().updateDocument((draft) => {
        draft.style = { ...draft.style, ...presets[preset] };
      }, true);
    },

    insertEntryFromFact: (moduleType, entry, factId) => {
      get().updateDocument((draft) => {
        let mod = draft.modules.find((m) => m.type === moduleType);
        if (!mod) {
          mod = {
            id: `mod_${moduleType}_${Date.now().toString(36)}`,
            type: moduleType,
            title: HEADER_TITLES_ZH[moduleType],
            visible: true,
            order: draft.modules.length,
            content: "",
            text_align: "left",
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

    hasPendingSave: () => {
      const s = get().saveStatus;
      return Boolean(saveTimer) || s === "saving" || s === "error";
    },

    flushSave: async () => {
      clearSaveTimer();
      const { activeVersion, document } = get();
      if (!activeVersion || !document) return;
      const targetId = activeVersion.id;
      const targetDoc = cloneDoc(document);
      try {
        const updated = await api.updateResume(targetId, {
          template_id: targetDoc.style.template_id,
          style_config_json: targetDoc.style,
          document_json: targetDoc,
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
        if (get().activeVersion?.id === targetId) {
          set({
            activeVersion: updated,
            versions,
            saveStatus: "saved",
            saveError: "",
          });
        } else {
          set({ versions });
        }
        removeUnsavedDraft(targetId);
        // 静默同步个人资料库中的基础信息
        void useVaultStore.getState().loadVault().catch(() => {});
      } catch (err) {
        writeUnsavedDraft(targetId, targetDoc);
        if (get().activeVersion?.id === targetId) {
          set({
            saveStatus: "error",
            saveError: err instanceof Error ? err.message : "自动保存失败",
          });
        }
      }
    },

    flushOnUnload: () => {
      if (!get().hasPendingSave()) return;
      const { activeVersion, document } = get();
      if (!activeVersion || !document) return;
      clearSaveTimer();
      const targetId = activeVersion.id;
      const targetDoc = cloneDoc(document);
      writeUnsavedDraft(targetId, targetDoc);
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        const token = getAccessToken();
        if (token) {
          headers["X-RepoCV-Access-Token"] = token;
        }
        void fetch(`/api/v1/resumes/${targetId}`, {
          method: "PUT",
          keepalive: true,
          headers,
          body: JSON.stringify({
            template_id: targetDoc.style.template_id,
            style_config_json: targetDoc.style,
            document_json: targetDoc,
          }),
        }).catch(() => {});
      } catch {
        // ignore unload network errors; localStorage draft already saved
      }
    },

    restoreLocalDraft: () => {
      const pending = get().pendingLocalDraft;
      const curDoc = get().document;
      if (!pending || !curDoc) return;
      set({
        past: [...get().past.slice(-(MAX_HISTORY - 1)), cloneDoc(curDoc)],
        future: [],
        document: cloneDoc(pending.document),
        pendingLocalDraft: null,
      });
      scheduleSave();
      scheduleLint();
    },

    discardLocalDraft: () => {
      const pending = get().pendingLocalDraft;
      if (pending) {
        try {
          window.localStorage.removeItem(`repocv_unsaved_draft_${pending.resumeId}`);
        } catch {
          // ignore
        }
      }
      set({ pendingLocalDraft: null });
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

    resizeInlineImage: (src, widthPx) => {
      if (!src) return;
      const escapedSrc = src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`!\\[([^\\]]*)\\]\\(${escapedSrc}\\)`, "g");
      const clamped =
        widthPx === null ? null : Math.max(60, Math.min(620, Math.round(widthPx)));
      const rewrite = (text: string): string => {
        if (!text || !text.includes(src)) return text;
        return text.replace(re, (_, rawAlt: string) => {
          const cleanAlt = rawAlt.replace(/\|w=\d{2,3}$/, "");
          return clamped === null
            ? `![${cleanAlt}](${src})`
            : `![${cleanAlt}|w=${clamped}](${src})`;
        });
      };

      let changed = false;
      const applyField = (val: string): string => {
        const next = rewrite(val);
        if (next !== val) changed = true;
        return next;
      };

      get().updateDocument((draft) => {
        for (const mod of draft.modules) {
          mod.content = applyField(mod.content);
          for (const item of mod.items) {
            item.detail = applyField(item.detail);
            item.summary = applyField(item.summary);
            item.skills_text = applyField(item.skills_text);
            for (const b of item.bullets) {
              b.text = applyField(b.text);
            }
          }
        }
        if (!changed) {
          return;
        }
      }, true);
    },

    reorderBasicsMeta: (fromKey, toKey) => {
      const cur = get().document;
      if (!cur || !fromKey || !toKey || fromKey === toKey) return;
      const currentKeys = buildOrderedBasicsMeta(cur.basics).map((item) => item.key);
      const nextOrder = moveMetaKey(currentKeys, fromKey, toKey);
      if (nextOrder.join(",") === currentKeys.join(",")) return;
      get().updateDocument((draft) => {
        draft.basics.meta_order = nextOrder;
      }, true);
    },

    resetBasicsMetaOrder: () => {
      const cur = get().document;
      if (!cur || !(cur.basics.meta_order || []).length) return;
      get().updateDocument((draft) => {
        draft.basics.meta_order = [];
      }, true);
    },

    setBasicsMetaWidth: (key, widthPx) => {
      get().updateDocument((draft) => {
        const next = { ...(draft.basics.meta_widths || {}) };
        if (widthPx === null || !Number.isFinite(widthPx)) {
          delete next[key];
        } else {
          next[key] = Math.max(60, Math.min(560, Math.round(widthPx)));
          draft.style.header_layout = "custom";
        }
        draft.basics.meta_widths = next;
      }, true);
    },

    resetBasicsMetaWidths: () => {
      const cur = get().document;
      if (!cur || !Object.keys(cur.basics.meta_widths || {}).length) return;
      get().updateDocument((draft) => {
        draft.basics.meta_widths = {};
      }, true);
    },

    applyExternalDocument: (nextDoc) => {
      const cur = get().document;
      set({
        document: cloneDoc(nextDoc),
        past: cur ? [...get().past, cloneDoc(cur)].slice(-MAX_HISTORY) : get().past,
        future: [],
        saveStatus: "saved",
      });
      void get().refreshLint();
      void useVaultStore.getState().loadVault().catch(() => {});
    },
  };
});
