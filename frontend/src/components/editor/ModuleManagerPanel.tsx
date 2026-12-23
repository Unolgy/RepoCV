import React, { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import type { ModuleType, ResumeModule } from "../../types/resume";

export const PRESET_MODULES: Array<{ type: ModuleType; label: string }> = [
  { type: "job_intent", label: "求职意向" },
  { type: "summary", label: "自我评价" },
  { type: "education", label: "教育背景" },
  { type: "skills", label: "专业技能" },
  { type: "experience", label: "实习经历" },
  { type: "work", label: "工作经历" },
  { type: "projects", label: "核心项目" },
  { type: "campus", label: "校园经历" },
  { type: "awards", label: "荣誉证书" },
  { type: "certifications", label: "证书资质" },
  { type: "hobbies", label: "兴趣爱好" },
  { type: "exam_info", label: "报考信息" },
];

export interface StructurePreset {
  id: string;
  label: string;
  desc: string;
  order: ModuleType[];
  visibleTypes: ModuleType[];
}

export const STRUCTURE_PRESETS: StructurePreset[] = [
  {
    id: "campus",
    label: "校招研发",
    desc: "教育 → 技能 → 实习 → 项目 → 荣誉",
    order: ["education", "skills", "experience", "projects", "awards", "campus", "summary"],
    visibleTypes: ["education", "skills", "experience", "projects", "awards"],
  },
  {
    id: "senior",
    label: "社招资深",
    desc: "亮点 → 工作 → 项目 → 技能 → 教育",
    order: ["summary", "work", "experience", "projects", "skills", "education", "awards"],
    visibleTypes: ["summary", "work", "experience", "projects", "skills", "education"],
  },
  {
    id: "research",
    label: "算法科研",
    desc: "教育 → 项目 → 荣誉 → 技能 → 经历",
    order: ["education", "projects", "awards", "certifications", "skills", "experience", "summary"],
    visibleTypes: ["education", "projects", "awards", "skills", "experience"],
  },
  {
    id: "general",
    label: "产品通用",
    desc: "摘要 → 经历 → 项目 → 技能 → 教育",
    order: ["summary", "job_intent", "experience", "work", "projects", "skills", "education", "campus", "awards"],
    visibleTypes: ["summary", "experience", "projects", "skills", "education", "awards"],
  },
];

interface ModuleManagerPanelProps {
  modules: ResumeModule[];
  onTogglePreset: (type: ModuleType, label: string) => void;
  onAddCustom: (title: string) => void;
  onApplyStructurePreset: (preset: StructurePreset) => void;
}

export const ModuleManagerPanel: React.FC<ModuleManagerPanelProps> = ({
  modules,
  onTogglePreset,
  onAddCustom,
  onApplyStructurePreset,
}) => {
  const [customTitle, setCustomTitle] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    onAddCustom(customTitle.trim());
    setCustomTitle("");
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
      {/* 一键黄金结构预设 */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1 text-[10.5px] font-medium text-slate-600">
          <Sparkles className="h-3 w-3 text-[#0f6eb4]" />
          一键套用黄金结构（不删已有内容，可撤销）
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {STRUCTURE_PRESETS.map((sp) => (
            <button
              key={sp.id}
              type="button"
              data-testid={`preset-${sp.id}`}
              onClick={() => onApplyStructurePreset(sp)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left transition hover:border-[#0f6eb4] hover:bg-sky-50/70"
            >
              <div className="text-[11px] font-semibold text-slate-800">{sp.label}</div>
              <div className="truncate text-[9.5px] text-slate-500">{sp.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-slate-200/80 pt-2">
        <div className="mb-1.5 text-[10.5px] font-medium text-slate-500">
          点击快速显示或隐藏模块，也可添加自定义模块
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {PRESET_MODULES.map((preset) => {
            const found = modules.find((m) => m.type === preset.type);
            const enabled = Boolean(found && found.visible);
            return (
              <button
                key={preset.type}
                type="button"
                onClick={() => onTogglePreset(preset.type, preset.label)}
                className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-[11px] font-medium transition ${
                  enabled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700"
                }`}
              >
                <span className="flex items-center gap-1 truncate">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      enabled ? "bg-emerald-500" : "bg-slate-300"
                    }`}
                  />
                  <span className="truncate">{preset.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleAdd} className="flex items-center gap-1.5 pt-0.5">
        <input
          value={customTitle}
          onChange={(e) => setCustomTitle(e.target.value)}
          placeholder="输入自定义模块名（如：发表论文）"
          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] outline-none focus:border-[#0f6eb4]"
        />
        <button
          type="submit"
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
        >
          <Plus className="h-3 w-3" />
          添加
        </button>
      </form>
    </div>
  );
};
