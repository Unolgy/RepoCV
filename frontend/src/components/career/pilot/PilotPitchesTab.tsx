import React from "react";
import { Loader2, Sparkles, Trash2 } from "lucide-react";
import type { ProjectPitchCard } from "../../../types/pilot";

interface PilotPitchesTabProps {
  pitches: ProjectPitchCard[];
  setPitches: React.Dispatch<React.SetStateAction<ProjectPitchCard[]>>;
  busy: string;
  onGeneratePitches: () => void;
  onSavePitch: (card: ProjectPitchCard) => void;
  onDeletePitch: (id: string) => void;
}

export const PilotPitchesTab: React.FC<PilotPitchesTabProps> = ({
  pitches,
  setPitches,
  busy,
  onGeneratePitches,
  onSavePitch,
  onDeletePitch,
}) => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
      <div className="text-xs text-slate-600">
        预先把简历项目与 Git 仓库证据编译为 4 档纯文本讲法，聊天时严格引用、绝不瞎编或带 Markdown 星号。
      </div>
      <button
        type="button"
        data-testid="pilot-generate-pitches"
        disabled={busy === "gen_pitches"}
        onClick={onGeneratePitches}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
      >
        {busy === "gen_pitches" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Sparkles className="h-3.5 w-3.5" />
        )}
        从简历与 Git 证据一键生成
      </button>
    </div>

    {pitches.length === 0 ? (
      <div className="py-12 text-center text-xs text-slate-400">
        还没有项目讲解话术，点右上角按钮就能按简历和代码仓库自动生成
      </div>
    ) : (
      pitches.map((card) => (
        <div key={card.id} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold text-slate-900">{card.project_name}</h3>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                {card.role || "核心开发者"}
              </span>
              {card.tech_keywords_json.slice(0, 4).map((kw) => (
                <span key={kw} className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] text-[#0f6eb4]">
                  {kw}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-600">
                <input
                  type="checkbox"
                  checked={card.verified_by_user}
                  onChange={(e) =>
                    setPitches((prev) =>
                      prev.map((p) =>
                        p.id === card.id ? { ...p, verified_by_user: e.target.checked } : p
                      )
                    )
                  }
                  className="rounded border-slate-300 accent-[#0f6eb4]"
                />
                允许自动引用
              </label>
              <button
                type="button"
                onClick={() => onSavePitch(card)}
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => onDeletePitch(card.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {(
              [
                ["pitch_15s", "15 秒开场版（打招呼）"],
                ["pitch_60s", "60 秒介绍版（HR 问项目）"],
                ["deep_dive", "底层深挖版（技术主管追问）"],
                ["honest_boundary", "诚实边界版（被问短板/新栈）"],
              ] as const
            ).map(([field, lbl]) => (
              <label key={field} className="space-y-1 text-[11px]">
                <span className="font-medium text-slate-600">{lbl}</span>
                <textarea
                  rows={3}
                  value={card[field]}
                  onChange={(e) =>
                    setPitches((prev) =>
                      prev.map((p) =>
                        p.id === card.id ? { ...p, [field]: e.target.value } : p
                      )
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11.5px] leading-relaxed outline-none focus:border-[#0f6eb4] focus:bg-white"
                />
              </label>
            ))}
          </div>
        </div>
      ))
    )}
  </div>
);
