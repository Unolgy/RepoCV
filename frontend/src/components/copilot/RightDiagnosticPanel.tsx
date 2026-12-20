import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { SmartOnePagePlan } from "../../types/resume";

export const RightDiagnosticPanel: React.FC = () => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const doc = useResumeStore((s) => s.document);
  const lintReport = useResumeStore((s) => s.lintReport);
  const refreshLint = useResumeStore((s) => s.refreshLint);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const setTargetPages = useResumeStore((s) => s.setTargetPages);

  const metrics = useWorkbenchStore((s) => s.metrics);
  const focusItem = useWorkbenchStore((s) => s.focusItem);

  const [plan, setPlan] = useState<SmartOnePagePlan | null>(null);
  const [planning, setPlanning] = useState(false);

  if (!activeVersion || !doc) return null;

  const handlePlanOnePage = async () => {
    setPlanning(true);
    try {
      const res = await api.planSmartOnePage(activeVersion.id, {
        content_height_mm: Math.max(120, metrics.contentHeightMm || 297),
        target_pages: activeVersion.target_pages,
        style: doc.style,
      });
      setPlan(res);
    } finally {
      setPlanning(false);
    }
  };

  const handleApplyPlan = () => {
    if (!plan) return;
    updateStyle(plan.recommended_style, true);
    setPlan(null);
  };

  const score = lintReport?.score ?? activeVersion.anti_slop_score;
  const scoreTone =
    score >= 90 ? "text-emerald-700 bg-emerald-50 border-emerald-200" : score >= 75 ? "text-amber-700 bg-amber-50 border-amber-200" : "text-rose-700 bg-rose-50 border-rose-200";

  return (
    <aside className="flex h-full w-[300px] shrink-0 flex-col border-l border-slate-200 bg-white">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-slate-200 px-3.5">
        <span className="text-xs font-semibold text-slate-800">排版控页与质量体检</span>
        <button
          type="button"
          onClick={() => void refreshLint()}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          title="重新检测"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto p-3.5 rc-scroll">
        {/* 两级智能一页控页卡片 */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Minimize2 className="h-3.5 w-3.5 text-[#0f6eb4]" />
              智能一页收敛
            </span>
            <select
              value={activeVersion.target_pages}
              onChange={(e) => void setTargetPages(Number(e.target.value))}
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
            >
              <option value={1}>目标 1 页</option>
              <option value={2}>目标 2 页</option>
            </select>
          </div>

          <div className="mb-2.5 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-md border border-slate-200 bg-white py-1.5">
              <div className="text-[10px] text-slate-400">当前饱满度</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                {metrics.fillPercent}%
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-white py-1.5">
              <div className="text-[10px] text-slate-400">溢出高度</div>
              <div
                className={`text-sm font-semibold tabular-nums ${
                  metrics.overflowMm > 0.5 ? "text-rose-600" : "text-emerald-600"
                }`}
              >
                {metrics.overflowMm > 0.5 ? `+${metrics.overflowMm}mm` : "未溢出"}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handlePlanOnePage()}
            disabled={planning}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#0f6eb4]/30 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0f6eb4] hover:bg-sky-50 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {planning ? "测算中..." : "生成 L1 无损收敛方案"}
          </button>

          {plan && (
            <div className="mt-2.5 rounded-md border border-sky-200 bg-white p-2.5 text-[11px]">
              {plan.adjustments.length > 0 ? (
                <>
                  <div className="mb-1.5 font-medium text-slate-800">
                    预计节省约 {plan.estimated_saved_mm}mm（降至 {plan.projected_height_mm}mm）
                  </div>
                  <ul className="mb-2 space-y-1 text-slate-600">
                    {plan.adjustments.map((adj, i) => (
                      <li key={i} className="leading-snug">
                        • {adj}
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleApplyPlan}
                      className="flex-1 rounded bg-[#0f6eb4] py-1 font-medium text-white hover:bg-[#0d5e9b]"
                    >
                      一键应用（可撤销）
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlan(null)}
                      className="rounded border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-50"
                    >
                      取消
                    </button>
                  </div>
                </>
              ) : (
                <div className="text-emerald-700">
                  {plan.fits_target
                    ? "当前版面已处于目标页数内，无需额外压缩。"
                    : "已逼近最小可读样式底线（8.2pt），建议参考下方孤字压行项精简措辞。"}
                </div>
              )}

              {plan.l2_candidates.length > 0 && (
                <div className="mt-2.5 border-t border-slate-100 pt-2">
                  <div className="mb-1 font-medium text-slate-700">L2 孤字压行建议</div>
                  <div className="space-y-1.5">
                    {plan.l2_candidates.slice(0, 3).map((c) => (
                      <button
                        key={c.bullet_id}
                        type="button"
                        onClick={() => focusItem(c.module_id, c.entry_id, c.bullet_id)}
                        className="w-full rounded border border-slate-100 bg-slate-50 p-1.5 text-left hover:border-slate-300"
                      >
                        <div className="line-clamp-1 font-medium text-slate-700">
                          {c.current_text.replace(/\*\*/g, "")}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">{c.reason}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 防幻觉与反 AI 扫描味体检卡片 */}
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">防幻觉与文本体检</span>
            <span className={`rounded border px-2 py-0.5 text-xs font-semibold tabular-nums ${scoreTone}`}>
              {score} 分
            </span>
          </div>

          {!lintReport || lintReport.issues.length === 0 ? (
            <div className="flex items-start gap-2 rounded-md bg-emerald-50 p-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>未检出【待确认】占位符、源码文件名泄漏或模板化套话，可直接导出投递。</span>
            </div>
          ) : (
            <div className="space-y-2">
              {lintReport.issues.map((issue, idx) => {
                const isErr = issue.severity === "error";
                const isWarn = issue.severity === "warning";
                return (
                  <button
                    key={`${issue.category}_${idx}`}
                    type="button"
                    onClick={() => {
                      if (issue.module_id) {
                        focusItem(issue.module_id, issue.entry_id || null, issue.bullet_id || null);
                      }
                    }}
                    className={`w-full rounded-md border p-2 text-left text-[11px] transition ${
                      isErr
                        ? "border-amber-200 bg-amber-50/70 hover:border-amber-400"
                        : isWarn
                        ? "border-rose-200 bg-rose-50/60 hover:border-rose-300"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {isErr ? (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      ) : isWarn ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                      <span className={isErr ? "text-amber-800" : isWarn ? "text-rose-700" : "text-slate-700"}>
                        {issue.matched_text}
                      </span>
                    </div>
                    <p className="mt-1 leading-snug text-slate-600">{issue.message}</p>
                    {issue.suggestion && (
                      <p className="mt-0.5 leading-snug text-slate-500">建议：{issue.suggestion}</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
