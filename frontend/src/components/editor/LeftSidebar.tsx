import React, { useRef, useState } from "react";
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
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bold,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  LayoutGrid,
  Plus,
  PlusCircle,
  Search,
  Sparkles,
  Trash2,
  UserRound,
} from "lucide-react";
import { api } from "../../api/client";
import { renderRichInline } from "../../engine/richText";
import type { BulletRewriteMode, BulletRewriteResponse } from "../../types/career";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { FactItem, FactType } from "../../types/fact";
import type {
  BulletMarker,
  BulletsStyle,
  HeaderAlign,
  HeaderLayout,
  ModuleColumn,
  ModuleDisplayMode,
  PhotoPosition,
  PhotoShape,
  ResumeEntryItem,
  ResumeModule,
  TextAlign,
} from "../../types/resume";
import { PER_BULLET_MARKER_OPTIONS } from "../../engine/bulletMarkers";
import { getTemplateMeta, resolveEffectiveLayout } from "../../engine/templateLoader";
import { buildOrderedBasicsMeta } from "../../engine/basicsMeta";
import { DateRangeInput } from "./DateRangeInput";
import { FactEvidenceBadge, SOURCE_TYPE_LABELS } from "./FactEvidenceBadge";
import { ModuleManagerPanel, type StructurePreset } from "./ModuleManagerPanel";
import { RichTextToolbar, type ActiveTextFieldTarget } from "./RichTextToolbar";

const FACT_TYPE_LABELS: Record<FactType, string> = {
  profile: "基本信息",
  education: "教育背景",
  experience: "实习/工作",
  project: "核心项目",
  skill: "专业技能",
  award: "竞赛荣誉",
  certification: "证书资质",
  metric: "量化指标",
  id_photo: "证件照",
};

