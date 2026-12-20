import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Minimize2,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { CopilotChatMessage, L2TrimDiffItem } from "../../types/career";
import type { SmartOnePagePlan } from "../../types/resume";

export const RightDiagnosticPanel: React.FC = () => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const doc = useResumeStore((s) => s.document);
  const lintReport = useResumeStore((s) => s.lintReport);
  const refreshLint = useResumeStore((s) => s.refreshLint);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const setTargetPages = useResumeStore((s) => s.setTargetPages);

  const metrics = useWorkbenchStore((s) => s.metrics);
  const focusItem = useWorkbenchStore((s) => s.focusItem);

  const [tab, setTab] = useState<"diag" | "copilot">("diag");
  const [plan, setPlan] = useState<SmartOnePagePlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [l2Diffs, setL2Diffs] = useState<L2TrimDiffItem[]>([]);
  const [l2Loading, setL2Loading] = useState(false);

  // 副驾驶对话状态
  const [messages, setMessages] = useState<CopilotChatMessage[]>([
    {
      role: "assistant",
      content: "我可以帮你诊断当前简历的【待确认】项、套话风险、一页控页策略或提出可一键采纳的精简补丁。",
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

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

  const handleLoadL2Diffs = async () => {
    setL2Loading(true);
    try {
      const res = await api.getL2TrimDiffs(activeVersion.id);
      setL2Diffs(res.diffs);
    } finally {
      setL2Loading(false);
    }
  };

  const applyBulletPatch = (moduleId: string, entryId: string, bulletId: string, text: string) => {
    updateDocument((draft) => {
      const bullet = draft.modules
        .find((m) => m.id === moduleId)
        ?.items.find((it) => it.id === entryId)
        ?.bullets.find((b) => b.id === bulletId);
      if (bullet) bullet.text = text;
    }, true);
  };

  const handleSendChat = async (rawPrompt?: string) => {
    const prompt = (rawPrompt ?? input).trim();
    if (!prompt || streaming) return;
    setInput("");
    const userMsg: CopilotChatMessage = { role: "user", content: prompt };
    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, { role: "assistant", content: "" }]);
    setStreaming(true);

    try {
      await api.streamCopilotChat(
        {
          resume_id: activeVersion.id,
          message: prompt,
          history: nextHistory.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        },
        {
          onCitations: (citations) => {
            setMessages((prev) => {
              const copy = [...prev];
              copy[copy.length - 1] = { ...copy[copy.length - 1], citations };
              return copy;
            });
          },
          onToken: (delta) => {
            setMessages((prev) => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              copy[copy.length - 1] = { ...last, content: (last.content || "") + delta };
              return copy;
            });
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
          },
          onPatch: (patch) => {
            setMessages((prev) => {
              const copy = [...prev];
              copy[copy.length - 1] = { ...copy[copy.length - 1], patch };
              return copy;
            });
          },
          onDone: () => {
            setStreaming(false);
          },
        }
      );
    } catch (err) {
      setMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = {
          role: "assistant",
          content: err instanceof Error ? err.message : "对话请求失败，请稍后重试。",
        };
        return copy;
      });
    } finally {
      setStreaming(false);
    }
  };

  const score = lintReport?.score ?? activeVersion.anti_slop_score;
  const scoreTone =
    score >= 90
      ? "text-emerald-700 bg-emerald-50 border-emerald-200"
      : score >= 75
      ? "text-amber-700 bg-amber-50 border-amber-200"
      : "text-rose-700 bg-rose-50 border-rose-200";

  return (
    <aside className="flex h-full w-[315px] shrink-0 flex-col border-l border-slate-200 bg-white">
      {/* 顶部双标签 */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/60 px-2 pt-1">
        <div className="flex flex-1 gap-1">
          <button
            type="button"
            onClick={() => setTab("diag")}
            className={`flex flex-1 items-center justify-center gap-1 rounded-t-md py-1.5 text-xs font-medium transition ${
              tab === "diag"
                ? "border border-b-0 border-slate-200 bg-white text-slate-900"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <Minimize2 className="h-3.5 w-3.5" />
            控页与体检
          </button>
          <button
            type="button"
            onClick={() => setTab("copilot")}
            className={`flex flex-1 items-center justify-center gap-1 rounded-t-md py-1.5 text-xs font-medium transition ${
              tab === "copilot"
                ? "border border-b-0 border-slate-200 bg-white text-slate-900"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            副驾驶对话
          </button>
        </div>
        {tab === "diag" && (
          <button
            type="button"
            onClick={() => void refreshLint()}
            className="ml-1 rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            title="重新检测"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {tab === "diag" ? (
        <div className="flex-1 space-y-3.5 overflow-y-auto p-3.5 rc-scroll">
          {/* 智能一页控页卡片 */}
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

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => void handlePlanOnePage()}
                disabled={planning}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#0f6eb4]/30 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0f6eb4] hover:bg-sky-50 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {planning ? "测算中..." : "生成 L1 无损收敛方案"}
              </button>
              <button
                type="button"
                onClick={() => void handleLoadL2Diffs()}
                disabled={l2Loading}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {l2Loading && <Loader2 className="h-3 w-3 animate-spin" />}
                生成 L2 孤字压行 Diff
              </button>
            </div>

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
                        onClick={() => {
                          updateStyle(plan.recommended_style, true);
                          setPlan(null);
                        }}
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
                      : "已逼近最小可读样式底线（8.2pt），建议使用下方 L2 压行精简。"}
                  </div>
                )}
              </div>
            )}

            {l2Diffs.length > 0 && (
              <div className="mt-2.5 space-y-2 border-t border-slate-200 pt-2.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  L2 压行精简建议（{l2Diffs.length}）
                </div>
                {l2Diffs.map((diff) => (
                  <div key={diff.bullet_id} className="rounded-md border border-slate-200 bg-white p-2 text-[10.5px]">
                    <div className="text-slate-400 line-through line-clamp-2">{diff.original_text}</div>
                    <div className="mt-1 font-medium text-slate-800">{diff.suggested_text}</div>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-emerald-700">省 {diff.chars_saved} 字</span>
                      <button
                        type="button"
                        onClick={() => {
                          applyBulletPatch(diff.module_id, diff.entry_id, diff.bullet_id, diff.suggested_text);
                          setL2Diffs((prev) => prev.filter((x) => x.bullet_id !== diff.bullet_id));
                        }}
                        className="inline-flex items-center gap-0.5 rounded bg-[#0f6eb4] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#0d5e9b]"
                      >
                        <Check className="h-2.5 w-2.5" />
                        一键采纳
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 防幻觉与去 AI 味体检卡片 */}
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
      ) : (
        /* 副驾驶 SSE 流式对话面板 */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 p-2.5">
            {["体检当前简历风险", "怎么压缩为一页", "检查量化指标依据"].map((quick) => (
              <button
                key={quick}
                type="button"
                onClick={() => void handleSendChat(quick)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10.5px] text-slate-600 hover:border-[#0f6eb4] hover:text-[#0f6eb4]"
              >
                {quick}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3 rc-scroll">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  m.role === "user"
                    ? "ml-6 bg-[#0f6eb4] text-white"
                    : "mr-3 border border-slate-200 bg-slate-50 text-slate-800"
                }`}
              >
                <div className="whitespace-pre-wrap">{m.content || (streaming && idx === messages.length - 1 ? "思考中..." : "")}</div>

                {m.citations && m.citations.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-200/70 pt-1.5">
                    {m.citations.slice(0, 3).map((c) => (
                      <span
                        key={c.fact_id}
                        className="rounded bg-white px-1.5 py-0.2 text-[9.5px] text-slate-500 ring-1 ring-slate-200"
                      >
                        依据：{c.title.slice(0, 14)}
                      </span>
                    ))}
                  </div>
                )}

                {m.patch && (
                  <div className="mt-2 rounded-lg border border-sky-200 bg-white p-2 text-[10.5px]">
                    <div className="font-semibold text-[#0f6eb4]">建议修改：{m.patch.reason}</div>
                    <div className="mt-1 text-slate-700">{m.patch.suggested_text}</div>
                    <button
                      type="button"
                      onClick={() =>
                        applyBulletPatch(
                          m.patch!.module_id,
                          m.patch!.entry_id,
                          m.patch!.bullet_id,
                          m.patch!.suggested_text
                        )
                      }
                      className="mt-1.5 rounded bg-[#0f6eb4] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#0d5e9b]"
                    >
                      一键采纳修改
                    </button>
                  </div>
                )}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendChat();
            }}
            className="flex shrink-0 items-center gap-1.5 border-t border-slate-200 p-2.5"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入问题（如：检查项目量化）..."
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="rounded-lg bg-[#0f6eb4] p-2 text-white hover:bg-[#0d5e9b] disabled:opacity-40"
              title="发送"
            >
              {streaming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            </button>
          </form>
        </div>
      )}
    </aside>
  );
};
