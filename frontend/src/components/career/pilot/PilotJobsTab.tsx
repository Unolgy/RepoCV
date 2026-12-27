import React from "react";
import { CheckCircle2 } from "lucide-react";
import type { DiscoveredJob } from "../../../types/pilot";
import { TIER_STYLES } from "./pilotShared";

interface PilotJobsTabProps {
  jobs: DiscoveredJob[];
  tierCounts: Record<string, number>;
  tierFilter: string;
  onChangeTier: (tier: string) => void;
  askCompanyQuestion: boolean;
  setAskCompanyQuestion: (v: boolean) => void;
  showAnalyze: boolean;
  setShowAnalyze: React.Dispatch<React.SetStateAction<boolean>>;
  jCompany: string;
  setJCompany: (v: string) => void;
  jCompanyIntro: string;
  setJCompanyIntro: (v: string) => void;
  jTitle: string;
  setJTitle: (v: string) => void;
  jCity: string;
  setJCity: (v: string) => void;
  jSalary: string;
  setJSalary: (v: string) => void;
  jHrActive: string;
  setJHrActive: (v: string) => void;
  jJd: string;
  setJJd: (v: string) => void;
  openerModes: Record<string, "llm">;
  busy: string;
  onAnalyzeSampleJob: (e: React.FormEvent) => void;
  onGenOpener: (jobId: string) => void;
  onSyncApp: (job: DiscoveredJob) => void;
}

export const PilotJobsTab: React.FC<PilotJobsTabProps> = ({
  jobs,
  tierCounts,
  tierFilter,
  onChangeTier,
  askCompanyQuestion,
  setAskCompanyQuestion,
  showAnalyze,
  setShowAnalyze,
  jCompany,
  setJCompany,
  jCompanyIntro,
  setJCompanyIntro,
  jTitle,
  setJTitle,
  jCity,
  setJCity,
  jSalary,
  setJSalary,
  jHrActive,
  setJHrActive,
  jJd,
  setJJd,
  openerModes,
  busy,
  onAnalyzeSampleJob,
  onGenOpener,
  onSyncApp,
}) => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-1.5">
        {(["all", "S", "A", "B", "skip"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onChangeTier(t)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              tierFilter === t
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {t === "all"
              ? `全部 (${Object.values(tierCounts).reduce((a, b) => a + b, 0)})`
              : `${t === "skip" ? "已过滤/略过" : `${t} 级`} (${tierCounts[t] || 0})`}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
          <input
            type="checkbox"
            data-testid="pilot-ask-company-question"
            checked={askCompanyQuestion}
            onChange={(e) => setAskCompanyQuestion(e.target.checked)}
            className="rounded border-slate-300 accent-[#0f6eb4]"
          />
          开场白结合公司简介提1个问题
        </label>
        <button
          type="button"
          data-testid="pilot-toggle-analyze"
          onClick={() => setShowAnalyze((v) => !v)}
          className="rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
        >
          {showAnalyze ? "收起评估框" : "+ 手动粘贴 Boss 岗位评估"}
        </button>
      </div>
    </div>

    {showAnalyze && (
      <form
        onSubmit={onAnalyzeSampleJob}
        className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/40 p-3"
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <input
            value={jCompany}
            onChange={(e) => setJCompany(e.target.value)}
            placeholder="公司名"
            className="rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
          <input
            value={jTitle}
            onChange={(e) => setJTitle(e.target.value)}
            placeholder="岗位名"
            className="rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
          <input
            value={jCity}
            onChange={(e) => setJCity(e.target.value)}
            placeholder="城市"
            className="rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
          <input
            value={jSalary}
            onChange={(e) => setJSalary(e.target.value)}
            placeholder="薪资（如 20-30K）"
            className="rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
          <input
            value={jHrActive}
            onChange={(e) => setJHrActive(e.target.value)}
            placeholder="HR 活跃度"
            className="rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
        </div>
        <input
          value={jCompanyIntro}
          onChange={(e) => setJCompanyIntro(e.target.value)}
          placeholder="公司简介 / 业务方向（可选，AI 生成开场白会读它并结合提问）"
          className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
        />
        <textarea
          rows={3}
          value={jJd}
          onChange={(e) => setJJd(e.target.value)}
          placeholder="粘贴 Boss 岗位 JD 正文..."
          className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="pilot-submit-analyze"
            disabled={busy === "analyze_job"}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            {busy === "analyze_job" ? "评估中..." : "评估并加入岗位池"}
          </button>
        </div>
      </form>
    )}

    {jobs.length === 0 ? (
      <div className="py-12 text-center text-xs text-slate-400">
        岗位池暂无记录，可点击右上角「手动粘贴 Boss 岗位评估」先实测筛选与开场白
      </div>
    ) : (
      <div className="space-y-2.5">
        {jobs.map((j) => (
          <div key={j.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                      TIER_STYLES[j.tier] || TIER_STYLES.B
                    }`}
                  >
                    {j.tier === "skip" ? "过滤" : `${j.tier} 级`} · {j.match_score}分
                  </span>
                  <span className="text-xs font-semibold text-slate-900">{j.title}</span>
                  <span className="text-xs text-slate-500">{j.company}</span>
                  {j.salary_raw && (
                    <span className="text-[11px] font-medium text-amber-700">{j.salary_raw}</span>
                  )}
                  {j.city && <span className="text-[11px] text-slate-400">{j.city}</span>}
                </div>
                {j.company_intro && (
                  <p className="line-clamp-2 max-w-2xl text-[11px] leading-relaxed text-slate-500">
                    简介：{j.company_intro}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  {j.recommended_resume_title && (
                    <span>推荐简历：{j.recommended_resume_title}</span>
                  )}
                  {j.filter_reason && (
                    <span className="text-rose-600">{j.filter_reason}</span>
                  )}
                  {j.status === "greeted" && (
                    <span className="inline-flex items-center gap-0.5 text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> 已同步投递看板
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy === `opener:${j.id}`}
                  onClick={() => onGenOpener(j.id)}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  {busy === `opener:${j.id}` ? "生成中..." : "生成开场白"}
                </button>
                <button
                  type="button"
                  disabled={busy === `sync:${j.id}`}
                  onClick={() => onSyncApp(j)}
                  className="rounded-md bg-[#0f6eb4] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0b5a94]"
                >
                  同步投递看板
                </button>
              </div>
            </div>
            {j.opener_draft && (
              <div className="mt-2 space-y-1 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-700">
                {openerModes[j.id] === "llm" && (
                  <div className="flex items-center justify-end">
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                      AI生成
                    </span>
                  </div>
                )}
                <div>{j.opener_draft}</div>
              </div>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);
