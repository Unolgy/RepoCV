import React, { useState } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  LayoutGrid,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { isBlankResumeDocument, useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { FactItem } from "../../types/fact";
import type {
  ModuleColumn,
  ModuleDisplayMode,
  ResumeEntryItem,
  ResumeModule,
  TextAlign,
} from "../../types/resume";
import { getTemplateMeta, resolveEffectiveLayout } from "../../engine/templateLoader";
import { DateRangeInput } from "./DateRangeInput";
import { BasicsEditorPane } from "./BasicsEditorPane";
import { BulletEditorRow, BoldTextarea, FieldInput } from "./BulletEditorRow";
import { FactVaultPane } from "./FactVaultPane";
import { ModuleManagerPanel, type StructurePreset } from "./ModuleManagerPanel";
import { RichTextToolbar, type ActiveTextFieldTarget } from "./RichTextToolbar";

export const LeftSidebar: React.FC = () => {
  const leftTab = useWorkbenchStore((s) => s.leftTab);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const leftWidth = useWorkbenchStore((s) => s.leftWidth);
  const conflictsCount = useVaultStore((s) => s.conflicts.length);

  return (
    <aside
      className="flex h-full shrink-0 flex-col border-r border-slate-200 bg-white"
      style={{ width: `${leftWidth}px` }}
      data-testid="left-sidebar"
    >
      {/* 双标签切换 */}
      <div className="flex h-10 shrink-0 border-b border-slate-200 bg-slate-50/60 px-2 pt-1">
        <button
          type="button"
          onClick={() => setLeftTab("editor")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-t-md text-xs font-medium transition ${
            leftTab === "editor"
              ? "border border-b-0 border-slate-200 bg-white text-slate-900"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          简历编辑
        </button>
        <button
          type="button"
          onClick={() => setLeftTab("vault")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-t-md text-xs font-medium transition ${
            leftTab === "vault"
              ? "border border-b-0 border-slate-200 bg-white text-slate-900"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          <Database className="h-3.5 w-3.5" />
          个人资料库
          {conflictsCount > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
              {conflictsCount}
            </span>
          )}
        </button>
      </div>

      {leftTab === "editor" ? <ResumeEditorPane /> : <FactVaultPane />}
    </aside>
  );
};

const ResumeEditorPane: React.FC = () => {
  const doc = useResumeStore((s) => s.document);
  const pastLen = useResumeStore((s) => s.past.length);
  const futureLen = useResumeStore((s) => s.future.length);
  const undo = useResumeStore((s) => s.undo);
  const redo = useResumeStore((s) => s.redo);
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const reorderModules = useResumeStore((s) => s.reorderModules);
  const toggleModuleVisibility = useResumeStore((s) => s.toggleModuleVisibility);
  const ensureOrTogglePresetModule = useResumeStore((s) => s.ensureOrTogglePresetModule);
  const addCustomModule = useResumeStore((s) => s.addCustomModule);
  const removeModule = useResumeStore((s) => s.removeModule);
  const moveEntry = useResumeStore((s) => s.moveEntry);
  const toggleEntryHidden = useResumeStore((s) => s.toggleEntryHidden);
  const addBullet = useResumeStore((s) => s.addBullet);
  const removeBullet = useResumeStore((s) => s.removeBullet);
  const toggleFactRefOnBullet = useResumeStore((s) => s.toggleFactRefOnBullet);
  const reorderBasicsMeta = useResumeStore((s) => s.reorderBasicsMeta);
  const resetBasicsMetaOrder = useResumeStore((s) => s.resetBasicsMetaOrder);
  const setBasicsMetaWidth = useResumeStore((s) => s.setBasicsMetaWidth);
  const resetBasicsMetaWidths = useResumeStore((s) => s.resetBasicsMetaWidths);
  const applySampleContent = useResumeStore((s) => s.applySampleContent);

  const selectedModuleId = useWorkbenchStore((s) => s.selectedModuleId);
  const selectedEntryId = useWorkbenchStore((s) => s.selectedEntryId);
  const focusItem = useWorkbenchStore((s) => s.focusItem);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const templates = useWorkbenchStore((s) => s.templates);

  const facts = useVaultStore((s) => s.facts);
  const factsById = useVaultStore((s) => s.factsById);
  const loadVault = useVaultStore((s) => s.loadVault);

  const [modulePanelOpen, setModulePanelOpen] = useState(false);
  const [activeField, setActiveField] = useState<ActiveTextFieldTarget | null>(null);
  const [selectionTick, setSelectionTick] = useState(0);
  const [sampleConfirmOpen, setSampleConfirmOpen] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleTip, setSampleTip] = useState("");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  if (!doc) {
    return <div className="p-4 text-xs text-slate-500">正在加载内容...</div>;
  }

  const sortedModules = [...doc.modules].sort((a, b) => a.order - b.order);
  const activeMeta = getTemplateMeta(doc.style.template_id, templates);
  const effectiveLayout = resolveEffectiveLayout(doc.style, activeMeta);
  const isDualColumn = effectiveLayout === "sidebar" || effectiveLayout === "banner_two_col";

  const handleApplyStructurePreset = (preset: StructurePreset) => {
    updateDocument((draft) => {
      const rank = new Map<string, number>();
      preset.order.forEach((t, i) => rank.set(t, i));
      const sorted = [...draft.modules].sort((a, b) => {
        const ra = rank.has(a.type) ? rank.get(a.type)! : 100 + a.order;
        const rb = rank.has(b.type) ? rank.get(b.type)! : 100 + b.order;
        return ra - rb;
      });
      sorted.forEach((m, idx) => {
        m.order = idx;
        if (m.items.length > 0 || m.content.trim()) {
          m.visible = preset.visibleTypes.includes(m.type);
        }
      });
      draft.modules = sorted;
    }, true);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderModules(String(active.id), String(over.id));
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <RichTextToolbar
        activeTarget={activeField}
        selectionTick={selectionTick}
        canUndo={pastLen > 0}
        canRedo={futureLen > 0}
        onUndo={undo}
        onRedo={redo}
      />

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 rc-scroll">
        {/* 模块管理、写作教程与示例填充快捷栏 */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModulePanelOpen((v) => !v)}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
              modulePanelOpen
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            模块管理
          </button>
          <button
            type="button"
            onClick={() => setActiveModal("md_guide")}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-2 py-1.5 text-xs font-medium text-[#0f6eb4] hover:bg-sky-100/60"
          >
            <BookOpen className="h-3.5 w-3.5" />
            语法教程
          </button>
          <button
            type="button"
            data-testid="left-fill-sample-btn"
            disabled={sampleBusy}
            onClick={async () => {
              if (isBlankResumeDocument(doc)) {
                setSampleBusy(true);
                try {
                  await applySampleContent();
                  setSampleTip("已填入示例内容，可按 Ctrl+Z 撤销");
                  setTimeout(() => setSampleTip(""), 2600);
                } finally {
                  setSampleBusy(false);
                }
              } else {
                setSampleConfirmOpen((v) => !v);
              }
            }}
            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#0f6eb4]/50 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-50"
            title="填入标准示例简历内容（保留当前模板与样式，支持 Ctrl+Z 撤销）"
          >
            {sampleBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-[#0f6eb4]" />
            )}
            填入示例
          </button>
        </div>

        {sampleConfirmOpen && (
          <div
            data-testid="left-fill-sample-confirm"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900"
          >
            <span>将用示例文字替换当前内容（保留模板样式，支持 Ctrl+Z 撤销）。</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  setSampleBusy(true);
                  setSampleConfirmOpen(false);
                  try {
                    await applySampleContent();
                    setSampleTip("已填入示例内容，可按 Ctrl+Z 撤销");
                    setTimeout(() => setSampleTip(""), 2600);
                  } finally {
                    setSampleBusy(false);
                  }
                }}
                className="rounded bg-[#0f6eb4] px-2 py-0.5 font-medium text-white hover:bg-[#0d5e9b]"
              >
                确认填入
              </button>
              <button
                type="button"
                onClick={() => setSampleConfirmOpen(false)}
                className="rounded border border-slate-200 bg-white px-2 py-0.5 text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
            </div>
          </div>
        )}

        {sampleTip && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
            {sampleTip}
          </div>
        )}

        {modulePanelOpen && (
          <ModuleManagerPanel
            modules={doc.modules}
            onTogglePreset={(type, label) => {
              const id = ensureOrTogglePresetModule(type, label);
              if (id) focusItem(id);
            }}
            onAddCustom={(title) => {
              const id = addCustomModule(title);
              focusItem(id);
            }}
            onApplyStructurePreset={handleApplyStructurePreset}
          />
        )}

        {/* 顶部基本信息与个人照片折叠卡 */}
        <BasicsEditorPane
          doc={doc}
          expanded={selectedModuleId === "basics"}
          onToggleExpand={() => focusItem(selectedModuleId === "basics" ? "" : "basics")}
          updateDocument={updateDocument}
          updateStyle={updateStyle}
          reorderBasicsMeta={reorderBasicsMeta}
          resetBasicsMetaOrder={resetBasicsMetaOrder}
          setBasicsMetaWidth={setBasicsMetaWidth}
          resetBasicsMetaWidths={resetBasicsMetaWidths}
          loadVault={loadVault}
        />

      {/* 可拖拽模块列表 */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={sortedModules.map((m) => m.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-2">
            {sortedModules.map((mod) => (
              <SortableModuleCard
                key={mod.id}
                module={mod}
                expanded={selectedModuleId === mod.id}
                selectedEntryId={selectedEntryId}
                onSelectEntry={(entryId) => focusItem(mod.id, entryId)}
                onToggleExpand={() => focusItem(selectedModuleId === mod.id ? "" : mod.id)}
                onToggleVisible={() => toggleModuleVisibility(mod.id)}
                onRename={(title) =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.title = title;
                  })
                }
                onUpdateSummary={(content) =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.content = content;
                  })
                }
                onAddItem={() =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (!target) return;
                    const nid = `it_${Date.now().toString(36)}`;
                    const isExpLike =
                      mod.type === "experience" ||
                      mod.type === "work" ||
                      mod.type === "projects" ||
                      mod.type === "campus" ||
                      mod.type === "custom";
                    target.items.push({
                      id: nid,
                      title:
                        mod.type === "projects"
                          ? "新项目名称"
                          : mod.type === "campus"
                          ? "社团 / 组织名称"
                          : mod.type === "job_intent" || mod.type === "exam_info"
                          ? "字段名"
                          : mod.type === "experience" || mod.type === "work"
                          ? "公司名称"
                          : "新条目",
                      subtitle: "",
                      role:
                        mod.type === "experience" || mod.type === "work"
                          ? "职位名称"
                          : mod.type === "campus"
                          ? "职务"
                          : "",
                      date_range: isExpLike || mod.type === "education" ? "2025.01 - 2025.06" : "",
                      school: mod.type === "education" ? "学校名称" : "",
                      tags: [],
                      major: "",
                      degree: "",
                      detail: "",
                      category: mod.type === "skills" ? "技能分类" : "",
                      skills_text: "",
                      link_display: "",
                      link_url: "",
                      summary: "",
                      bullets: isExpLike
                        ? [{ id: `b_${nid}`, text: "", fact_refs: [], has_unconfirmed: false, slop_warnings: [] }]
                        : [],
                      bullets_style: "disc",
                      text_align: "left",
                      hidden: false,
                      fact_refs: [],
                    });
                  })
                }
                onRemoveItem={(itemId) =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.items = target.items.filter((it) => it.id !== itemId);
                  })
                }
                onMoveItem={(itemId, dir) => moveEntry(mod.id, itemId, dir)}
                onToggleItemHidden={(itemId) => toggleEntryHidden(mod.id, itemId)}
                onRemoveModule={mod.type === "custom" ? () => removeModule(mod.id) : undefined}
                onSetModuleAlign={(align) =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.text_align = align;
                  })
                }
                isDualColumn={isDualColumn}
                onSetModuleColumn={(col) =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.column = col;
                  })
                }
                onSetModuleDisplayMode={(dm) =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.display_mode = dm;
                  })
                }
                onTogglePageBreak={() =>
                  updateDocument((d) => {
                    const target = d.modules.find((m) => m.id === mod.id);
                    if (target) target.page_break_before = !target.page_break_before;
                  })
                }
                onUpdateItem={(itemId, updater) =>
                  updateDocument((d) => {
                    const item = d.modules
                      .find((m) => m.id === mod.id)
                      ?.items.find((it) => it.id === itemId);
                    if (item) updater(item);
                  })
                }
                onAddBullet={(itemId) => addBullet(mod.id, itemId, "")}
                onRemoveBullet={(itemId, bulletId) => removeBullet(mod.id, itemId, bulletId)}
                onToggleFactRef={(itemId, bulletId, factId) =>
                  toggleFactRefOnBullet(mod.id, itemId, bulletId, factId)
                }
                onFocusField={(target) => {
                  setActiveField(target);
                  setSelectionTick((t) => t + 1);
                }}
                onSelectionChange={() => setSelectionTick((t) => t + 1)}
                factsById={factsById}
                allFacts={facts}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      </div>
    </div>
  );
};