function wrapSelectionBold(
  textarea: HTMLTextAreaElement | null,
  currentValue: string,
  apply: (next: string) => void
) {
  if (!textarea) {
    apply(`${currentValue}**关键词**`);
    return;
  }
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = currentValue.slice(start, end);
  if (selected) {
    const next = `${currentValue.slice(0, start)}**${selected}**${currentValue.slice(end)}`;
    apply(next);
  } else {
    const next = `${currentValue.slice(0, start)}**关键词**${currentValue.slice(end)}`;
    apply(next);
  }
}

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
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const [dragMetaKey, setDragMetaKey] = useState<string | null>(null);
  const [dragOverMetaKey, setDragOverMetaKey] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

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
  const photoUrl = doc.basics.photo_asset_id
    ? `/api/v1/assets/${doc.basics.photo_asset_id}/file?variant=cropped`
    : "";

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoUploading(true);
    setPhotoErr("");
    try {
      const res = await api.uploadPhoto(file);
      updateDocument((d) => {
        d.basics.photo_asset_id = res.asset_id;
        d.style.show_photo = true;
      });
      await loadVault();
    } catch (err) {
      setPhotoErr(err instanceof Error ? err.message : "上传失败");
    } finally {
      setPhotoUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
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
        {/* 模块管理与写作教程快捷栏 */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModulePanelOpen((v) => !v)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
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
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-xs font-medium text-[#0f6eb4] hover:bg-sky-100/60"
          >
            <BookOpen className="h-3.5 w-3.5" />
            语法与模板教程
          </button>
        </div>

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
        <div
          className={`rounded-lg border bg-white transition ${
            selectedModuleId === "basics"
              ? "border-[#0f6eb4]/65 ring-2 ring-[#0f6eb4]/15"
              : "border-slate-200"
          }`}
        >
          <button
            type="button"
            onClick={() => focusItem(selectedModuleId === "basics" ? "" : "basics")}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left"
          >
            <span
              className={`text-xs font-semibold ${
                selectedModuleId === "basics" ? "text-[#0f6eb4]" : "text-slate-900"
              }`}
            >
              个人信息与照片
            </span>
            {selectedModuleId === "basics" ? (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-400" />
            )}
          </button>
          {selectedModuleId === "basics" && (
            <div className="space-y-3 border-t border-slate-100 p-3">
              {/* 个人照片上传与显示设置卡片 */}
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div
                  className={`flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden border border-slate-300 bg-white ${
                    doc.style.photo_shape === "circle"
                      ? "h-14 w-14 rounded-full"
                      : doc.style.photo_shape === "rounded"
                      ? "rounded-md"
                      : "rounded-[2px]"
                  } ${photoUrl ? "" : "border-dashed text-slate-400"}`}
                >
                  {photoUrl ? (
                    <img src={photoUrl} alt="个人照片" className="h-full w-full object-cover object-top" />
                  ) : (
                    <UserRound className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={photoUploading}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md bg-[#0f6eb4] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                    >
                      <ImagePlus className="h-3 w-3" />
                      {photoUploading ? "处理中..." : photoUrl ? "更换照片" : "上传照片"}
                    </button>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDocument((d) => {
                            d.basics.photo_asset_id = null;
                            d.style.show_photo = false;
                          })
                        }
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                      >
                        移除
                      </button>
                    )}
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handlePhotoUpload}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600">
                    <label className="inline-flex cursor-pointer items-center gap-1">
                      <input
                        type="checkbox"
                        checked={doc.style.show_photo}
                        onChange={(e) => updateStyle({ show_photo: e.target.checked })}
                        className="h-3 w-3 rounded border-slate-300 text-[#0f6eb4]"
                      />
                      在简历中显示
                    </label>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          ["rect", "直角"],
                          ["rounded", "圆角"],
                          ["circle", "圆形"],
                        ] as Array<[PhotoShape, string]>
                      ).map(([shape, label]) => (
                        <button
                          key={shape}
                          type="button"
                          onClick={() => updateStyle({ photo_shape: shape })}
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            (doc.style.photo_shape || "rect") === shape
                              ? "bg-slate-900 text-white"
                              : "bg-white text-slate-500 ring-1 ring-slate-200 hover:text-slate-800"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1 pt-0.5">
                    <div className="flex items-center justify-between text-[10px] text-slate-600">
                      <span>照片大小</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-slate-700 tabular-nums">
                          {Math.round((doc.style.photo_scale ?? 1) * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => updateStyle({ photo_scale: 1.0 })}
                          className="rounded border border-slate-200 bg-white px-1 py-0.2 text-[9.5px] text-slate-500 hover:text-slate-800"
                        >
                          重置
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.05}
                      value={doc.style.photo_scale ?? 1}
                      onChange={(e) =>
                        updateStyle({ photo_scale: parseFloat(e.target.value) }, false)
                      }
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#0f6eb4]"
                    />
                    <div className="text-[9.5px] text-slate-400">
                      也可在右侧画布拖拽照片右下角实时缩放
                    </div>
                  </div>
                  {photoErr && <div className="text-[10px] text-rose-600">{photoErr}</div>}
                </div>
              </div>

              {/* 头部排布、对齐、照片方位与信息项顺序拖拽 */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700">头部排布与位置</span>
                  {(doc.basics.meta_order || []).length > 0 && (
                    <button
                      type="button"
                      onClick={resetBasicsMetaOrder}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-800"
                    >
                      恢复默认顺序
                    </button>
                  )}
                </div>

                <div className="space-y-1.5 text-[10.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">信息排布</span>
                    <div className="flex flex-wrap justify-end gap-1">
                      {(
                        [
                          ["grid3", "3 列网格"],
                          ["grid2", "2 列网格"],
                          ["inline", "紧凑行排"],
                          ["custom", "自定义宽"],
                        ] as Array<[HeaderLayout, string]>
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`header-layout-${mode}`}
                          onClick={() => updateStyle({ header_layout: mode })}
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            (doc.style.header_layout || "grid3") === mode
                              ? "bg-[#0f6eb4] text-white"
                              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">对齐方式</span>
                    <div className="flex gap-1">
                      {(
                        [
                          ["auto", "默认"],
                          ["left", "居左"],
                          ["center", "居中"],
                          ["right", "居右"],
                        ] as Array<[HeaderAlign, string]>
                      ).map(([align, label]) => (
                        <button
                          key={align}
                          type="button"
                          onClick={() => updateStyle({ header_align: align })}
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            (doc.style.header_align || "auto") === align
                              ? "bg-slate-900 text-white"
                              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">照片位置</span>
                    <div className="flex gap-1">
                      {(
                        [
                          ["left", "居左"],
                          ["right", "居右"],
                        ] as Array<[PhotoPosition, string]>
                      ).map(([pos, label]) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => updateStyle({ photo_position: pos })}
                          className={`rounded px-2 py-0.5 text-[10px] ${
                            (doc.style.photo_position || "right") === pos
                              ? "bg-slate-900 text-white"
                              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1 border-t border-slate-200/70 pt-2">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span>信息顺序（拖动调位）</span>
                    <div className="flex items-center gap-1.5">
                      {Object.keys(doc.basics.meta_widths || {}).length > 0 && (
                        <button
                          type="button"
                          data-testid="reset-meta-widths"
                          onClick={resetBasicsMetaWidths}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[9.5px] text-slate-500 hover:text-slate-800"
                        >
                          重置宽度
                        </button>
                      )}
                      <span className="text-[9.5px] text-slate-400">画布右边缘可拉宽</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {buildOrderedBasicsMeta(doc.basics).map((item) => {
                      const chipText = item.label || item.display.slice(0, 8);
                      const isOver = dragOverMetaKey === item.key;
                      const isDragging = dragMetaKey === item.key;
                      const customW = doc.basics.meta_widths?.[item.key];
                      const showWidthInput =
                        (doc.style.header_layout || "grid3") === "custom" ||
                        typeof customW === "number";
                      return (
                        <div
                          key={item.key}
                          draggable
                          data-meta-chip={item.key}
                          onDragStart={(e) => {
                            setDragMetaKey(item.key);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", item.key);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverMetaKey !== item.key) setDragOverMetaKey(item.key);
                          }}
                          onDragLeave={() => {
                            if (dragOverMetaKey === item.key) setDragOverMetaKey(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const fromKey = dragMetaKey || e.dataTransfer.getData("text/plain");
                            setDragMetaKey(null);
                            setDragOverMetaKey(null);
                            if (fromKey && fromKey !== item.key) {
                              reorderBasicsMeta(fromKey, item.key);
                            }
                          }}
                          onDragEnd={() => {
                            setDragMetaKey(null);
                            setDragOverMetaKey(null);
                          }}
                          title={`${item.label ? `${item.label}：` : ""}${item.display}`}
                          className={`flex cursor-grab items-center justify-between gap-1 rounded border bg-white px-1.5 py-1 text-[10.5px] transition active:cursor-grabbing ${
                            isOver
                              ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                              : "border-slate-200 text-slate-700 hover:border-slate-300"
                          } ${isDragging ? "opacity-45" : ""}`}
                        >
                          <div className="flex min-w-0 items-center gap-1">
                            <GripVertical className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="truncate">{chipText}</span>
                          </div>
                          {showWidthInput && (
                            <div
                              className="flex shrink-0 items-center gap-0.5 text-[9.5px] text-slate-400"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <input
                                type="number"
                                min={60}
                                max={560}
                                step={10}
                                placeholder="自动"
                                value={typeof customW === "number" ? customW : ""}
                                onDragStart={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  if (!raw) {
                                    setBasicsMetaWidth(item.key, null);
                                  } else {
                                    const num = Number(raw);
                                    if (Number.isFinite(num) && num >= 60) {
                                      setBasicsMetaWidth(item.key, num);
                                    }
                                  }
                                }}
                                className="w-11 rounded border border-slate-200 bg-slate-50 px-1 py-0 text-right text-[9.5px] text-slate-700 tabular-nums focus:border-[#0f6eb4] focus:bg-white focus:outline-none"
                              />
                              <span>px</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
              <FieldInput
                label="姓名"
                value={doc.basics.name}
                onChange={(v) => updateDocument((d) => { d.basics.name = v; })}
              />
              <FieldInput
                label="求职意向"
                value={doc.basics.target_role}
                onChange={(v) => updateDocument((d) => { d.basics.target_role = v; })}
              />
              <FieldInput
                label="电话"
                value={doc.basics.phone}
                onChange={(v) => updateDocument((d) => { d.basics.phone = v; })}
              />
              <FieldInput
                label="邮箱"
                value={doc.basics.email}
                onChange={(v) => updateDocument((d) => { d.basics.email = v; })}
              />
              <FieldInput
                label="所在城市"
                value={doc.basics.location}
                onChange={(v) => updateDocument((d) => { d.basics.location = v; })}
              />
              <FieldInput
                label="状态补充"
                value={doc.basics.status_line}
                onChange={(v) => updateDocument((d) => { d.basics.status_line = v; })}
              />
              <FieldInput
                label="性别"
                value={doc.basics.gender || ""}
                onChange={(v) => updateDocument((d) => { d.basics.gender = v; })}
              />
              <FieldInput
                label="年龄 / 出生"
                value={doc.basics.age || ""}
                onChange={(v) => updateDocument((d) => { d.basics.age = v; })}
              />
              <FieldInput
                label="政治面貌"
                value={doc.basics.political_status || ""}
                onChange={(v) => updateDocument((d) => { d.basics.political_status = v; })}
              />
              <div className="col-span-2">
                <FieldInput
                  label="个人标语（可选）"
                  value={doc.basics.tagline || ""}
                  onChange={(v) => updateDocument((d) => { d.basics.tagline = v; })}
                />
              </div>
            </div>
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-500">自定义信息项</span>
                <button
                  type="button"
                  onClick={() =>
                    updateDocument((d) => {
                      if (!d.basics.extra_fields) d.basics.extra_fields = [];
                      d.basics.extra_fields.push({ label: "微信", display: "", url: "" });
                    })
                  }
                  className="inline-flex items-center gap-0.5 text-[11px] text-[#0f6eb4] hover:underline"
                >
                  <Plus className="h-3 w-3" />
                  新增信息项
                </button>
              </div>
              {(doc.basics.extra_fields || []).map((ef, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    className="w-16 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                    value={ef.label}
                    placeholder="标签"
                    onChange={(e) =>
                      updateDocument((d) => {
                        if (d.basics.extra_fields) d.basics.extra_fields[idx].label = e.target.value;
                      })
                    }
                  />
                  <input
                    className="min-w-0 flex-1 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                    value={ef.display}
                    placeholder="内容（如微信号、籍贯、期望城市）"
                    onChange={(e) =>
                      updateDocument((d) => {
                        if (d.basics.extra_fields) d.basics.extra_fields[idx].display = e.target.value;
                      })
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDocument((d) => {
                        d.basics.extra_fields?.splice(idx, 1);
                      })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-500">主页与仓库链接</span>
                <button
                  type="button"
                  onClick={() =>
                    updateDocument((d) => {
                      d.basics.links.push({ label: "GitHub", display: "", url: "" });
                    })
                  }
                  className="inline-flex items-center gap-0.5 text-[11px] text-[#0f6eb4] hover:underline"
                >
                  <Plus className="h-3 w-3" />
                  新增链接
                </button>
              </div>
              {doc.basics.links.map((lk, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    className="w-16 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                    value={lk.label}
                    placeholder="标签"
                    onChange={(e) =>
                      updateDocument((d) => { d.basics.links[idx].label = e.target.value; })
                    }
                  />
                  <input
                    className="min-w-0 flex-1 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                    value={lk.display}
                    placeholder="github.com/..."
                    onChange={(e) =>
                      updateDocument((d) => {
                        d.basics.links[idx].display = e.target.value;
                        d.basics.links[idx].url = e.target.value.startsWith("http")
                          ? e.target.value
                          : `https://${e.target.value}`;
                      })
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDocument((d) => { d.basics.links.splice(idx, 1); })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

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

interface BulletEditorRowProps {
  index: number;
  fieldLabel: string;
  value: string;
  indent: 0 | 1 | 2;
  onChangeIndent: (next: 0 | 1 | 2) => void;
  marker: BulletMarker;
  onChangeMarker: (next: BulletMarker) => void;
  hasUnconfirmed: boolean;
  slopWarnings: string[];
  factRefs: string[];
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
  bulletsStyle: BulletsStyle;
  onSetBulletsStyle: (s: BulletsStyle) => void;
  textAlign: TextAlign;
  onSetTextAlign: (a: TextAlign) => void;
  onFocusField: (target: ActiveTextFieldTarget) => void;
  onSelectionChange: () => void;
  onChange: (next: string) => void;
  onRemove: () => void;
  onToggleRef: (factId: string) => void;
}

const BulletEditorRow: React.FC<BulletEditorRowProps> = ({
  index,
  fieldLabel,
  value,
  indent,
  onChangeIndent,
  marker,
  onChangeMarker,
  hasUnconfirmed,
  slopWarnings,
  factRefs,
  factsById,
  allFacts,
  bulletsStyle,
  onSetBulletsStyle,
  textAlign,
  onSetTextAlign,
  onFocusField,
  onSelectionChange,
  onChange,
  onRemove,
  onToggleRef,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const valRef = useRef(value);
  valRef.current = value;
  const bsRef = useRef(bulletsStyle);
  bsRef.current = bulletsStyle;
  const taRef = useRef(textAlign);
  taRef.current = textAlign;
  const [rewriting, setRewriting] = useState(false);
  const [proposal, setProposal] = useState<BulletRewriteResponse | null>(null);

  const runRewrite = async (mode: BulletRewriteMode) => {
    if (!value.trim() || rewriting) return;
    setRewriting(true);
    try {
      const res = await api.rewriteBullet({ text: value, mode });
      setProposal(res);
    } finally {
      setRewriting(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-medium text-slate-400">要点 {index + 1}</span>
          {indent > 0 && (
            <span
              data-testid="bullet-level-badge"
              className="rounded bg-sky-50 px-1 py-0.2 text-[9.5px] font-medium text-[#0f6eb4]"
            >
              {indent === 2 ? "三级" : "二级"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            data-testid="bullet-outdent-btn"
            disabled={indent === 0}
            onClick={() => onChangeIndent((indent > 0 ? indent - 1 : 0) as 0 | 1 | 2)}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-25"
            title="左移一级 (Shift+Tab)"
          >
            <IndentDecrease className="h-3 w-3" />
          </button>
          <button
            type="button"
            data-testid="bullet-indent-btn"
            disabled={indent >= 2}
            onClick={() => onChangeIndent((indent < 2 ? indent + 1 : 2) as 0 | 1 | 2)}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-25"
            title="后移一格 / 子要点 (Tab)"
          >
            <IndentIncrease className="h-3 w-3" />
          </button>
          <select
            aria-label="选择该条要点符号"
            data-testid="bullet-marker-select"
            value={marker}
            onChange={(e) => onChangeMarker(e.target.value as BulletMarker)}
            title="自定义这条要点的前置符号（• / ◦ / (1) / ① / a. / 无 等）"
            className="rounded border border-slate-200 bg-slate-50 px-1 py-0.2 text-[9.5px] text-slate-600 outline-none focus:border-[#0f6eb4]"
          >
            {PER_BULLET_MARKER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.short}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite("polish")}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-40"
            title="行内润色"
          >
            <Sparkles className="h-2.5 w-2.5" />
            润色
          </button>
          <button
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite("compress")}
            className="rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-40"
            title="精简压字"
          >
            压缩
          </button>
          <button
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite("stronger_verb")}
            className="rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-40"
            title="强化动词"
          >
            换动词
          </button>
          <button
            type="button"
            onClick={() => wrapSelectionBold(ref.current, value, onChange)}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="加粗选中文字 (**关键词**)"
          >
            <Bold className="h-3 w-3" />
          </button>
          <FactEvidenceBadge
            factRefs={factRefs}
            factsById={factsById}
            allFacts={allFacts}
            onToggleRef={onToggleRef}
          />
          <button
            type="button"
            onClick={onRemove}
            className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            title="删除要点"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
      <textarea
        ref={ref}
        rows={3}
        value={value}
        onFocus={() =>
          onFocusField({
            label: fieldLabel,
            getEl: () => ref.current,
            getValue: () => valRef.current,
            apply: onChange,
            getBulletsStyle: () => bsRef.current,
            setBulletsStyle: onSetBulletsStyle,
            getTextAlign: () => taRef.current,
            setTextAlign: onSetTextAlign,
          })
        }
        onClick={onSelectionChange}
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            e.preventDefault();
            if (e.shiftKey) {
              if (indent > 0) onChangeIndent((indent - 1) as 0 | 1 | 2);
            } else if (indent < 2) {
              onChangeIndent((indent + 1) as 0 | 1 | 2);
            }
            return;
          }
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
            const k = e.key.toLowerCase();
            if (k === "b" || k === "i") {
              e.preventDefault();
              const marker = k === "b" ? "**" : "*";
              const el = ref.current;
              const start = el?.selectionStart ?? value.length;
              const end = el?.selectionEnd ?? value.length;
              const selected = value.slice(start, end);
              const isWrapped =
                selected.length >= marker.length * 2 &&
                selected.startsWith(marker) &&
                selected.endsWith(marker) &&
                !(k === "i" && selected.startsWith("**") && selected.endsWith("**"));
              const nextVal = isWrapped
                ? value.slice(0, start) + selected.slice(marker.length, -marker.length) + value.slice(end)
                : value.slice(0, start) + marker + (selected || "关键词") + marker + value.slice(end);
              onChange(nextVal);
              window.setTimeout(() => {
                if (!ref.current) return;
                ref.current.focus();
                if (isWrapped) {
                  ref.current.setSelectionRange(start, end - marker.length * 2);
                } else {
                  const innerStart = start + marker.length;
                  ref.current.setSelectionRange(innerStart, innerStart + (selected || "关键词").length);
                }
                onSelectionChange();
              }, 0);
            }
          }
        }}
        onKeyUp={onSelectionChange}
        onSelect={onSelectionChange}
        onChange={(e) => {
          onChange(e.target.value);
          onSelectionChange();
        }}
        placeholder="写清做了什么、用了什么技术、达成什么结果；用 **关键词** 加粗重点"
        className={`w-full resize-y rounded border px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4] focus:ring-2 focus:ring-[#0f6eb4]/20 ${
          hasUnconfirmed
            ? "border-amber-300 bg-amber-50/40"
            : slopWarnings.length > 0
            ? "border-rose-300 bg-rose-50/30"
            : "border-slate-200 bg-white"
        }`}
      />
      {/\*\*|<u>|<sup>|<sub>|<span|\[[^\]]+\]\(|【待确认】/.test(value) && (
        <div
          data-testid="bullet-rich-preview"
          className="rounded border border-slate-100 bg-slate-50/90 px-2 py-1 text-[10.5px] leading-snug text-slate-600 line-clamp-2"
        >
          <span className="mr-1 text-[9.5px] font-medium text-slate-400">预览</span>
          {renderRichInline(value, `bpv_${indent}`)}
        </div>
      )}
      {proposal && (
        <div className="rounded-md border border-sky-200 bg-sky-50/60 p-2 text-[11px]">
          <div className="mb-1 flex items-center justify-between text-[10px] text-[#0f6eb4]">
            <span>改写建议</span>
            {proposal.slop_fixed_count > 0 && (
              <span>已优化 {proposal.slop_fixed_count} 处表达</span>
            )}
          </div>
          <p className="leading-snug text-slate-800">{proposal.rewritten_text}</p>
          <div className="mt-1.5 flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600"
            >
              忽略
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(proposal.rewritten_text);
                setProposal(null);
              }}
              className="rounded bg-[#0f6eb4] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#0d5e9b]"
            >
              采纳
            </button>
          </div>
        </div>
      )}
      {(hasUnconfirmed || slopWarnings.length > 0) && (
        <div className="flex flex-wrap gap-1 text-[10px]">
          {hasUnconfirmed && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
              含待确认内容
            </span>
          )}
          {slopWarnings.map((w, i) => (
            <span key={i} className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-700">
              {w}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const FieldInput: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="block">
    <span className="mb-0.5 block text-[10px] font-medium text-slate-500">{label}</span>
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11.5px] text-slate-800 outline-none focus:border-[#0f6eb4]"
    />
  </label>
);

const BoldTextarea: React.FC<{
  label: string;
  fieldLabel?: string;
  value: string;
  rows?: number;
  onChange: (value: string) => void;
  textAlign?: TextAlign;
  onSetTextAlign?: (align: TextAlign) => void;
  onFocusField?: (target: ActiveTextFieldTarget) => void;
  onSelectionChange?: () => void;
}> = ({
  label,
  fieldLabel,
  value,
  rows = 2,
  onChange,
  textAlign = "left",
  onSetTextAlign,
  onFocusField,
  onSelectionChange,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const valRef = useRef(value);
  valRef.current = value;
  const taRef = useRef(textAlign);
  taRef.current = textAlign;
  return (
    <div>
      <div className="mb-0.5 flex items-center justify-between">
        <span className="text-[10px] font-medium text-slate-500">{label}</span>
        <button
          type="button"
          onClick={() => wrapSelectionBold(ref.current, value, onChange)}
          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <Bold className="h-3 w-3" />
          加粗
        </button>
      </div>
      <textarea
        ref={ref}
        rows={rows}
        value={value}
        onFocus={() =>
          onFocusField?.({
            label: fieldLabel || label,
            getEl: () => ref.current,
            getValue: () => valRef.current,
            apply: onChange,
            getTextAlign: () => taRef.current,
            setTextAlign: onSetTextAlign,
          })
        }
        onClick={onSelectionChange}
        onKeyUp={onSelectionChange}
        onSelect={onSelectionChange}
        onChange={(e) => {
          onChange(e.target.value);
          onSelectionChange?.();
        }}
        className="w-full resize-y rounded border border-slate-200 bg-white px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4] focus:ring-2 focus:ring-[#0f6eb4]/20"
      />
    </div>
  );
};

const FactVaultPane: React.FC = () => {
  const facts = useVaultStore((s) => s.facts);
  const conflicts = useVaultStore((s) => s.conflicts);
  const filterType = useVaultStore((s) => s.filterType);
  const searchQuery = useVaultStore((s) => s.searchQuery);
  const setFilter = useVaultStore((s) => s.setFilter);
  const setFactStatus = useVaultStore((s) => s.setFactStatus);
  const createFact = useVaultStore((s) => s.createFact);
  const deleteFact = useVaultStore((s) => s.deleteFact);
  const batchDeleteFacts = useVaultStore((s) => s.batchDeleteFacts);

  const insertEntryFromFact = useResumeStore((s) => s.insertEntryFromFact);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);

  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<FactType>("project");
  const [newExcerpt, setNewExcerpt] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedFactIds, setSelectedFactIds] = useState<string[]>([]);
  const [copiedFactId, setCopiedFactId] = useState<string | null>(null);

  const toggleSelectFact = (id: string) => {
    setSelectedFactIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCopyFact = async (fact: FactItem) => {
    const text = [fact.title, fact.source_excerpt].filter(Boolean).join("\n");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedFactId(fact.id);
      setTimeout(() => {
        setCopiedFactId((cur) => (cur === fact.id ? null : cur));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBatchDelete = async () => {
    if (!selectedFactIds.length) return;
    await batchDeleteFacts(selectedFactIds);
    setSelectedFactIds([]);
    setBatchMode(false);
  };

  const filtered = facts.filter((f) => {
    if (filterType !== "all" && f.fact_type !== filterType) return false;
    if (searchQuery.trim()) {
      const kw = searchQuery.toLowerCase();
      return (
        f.title.toLowerCase().includes(kw) ||
        f.source_ref.toLowerCase().includes(kw) ||
        f.source_excerpt.toLowerCase().includes(kw)
      );
    }
    return true;
  });

  const handleInsertFact = (fact: FactItem) => {
    const c = fact.content_json || {};
    const nid = `it_fact_${Date.now().toString(36)}`;
    let targetType: ResumeModule["type"] = "custom";
    let entry: ResumeEntryItem = {
      id: nid,
      title: fact.title,
      subtitle: "",
      role: String(c.role || ""),
      date_range: String(c.date_range || ""),
      school: String(c.school || ""),
      tags: [],
      major: String(c.major || ""),
      degree: String(c.degree || ""),
      detail: String(c.detail || fact.source_excerpt || ""),
      category: String(c.category || ""),
      skills_text: String(c.skills_text || fact.source_excerpt || ""),
      link_display: String(c.link_display || ""),
      link_url: String(c.link_url || ""),
      summary: String(c.summary || ""),
      bullets: [],
      fact_refs: [fact.id],
    };

    if (fact.fact_type === "education") targetType = "education";
    else if (fact.fact_type === "skill") targetType = "skills";
    else if (fact.fact_type === "experience") {
      targetType = "experience";
      entry.title = String(c.company || fact.title);
      entry.bullets = fact.source_excerpt
        ? [{ id: `b_${nid}`, text: fact.source_excerpt, fact_refs: [fact.id], has_unconfirmed: false, slop_warnings: [] }]
        : [];
    } else if (fact.fact_type === "project") {
      targetType = "projects";
      entry.title = String(c.name || fact.title);
      const starBullets = Array.isArray(c.star_bullets) ? c.star_bullets : [];
      if (starBullets.length > 0) {
        entry.bullets = starBullets.map((txt, i) => ({
          id: `b_${nid}_${i}`,
          text: String(txt),
          fact_refs: [fact.id],
          has_unconfirmed: String(txt).includes("【待确认】"),
          slop_warnings: [],
        }));
      } else if (fact.source_excerpt) {
        entry.bullets = [
          {
            id: `b_${nid}`,
            text: fact.source_excerpt,
            fact_refs: [fact.id],
            has_unconfirmed: fact.has_unconfirmed_metrics,
            slop_warnings: [],
          },
        ];
      }
    } else if (fact.fact_type === "award") targetType = "awards";
    else if (fact.fact_type === "certification") targetType = "certifications";

    insertEntryFromFact(targetType, entry, fact.id);
    setLeftTab("editor");
  };

  const handleCreateFact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createFact({
      fact_type: newType,
      title: newTitle.trim(),
      source_type: "manual",
      source_ref: "个人档案手动录入",
      source_excerpt: newExcerpt.trim(),
      verification_status: "verified",
    });
    setNewTitle("");
    setNewExcerpt("");
    setAdding(false);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="space-y-2 border-b border-slate-200 p-3">
        {conflicts.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveModal("conflicts")}
            className="flex w-full items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-xs font-medium text-amber-900 hover:bg-amber-100/70"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
              发现 {conflicts.length} 处信息不一致，点击核对
            </span>
            <span className="text-[11px] underline">处理</span>
          </button>
        )}

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setFilter({ searchQuery: e.target.value })}
              placeholder="搜索资料标题或来源..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white"
            />
          </div>
          <button
            type="button"
            data-testid="vault-batch-toggle"
            onClick={() => {
              setBatchMode((v) => !v);
              setSelectedFactIds([]);
              setConfirmDeleteId(null);
            }}
            className={`rounded-md border px-2 py-1.5 text-xs font-medium transition ${
              batchMode
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {batchMode ? "完成" : "管理"}
          </button>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        {batchMode && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedFactIds(filtered.map((f) => f.id))}
                className="text-[#0f6eb4] hover:underline"
              >
                全选当前
              </button>
              <button
                type="button"
                onClick={() => setSelectedFactIds([])}
                className="text-slate-500 hover:text-slate-800"
              >
                清空
              </button>
            </div>
            <button
              type="button"
              data-testid="vault-batch-delete"
              disabled={selectedFactIds.length === 0}
              onClick={() => void handleBatchDelete()}
              className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-40"
            >
              删除已选 ({selectedFactIds.length})
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-1">
          {(["all", "education", "skill", "experience", "project", "award", "metric"] as const).map(
            (t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilter({ filterType: t })}
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                  filterType === t
                    ? "bg-[#0f6eb4] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t === "all" ? "全部" : FACT_TYPE_LABELS[t]}
              </button>
            )
          )}
        </div>

        {adding && (
          <form onSubmit={handleCreateFact} className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex gap-1.5">
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as FactType)}
                className="rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
              >
                {Object.entries(FACT_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="资料标题"
                className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </div>
            <textarea
              value={newExcerpt}
              onChange={(e) => setNewExcerpt(e.target.value)}
              rows={2}
              placeholder="具体内容或数据说明"
              className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded bg-[#0f6eb4] px-2.5 py-1 text-xs font-medium text-white"
              >
                保存
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 rc-scroll">
        {filtered.map((fact) => {
          const isImgFact =
            fact.asset_id &&
            ["id_photo", "cert_image", "transcript_image", "project_screenshot"].includes(fact.source_type);
          const thumbUrl = isImgFact
            ? `/api/v1/assets/${fact.asset_id}/file?variant=${fact.source_type === "id_photo" ? "cropped" : "original"}`
            : "";
          return (
          <div
            key={fact.id}
            className="rounded-lg border border-slate-200 bg-white p-2.5 hover:border-slate-300"
          >
            <div className="flex items-start justify-between gap-2">
              {batchMode && (
                <input
                  type="checkbox"
                  checked={selectedFactIds.includes(fact.id)}
                  onChange={() => toggleSelectFact(fact.id)}
                  className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-[#0f6eb4]"
                />
              )}
              {thumbUrl && (
                <img
                  src={thumbUrl}
                  alt={fact.title}
                  className="h-11 w-9 shrink-0 rounded border border-slate-200 object-cover bg-slate-50"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-600">
                    {FACT_TYPE_LABELS[fact.fact_type]}
                  </span>
                  <span className="rounded bg-sky-50 px-1.5 py-0.2 text-[10px] text-[#0f6eb4]">
                    {SOURCE_TYPE_LABELS[fact.source_type]}
                  </span>
                  {fact.verification_status === "verified" ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.2 text-[10px] text-emerald-700">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      已确认
                    </span>
                  ) : fact.verification_status === "ignored" ? (
                    <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-400">
                      已忽略
                    </span>
                  ) : (
                    <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[10px] text-amber-700">
                      待确认
                    </span>
                  )}
                </div>
                <h4 className="mt-1 text-xs font-semibold text-slate-800">{fact.title}</h4>
              </div>
            </div>
            {fact.source_excerpt && (
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                {fact.source_excerpt}
              </p>
            )}
            <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
              <span className="truncate max-w-[180px]" title={fact.source_ref}>
                来源：{fact.source_ref || "手动"}
              </span>
              <div className="flex items-center gap-1">
                {fact.verification_status !== "verified" && (
                  <button
                    type="button"
                    onClick={() => void setFactStatus(fact.id, "verified")}
                    className="rounded px-1.5 py-0.5 text-emerald-700 hover:bg-emerald-50"
                  >
                    确认
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyFact(fact)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="复制这条资料内容"
                >
                  {copiedFactId === fact.id ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
                {fact.fact_type !== "id_photo" && fact.fact_type !== "profile" && (
                  <button
                    type="button"
                    onClick={() => handleInsertFact(fact)}
                    className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 font-medium text-[#0f6eb4] hover:bg-sky-100"
                  >
                    <PlusCircle className="h-3 w-3" />
                    插入简历
                  </button>
                )}
                {confirmDeleteId === fact.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`confirm-delete-fact-${fact.id}`}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        void deleteFact(fact.id);
                      }}
                      className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-700"
                    >
                      确认删
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded border border-slate-200 px-1 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid={`delete-fact-${fact.id}`}
                    onClick={() => setConfirmDeleteId(fact.id)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="删除这条资料"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="py-8 text-center text-xs text-slate-400">暂无匹配的资料</div>
        )}
      </div>
    </div>
  );
};
