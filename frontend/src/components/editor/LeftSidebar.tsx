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
  Bold,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Plus,
  PlusCircle,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../../api/client";
import type { BulletRewriteMode, BulletRewriteResponse } from "../../types/career";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { FactItem, FactType } from "../../types/fact";
import type { ResumeEntryItem, ResumeModule } from "../../types/resume";
import { FactEvidenceBadge, SOURCE_TYPE_LABELS } from "./FactEvidenceBadge";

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
  const conflictsCount = useVaultStore((s) => s.conflicts.length);

  return (
    <aside className="flex h-full w-[420px] shrink-0 flex-col border-r border-slate-200 bg-white">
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
          事实档案库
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
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const reorderModules = useResumeStore((s) => s.reorderModules);
  const toggleModuleVisibility = useResumeStore((s) => s.toggleModuleVisibility);
  const addBullet = useResumeStore((s) => s.addBullet);
  const removeBullet = useResumeStore((s) => s.removeBullet);
  const toggleFactRefOnBullet = useResumeStore((s) => s.toggleFactRefOnBullet);

  const selectedModuleId = useWorkbenchStore((s) => s.selectedModuleId);
  const focusItem = useWorkbenchStore((s) => s.focusItem);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);

  const facts = useVaultStore((s) => s.facts);
  const factsById = useVaultStore((s) => s.factsById);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  if (!doc) {
    return <div className="p-4 text-xs text-slate-500">正在加载内容...</div>;
  }

  const sortedModules = [...doc.modules].sort((a, b) => a.order - b.order);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderModules(String(active.id), String(over.id));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-2.5 rc-scroll">
      <button
        type="button"
        onClick={() => setActiveModal("md_guide")}
        className="flex w-full items-center justify-between rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-left text-[11px] text-[#0f6eb4] hover:bg-sky-100/60"
      >
        <span>不熟悉 Markdown？点击查看 1 分钟语法与标准模板</span>
        <span className="shrink-0 font-medium underline">打开教程</span>
      </button>

      {/* 顶部基本信息折叠卡 */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => focusItem(selectedModuleId === "basics" ? "" : "basics")}
          className="flex w-full items-center justify-between px-3 py-2.5 text-left"
        >
          <span className="text-xs font-semibold text-slate-900">个人信息与求职意向</span>
          {selectedModuleId === "basics" ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>
        {selectedModuleId === "basics" && (
          <div className="space-y-2 border-t border-slate-100 p-3">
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
                    target.items.push({
                      id: nid,
                      title: mod.type === "projects" ? "新项目名称" : mod.type === "experience" ? "公司名称" : "新条目",
                      subtitle: "",
                      role: mod.type === "experience" ? "职位名称" : "",
                      date_range: "2025.01 - 2025.06",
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
                      bullets:
                        mod.type === "experience" || mod.type === "projects"
                          ? [{ id: `b_${nid}`, text: "", fact_refs: [], has_unconfirmed: false, slop_warnings: [] }]
                          : [],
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
                factsById={factsById}
                allFacts={facts}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};

interface SortableModuleCardProps {
  module: ResumeModule;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleVisible: () => void;
  onRename: (title: string) => void;
  onUpdateSummary: (content: string) => void;
  onAddItem: () => void;
  onRemoveItem: (itemId: string) => void;
  onUpdateItem: (itemId: string, updater: (item: ResumeEntryItem) => void) => void;
  onAddBullet: (itemId: string) => void;
  onRemoveBullet: (itemId: string, bulletId: string) => void;
  onToggleFactRef: (itemId: string, bulletId: string, factId: string) => void;
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
}

const SortableModuleCard: React.FC<SortableModuleCardProps> = ({
  module,
  expanded,
  onToggleExpand,
  onToggleVisible,
  onRename,
  onUpdateSummary,
  onAddItem,
  onRemoveItem,
  onUpdateItem,
  onAddBullet,
  onRemoveBullet,
  onToggleFactRef,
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
        isDragging ? "z-30 border-[#0f6eb4] shadow-lg" : "border-slate-200"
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
          <span className="truncate text-xs font-semibold text-slate-800">{module.title}</span>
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
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          <FieldInput label="模块标题" value={module.title} onChange={onRename} />

          {module.type === "summary" ? (
            <BoldTextarea
              label="个人定位（支持 **关键词** 加粗）"
              value={module.content}
              rows={3}
              onChange={onUpdateSummary}
            />
          ) : (
            <div className="space-y-2.5">
              {module.items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-semibold text-slate-700">
                      {item.school || item.category || item.title || "未命名条目"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="删除条目"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {module.type === "education" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <FieldInput
                        label="学校"
                        value={item.school}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.school = v; })}
                      />
                      <FieldInput
                        label="时间"
                        value={item.date_range}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.date_range = v; })}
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
                      <div className="col-span-2">
                        <FieldInput
                          label="GPA 与主修课程"
                          value={item.detail}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.detail = v; })}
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
                        value={item.skills_text}
                        rows={2}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.skills_text = v; })}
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

                  {(module.type === "experience" || module.type === "projects" || module.type === "custom") && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <FieldInput
                          label={module.type === "projects" ? "项目名称" : "公司/组织"}
                          value={item.title}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.title = v; })}
                        />
                        <FieldInput
                          label="起止时间"
                          value={item.date_range}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.date_range = v; })}
                        />
                        <FieldInput
                          label="角色 / 职位"
                          value={item.role}
                          onChange={(v) => onUpdateItem(item.id, (it) => { it.role = v; })}
                        />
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
                      <FieldInput
                        label="一句话背景（可选）"
                        value={item.summary}
                        onChange={(v) => onUpdateItem(item.id, (it) => { it.summary = v; })}
                      />

                      {/* 经历要点与证据来源 */}
                      <div className="space-y-2 pt-1">
                        {item.bullets.map((b, bIdx) => (
                          <div key={b.id} className="rounded border border-slate-200 bg-white p-2">
                            <BulletEditorRow
                              index={bIdx}
                              value={b.text}
                              hasUnconfirmed={b.has_unconfirmed || b.text.includes("【待确认】")}
                              slopWarnings={b.slop_warnings}
                              factRefs={b.fact_refs}
                              factsById={factsById}
                              allFacts={allFacts}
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
                        ))}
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
              ))}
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
  value: string;
  hasUnconfirmed: boolean;
  slopWarnings: string[];
  factRefs: string[];
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
  onChange: (next: string) => void;
  onRemove: () => void;
  onToggleRef: (factId: string) => void;
}