interface SortableModuleCardProps {
  module: ResumeModule;
  expanded: boolean;
  selectedEntryId: string | null;
  onSelectEntry: (entryId: string | null) => void;
  onToggleExpand: () => void;
  onToggleVisible: () => void;
  onRename: (title: string) => void;
  onUpdateSummary: (content: string) => void;
  onSetModuleAlign: (align: TextAlign) => void;
  isDualColumn: boolean;
  onSetModuleColumn: (col: ModuleColumn) => void;
  onSetModuleDisplayMode: (mode: ModuleDisplayMode) => void;
  onTogglePageBreak: () => void;
  onAddItem: () => void;
  onRemoveItem: (itemId: string) => void;
  onMoveItem: (itemId: string, dir: "up" | "down") => void;
  onToggleItemHidden: (itemId: string) => void;
  onRemoveModule?: () => void;
  onUpdateItem: (itemId: string, updater: (item: ResumeEntryItem) => void) => void;
  onAddBullet: (itemId: string) => void;
  onRemoveBullet: (itemId: string, bulletId: string) => void;
  onToggleFactRef: (itemId: string, bulletId: string, factId: string) => void;
  onFocusField: (target: ActiveTextFieldTarget) => void;
  onSelectionChange: () => void;
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
}

const SortableModuleCard: React.FC<SortableModuleCardProps> = ({
  module,
  expanded,
  selectedEntryId,
  onSelectEntry,
  onToggleExpand,
  onToggleVisible,
  onRename,
  onUpdateSummary,
  onSetModuleAlign,
  isDualColumn,
  onSetModuleColumn,
  onSetModuleDisplayMode,
  onTogglePageBreak,
  onAddItem,
  onRemoveItem,
  onMoveItem,
  onToggleItemHidden,
  onRemoveModule,
  onUpdateItem,
  onAddBullet,
  onRemoveBullet,
  onToggleFactRef,
  onFocusField,
  onSelectionChange,
  factsById,
  allFacts,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: module.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-lg border bg-white transition ${
        isDragging
          ? "z-30 border-[#0f6eb4] shadow-lg"
          : expanded
          ? "border-[#0f6eb4]/65 ring-2 ring-[#0f6eb4]/15"
          : "border-slate-200"
      } ${!module.visible ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-1 px-2 py-2">
        <button
          type="button"
          className="cursor-grab rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
          {...attributes}
          {...listeners}
          title="拖拽调整模块顺序"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <span
            className={`truncate text-xs font-semibold ${
              expanded ? "text-[#0f6eb4]" : "text-slate-800"
            }`}
          >
            {module.title}
          </span>
          {module.items.length > 0 && (
            <span className="rounded bg-slate-100 px-1.5 text-[10px] text-slate-500">
              {module.items.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleVisible}
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          title={module.visible ? "隐藏该模块" : "显示该模块"}
        >
          {module.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        {onRemoveModule && (
          <button
            type="button"
            onClick={onRemoveModule}
            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            title="删除自定义模块"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          <FieldInput label="模块标题" value={module.title} onChange={onRename} />

          {/* 结构与展示选项（分栏位置 / 呈现形态 / 手动分页） */}
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-100 bg-slate-50/70 px-2 py-1.5 text-[10.5px]">
            {isDualColumn && (
              <div className="flex items-center gap-1" data-testid="module-column-toggle">
                <span className="text-slate-500">栏位</span>
                {(
                  [
                    ["auto", "自动"],
                    ["left", "左栏"],
                    ["right", "主栏"],
                  ] as const
                ).map(([col, lbl]) => (
                  <button
                    key={col}
                    type="button"
                    data-testid={`module-col-${col}`}
                    onClick={() => onSetModuleColumn(col)}
                    className={`rounded px-1.5 py-0.5 transition ${
                      (module.column || "auto") === col
                        ? "bg-[#0f6eb4] text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            {(module.type === "skills" ||
              module.type === "awards" ||
              module.type === "certifications") && (
              <div className="flex items-center gap-1" data-testid="module-display-mode">
                <span className="text-slate-500">形态</span>
                {(module.type === "skills"
                  ? ([
                      ["default", "列表"],
                      ["pills", "胶囊"],
                      ["grid2", "双列"],
                    ] as const)
                  : ([
                      ["default", "单列"],
                      ["grid2", "双列"],
                    ] as const)
                ).map(([dm, lbl]) => (
                  <button
                    key={dm}
                    type="button"
                    data-testid={`display-mode-${dm}`}
                    onClick={() => onSetModuleDisplayMode(dm)}
                    className={`rounded px-1.5 py-0.5 transition ${
                      (module.display_mode || "default") === dm
                        ? "bg-slate-900 text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            <label
              className="ml-auto inline-flex cursor-pointer items-center gap-1 text-slate-600"
              title="将整个模块（含模块标题）移到下一页开头"
            >
              <input
                type="checkbox"
                data-testid={`module-page-break-${module.id}`}
                checked={Boolean(module.page_break_before)}
                onChange={onTogglePageBreak}
                className="rounded border-slate-300 accent-[#0f6eb4]"
              />
              从新页开始
            </label>
          </div>

          {module.type === "summary" || module.type === "hobbies" ? (
            <BoldTextarea
              label={module.type === "hobbies" ? "兴趣爱好内容" : "自我评价内容"}
              fieldLabel={module.title}
              value={module.content}
              rows={3}
              onChange={onUpdateSummary}
              textAlign={module.text_align || "left"}
              onSetTextAlign={onSetModuleAlign}
              onFocusField={onFocusField}
              onSelectionChange={onSelectionChange}
            />
          ) : (
            <div className="space-y-2.5">
              {module.type === "custom" && (
                <BoldTextarea
                  label="模块说明（可选）"
                  fieldLabel={`${module.title} · 说明`}
                  value={module.content}
                  rows={2}
                  onChange={onUpdateSummary}
                  textAlign={module.text_align || "left"}
                  onSetTextAlign={onSetModuleAlign}
                  onFocusField={onFocusField}
                  onSelectionChange={onSelectionChange}
                />
              )}
              {module.items.map((item, itemIdx) => {
                const isItemActive = selectedEntryId === item.id;
                return (
                <div
                  key={item.id}
                  onClick={() => onSelectEntry(item.id)}
                  className={`rounded-md border p-2.5 space-y-2 transition ${
                    isItemActive
                      ? "border-[#0f6eb4]/50 border-l-2 border-l-[#0f6eb4] bg-sky-50/35"
                      : "border-slate-200 bg-slate-50/60"
                  } ${item.hidden ? "opacity-55" : ""}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-slate-700">
                        {item.school || item.category || item.title || "未命名条目"}
                      </span>
                      {item.page_break_before && (
                        <span className="shrink-0 rounded bg-sky-100 px-1 text-[9.5px] font-medium text-[#0f6eb4]">
                          新页
                        </span>
                      )}
                      {item.hidden && (
                        <span className="shrink-0 rounded bg-slate-200 px-1 text-[9.5px] text-slate-500">
                          已隐藏
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        data-testid={`entry-page-break-${item.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateItem(item.id, (it) => {
                            it.page_break_before = !it.page_break_before;
                          });
                        }}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                          item.page_break_before
                            ? "bg-[#0f6eb4] text-white"
                            : "text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                        }`}
                        title={
                          item.page_break_before
                            ? "已设置此条目从新页开始（点击取消）"
                            : "让此单条项目/经历从下一页开头显示（本页写不下时使用）"
                        }
                      >
                        {item.page_break_before ? "已换页" : "移至下页"}
                      </button>
                      <button
                        type="button"
                        disabled={itemIdx === 0}
                        onClick={() => onMoveItem(item.id, "up")}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                        title="上移"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={itemIdx === module.items.length - 1}
                        onClick={() => onMoveItem(item.id, "down")}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                        title="下移"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleItemHidden(item.id)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        title={item.hidden ? "在简历中显示" : "临时隐藏此条"}
                      >
                        {item.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.id)}
                        className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="删除条目"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {(module.type === "job_intent" || module.type === "exam_info") && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <FieldInput
                        label="标签名称"
                        value={item.title}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.title = v; })}
                      />
                      <FieldInput
                        label="对应内容"
                        value={item.detail}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.detail = v; })}
                      />
                    </div>
                  )}

                  {module.type === "education" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <FieldInput
                        label="学校"
                        value={item.school}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.school = v; })}
                      />
                      <FieldInput
                        label="专业"
                        value={item.major}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.major = v; })}
                      />
                      <FieldInput
                        label="学历"
                        value={item.degree}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.degree = v; })}
                      />
                      <DateRangeInput
                        label="就读时间"
                        value={item.date_range}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.date_range = v; })}
                      />
                      <div className="col-span-2">
                        <BoldTextarea
                          label="GPA 与主修课程"
                          fieldLabel={`${module.title} · 详情`}
                          value={item.detail}
                          rows={2}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.detail = v; })}
                          textAlign={item.text_align || "left"}
                          onSetTextAlign={(a) => onUpdateItem(item.id, (it) => { it.text_align = a; })}
                          onFocusField={(t) => {
                            onSelectEntry(item.id);
                            onFocusField(t);
                          }}
                          onSelectionChange={onSelectionChange}
                        />
                      </div>
                    </div>
                  )}

                  {module.type === "skills" && (
                    <div className="space-y-1.5">
                      <FieldInput
                        label="分类名"
                        value={item.category}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.category = v; })}
                      />
                      <BoldTextarea
                        label="技能内容"
                        fieldLabel={`${module.title} · ${item.category || "技能"}`}
                        value={item.skills_text}
                        rows={2}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.skills_text = v; })}
                        textAlign={item.text_align || "left"}
                        onSetTextAlign={(a) => onUpdateItem(item.id, (it) => { it.text_align = a; })}
                        onFocusField={(t) => {
                          onSelectEntry(item.id);
                          onFocusField(t);
                        }}
                        onSelectionChange={onSelectionChange}
                      />
                    </div>
                  )}

                  {(module.type === "awards" || module.type === "certifications") && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <FieldInput
                        label="名称"
                        value={item.title}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.title = v; })}
                      />
                      <FieldInput
                        label="时间"
                        value={item.date_range}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.date_range = v; })}
                      />
                      <div className="col-span-2">
                        <FieldInput
                          label="等级 / 职责补充"
                          value={item.detail}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.detail = v; })}
                        />
                      </div>
                    </div>
                  )}

                  {(module.type === "experience" ||
                    module.type === "work" ||
                    module.type === "projects" ||
                    module.type === "campus" ||
                    module.type === "custom") && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <FieldInput
                          label={
                            module.type === "projects"
                              ? "项目名称"
                              : module.type === "campus"
                              ? "组织 / 社团"
                              : "公司/组织"
                          }
                          value={item.title}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.title = v; })}
                        />
                        <FieldInput
                          label="角色 / 职位"
                          value={item.role}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.role = v; })}
                        />
                        <DateRangeInput
                          label="起止时间"
                          value={item.date_range}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.date_range = v; })}
                        />
                        <div className="col-span-2">
                          <FieldInput
                            label="仓库/链接"
                            value={item.link_display}
                            onChange={(v) =>
                              onUpdateItem(item.id, (it) => {
                                it.link_display = v;
                                it.link_url = v ? (v.startsWith("http") ? v : `https://${v}`) : "";
                              })
                            }
                          />
                        </div>
                        <div className="col-span-2">
                          <FieldInput
                            label="技术栈标签（逗号分隔，可选）"
                            value={(item.tech_tags || []).join("，")}
                            onChange={(v) =>
                              onUpdateItem(item.id, (it) => {
                                it.tech_tags = v
                                  .split(/[、,，/]+/)
                                  .map((t) => t.trim())
                                  .filter(Boolean);
                              })
                            }
                          />
                        </div>
                      </div>
                      <BoldTextarea
                        label="一句话背景（可选）"
                        fieldLabel={`${module.title} · 背景`}
                        value={item.summary}
                        rows={1}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.summary = v; })}
                        textAlign={item.text_align || "left"}
                        onSetTextAlign={(a) => onUpdateItem(item.id, (it) => { it.text_align = a; })}
                        onFocusField={(t) => {
                          onSelectEntry(item.id);
                          onFocusField(t);
                        }}
                        onSelectionChange={onSelectionChange}
                      />

                      {/* 经历要点与来源 */}
                      <div className="space-y-2 pt-1">
                        {item.bullets.map((b, bIdx) => {
                          const indentLvl: 0 | 1 | 2 =
                            b.indent === 2 ? 2 : b.indent === 1 ? 1 : 0;
                          return (
                            <div
                              key={b.id}
                              className={`rounded border border-slate-200 bg-white p-2 transition-all ${
                                indentLvl === 2
                                  ? "ml-6 border-l-2 border-l-sky-300"
                                  : indentLvl === 1
                                  ? "ml-3 border-l-2 border-l-sky-400"
                                  : ""
                              }`}
                            >
                              <BulletEditorRow
                                index={bIdx}
                                fieldLabel={`${module.title} · 要点 ${bIdx + 1}`}
                                value={b.text}
                                indent={indentLvl}
                                onChangeIndent={(next) =>
                                  onUpdateItem(item.id, (it) => {
                                    const target = it.bullets.find((x) => x.id === b.id);
                                    if (target) target.indent = next;
                                  })
                                }
                                marker={b.marker || "auto"}
                                onChangeMarker={(nextMarker) =>
                                  onUpdateItem(item.id, (it) => {
                                    const target = it.bullets.find((x) => x.id === b.id);
                                    if (target) target.marker = nextMarker;
                                  })
                                }
                                hasUnconfirmed={b.has_unconfirmed || b.text.includes("【待确认】")}
                                slopWarnings={b.slop_warnings}
                                factRefs={b.fact_refs}
                                factsById={factsById}
                                allFacts={allFacts}
                                bulletsStyle={item.bullets_style || "disc"}
                                onSetBulletsStyle={(bs) =>
                                  onUpdateItem(item.id, (it) => { it.bullets_style = bs; })
                                }
                                textAlign={item.text_align || "left"}
                                onSetTextAlign={(a) =>
                                  onUpdateItem(item.id, (it) => { it.text_align = a; })
                                }
                                onFocusField={(t) => {
                                  onSelectEntry(item.id);
                                  onFocusField(t);
                                }}
                                onSelectionChange={onSelectionChange}
                                onChange={(text) =>
                                  onUpdateItem(item.id, (it) => {
                                    const target = it.bullets.find((x) => x.id === b.id);
                                    if (target) target.text = text;
                                  })
                                }
                                onRemove={() => onRemoveBullet(item.id, b.id)}
                                onToggleRef={(fid) => onToggleFactRef(item.id, b.id, fid)}
                              />
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => onAddBullet(item.id)}
                          className="inline-flex items-center gap-1 rounded border border-dashed border-slate-300 px-2 py-1 text-[11px] text-slate-600 hover:border-[#0f6eb4] hover:text-[#0f6eb4]"
                        >
                          <Plus className="h-3 w-3" />
                          添加要点
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                );
              })}
              <button
                type="button"
                onClick={onAddItem}
                className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-slate-300 py-1.5 text-xs text-slate-600 hover:border-[#0f6eb4] hover:text-[#0f6eb4]"
              >
                <Plus className="h-3.5 w-3.5" />
                新增{module.title}条目
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
