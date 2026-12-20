import React, { useState } from "react";
import { Plus } from "lucide-react";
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

interface ModuleManagerPanelProps {
  modules: ResumeModule[];
  onTogglePreset: (type: ModuleType, label: string) => void;
  onAddCustom: (title: string) => void;
}

export const ModuleManagerPanel: React.FC<ModuleManagerPanelProps> = ({
  modules,
  onTogglePreset,
  onAddCustom,
}) => {
  const [customTitle, setCustomTitle] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    onAddCustom(customTitle.trim());
    setCustomTitle("");
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
      <div className="text-[10.5px] font-medium text-slate-500">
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
