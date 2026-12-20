import React, { useState } from "react";
import { CheckCircle2, Clock, Link2, ShieldAlert, X } from "lucide-react";
import type { FactItem, SourceType } from "../../types/fact";

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  git_repo: "Git 仓库",
  pdf_resume: "PDF 简历",
  docx_resume: "Word 简历",
  cert_image: "获奖证书",
  transcript_image: "成绩单",
  project_screenshot: "项目截图",
  id_photo: "证件照",
  manual: "手动录入",
};

interface FactEvidenceBadgeProps {
  factRefs: string[];
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
  onToggleRef: (factId: string) => void;
}

export const FactEvidenceBadge: React.FC<FactEvidenceBadgeProps> = ({
  factRefs,
  factsById,
  allFacts,
  onToggleRef,
}) => {
  const [open, setOpen] = useState(false);
  const bound = factRefs.map((id) => factsById[id]).filter(Boolean);
  const hasUnverified = bound.some((f) => f.verification_status !== "verified");

  return (
    <div
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
          bound.length === 0
            ? "bg-slate-100 text-slate-500 hover:bg-slate-200"
            : hasUnverified
            ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
            : "bg-sky-50 text-[#0f6eb4] ring-1 ring-sky-200"
        }`}
        title="查看或绑定证据来源"
      >
        <Link2 className="h-3 w-3" />
        {bound.length > 0 ? `${bound.length} 条依据` : "关联依据"}
      </button>

      {open && (
        <div
          className="absolute bottom-full left-0 z-40 mb-1.5 w-[310px] rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-800">
              绑定事实依据（{bound.length}）
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>

          {bound.length === 0 ? (
            <p className="mb-2 text-[11px] text-slate-500">
              暂未绑定事实卡片。可从下方列表勾选来源，避免无依据指标进入简历。
            </p>
          ) : (
            <div className="mb-2 max-h-40 space-y-1.5 overflow-y-auto rc-scroll">
              {bound.map((fact) => (
                <div
                  key={fact.id}
                  className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold text-slate-800">{fact.title}</span>
                    {fact.verification_status === "verified" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : fact.has_unconfirmed_metrics ? (
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                    <span className="rounded bg-white px-1 ring-1 ring-slate-200">
                      {SOURCE_TYPE_LABELS[fact.source_type]}
                    </span>
                    <span className="truncate">{fact.source_ref || "手动录入"}</span>
                  </div>
                  {fact.source_excerpt && (
                    <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-600">
                      “{fact.source_excerpt}”
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-slate-100 pt-2">
            <div className="mb-1 text-[10px] font-medium text-slate-500">快速勾选 / 解绑</div>
            <div className="max-h-28 space-y-1 overflow-y-auto rc-scroll">
              {allFacts.slice(0, 18).map((f) => {
                const checked = factRefs.includes(f.id);
                return (
                  <label
                    key={f.id}
                    className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[11px] hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleRef(f.id)}
                      className="rounded border-slate-300 text-[#0f6eb4]"
                    />
                    <span className="truncate text-slate-700">{f.title}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