const BulletEditorRow: React.FC<BulletEditorRowProps> = ({
  index,
  value,
  hasUnconfirmed,
  slopWarnings,
  factRefs,
  factsById,
  allFacts,
  onChange,
  onRemove,
  onToggleRef,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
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
        <span className="text-[10px] font-medium text-slate-400">要点 {index + 1}</span>
        <div className="flex items-center gap-1">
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
        onChange={(e) => onChange(e.target.value)}
        placeholder="采用「问题/动作 + 技术方案 + 可验证结果」写法，**双星号**内文字加粗"
        className={`w-full resize-y rounded border px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4] ${
          hasUnconfirmed
            ? "border-amber-300 bg-amber-50/40"
            : slopWarnings.length > 0
            ? "border-rose-300 bg-rose-50/30"
            : "border-slate-200 bg-white"
        }`}
      />
      {proposal && (
        <div className="rounded-md border border-sky-200 bg-sky-50/60 p-2 text-[11px]">
          <div className="mb-1 flex items-center justify-between text-[10px] text-[#0f6eb4]">
            <span>改写建议（已过反套话校验）</span>
            {proposal.slop_fixed_count > 0 && (
              <span>已净化 {proposal.slop_fixed_count} 处</span>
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
              含【待确认】指标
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
  value: string;
  rows?: number;
  onChange: (value: string) => void;
}> = ({ label, value, rows = 2, onChange }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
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
        onChange={(e) => onChange(e.target.value)}
        className="w-full resize-y rounded border border-slate-200 bg-white px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4]"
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

  const insertEntryFromFact = useResumeStore((s) => s.insertEntryFromFact);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);

  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<FactType>("project");
  const [newExcerpt, setNewExcerpt] = useState("");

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
              发现 {conflicts.length} 组跨源信息冲突，点击核对合并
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
              placeholder="搜索事实标题或来源..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white"
            />
          </div>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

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
                placeholder="事实标题"
                className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </div>
            <textarea
              value={newExcerpt}
              onChange={(e) => setNewExcerpt(e.target.value)}
              rows={2}
              placeholder="原文摘录或量化依据说明"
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
                存入档案库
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
                      已核验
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
              <div className="flex items-center gap-1.5">
                {fact.verification_status !== "verified" && (
                  <button
                    type="button"
                    onClick={() => void setFactStatus(fact.id, "verified")}
                    className="rounded px-1.5 py-0.5 text-emerald-700 hover:bg-emerald-50"
                  >
                    核验
                  </button>
                )}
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
              </div>
            </div>
          </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="py-8 text-center text-xs text-slate-400">暂无匹配的事实卡片</div>
        )}
      </div>
    </div>
  );
};
