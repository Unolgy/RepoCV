import React, { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useVaultStore } from "../../store/useVaultStore";
import { SOURCE_TYPE_LABELS } from "../editor/FactEvidenceBadge";
import { ModalShell } from "./ModalShell";

const CONFLICT_FIELD_LABELS: Record<string, string> = {
  gpa: "GPA",
  date_range: "起止时间",
  title: "名称",
  value: "数值",
};

export const ConflictDiffModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const conflicts = useVaultStore((s) => s.conflicts);
  const resolveConflict = useVaultStore((s) => s.resolveConflict);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");

  const handleResolve = async (conflictId: string, factId: string) => {
    setBusyId(conflictId);
    try {
      await resolveConflict(conflictId, factId);
    } finally {
      setBusyId("");
    }
  };

  return (
    <ModalShell title="信息冲突核对" widthClass="max-w-2xl" onClose={onClose}>
      {conflicts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-emerald-700">
          <CheckCircle2 className="h-8 w-8 text-emerald-500" />
          <p>当前没有需要核对的信息冲突。</p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            同一项信息在不同文件中的内容不一致，请勾选你要保留的版本。
          </p>
          {conflicts.map((conflict) => {
            const pick = selected[conflict.id] || conflict.candidates[0]?.fact_id || "";
            return (
              <div key={conflict.id} className="rounded-xl border border-slate-200 p-3.5">
                <div className="mb-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    项目：{CONFLICT_FIELD_LABELS[conflict.field_name] || conflict.field_name}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {conflict.candidates.map((cand) => {
                    const checked = pick === cand.fact_id;
                    return (
                      <label
                        key={cand.fact_id}
                        className={`cursor-pointer rounded-lg border p-3 transition ${
                          checked
                            ? "border-[#0f6eb4] bg-sky-50/70"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="radio"
                            name={`c_${conflict.id}`}
                            checked={checked}
                            onChange={() =>
                              setSelected((prev) => ({ ...prev, [conflict.id]: cand.fact_id }))
                            }
                            className="mt-1 accent-[#0f6eb4]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900">{cand.value}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                              <span className="rounded bg-white px-1 ring-1 ring-slate-200">
                                {SOURCE_TYPE_LABELS[cand.source_type]}
                              </span>
                              <span>匹配度 {Math.round(cand.confidence * 100)}%</span>
                            </div>
                            <div className="mt-1 truncate text-[10px] text-slate-500">
                              {cand.source_ref}
                            </div>
                            {cand.source_excerpt && (
                              <p className="mt-1 text-[10.5px] leading-snug text-slate-600">
                                “{cand.source_excerpt}”
                              </p>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={!pick || busyId === conflict.id}
                    onClick={() => void handleResolve(conflict.id, pick)}
                    className="rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                  >
                    {busyId === conflict.id ? "合并中..." : "保留所选版本"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
};

export default ConflictDiffModal;
