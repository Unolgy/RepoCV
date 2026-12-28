import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Minimize2,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { api } from "../../api/client";
import { renderRichInline } from "../../engine/richText";
import { ChatMarkdown } from "../common/ChatMarkdown";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { CopilotChatMessage, CopilotEditOp, L2TrimDiffItem } from "../../types/career";
import type { ResumeDocument, SmartOnePagePlan } from "../../types/resume";

const DEFAULT_COPILOT_MSG: CopilotChatMessage = {
  role: "assistant",
  content:
    "我可以帮你检查简历内容、优化项目描述、调整到合适页数；也可以直接发我本地仓库路径或 GitHub 链接，我会自动读取并写入项目经历。",
};

function chatStorageKey(resumeId: string): string {
  return `repocv_copilot_chat_${resumeId}`;
}

function loadChatHistory(resumeId: string): CopilotChatMessage[] {
  try {
    const raw = window.localStorage.getItem(chatStorageKey(resumeId));
    if (!raw) return [DEFAULT_COPILOT_MSG];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.slice(-30) as CopilotChatMessage[];
    }
  } catch {
    // ignore storage errors
  }
  return [DEFAULT_COPILOT_MSG];
}

function applyOpToDraft(draft: ResumeDocument, op: CopilotEditOp): void {
  if (op.op === "update_basics" && op.field) {
    draft.basics[op.field] = op.suggested_text;
  } else if (op.op === "update_module_content" && op.module_id) {
    const mod = draft.modules.find((m) => m.id === op.module_id);
    if (mod) mod.content = op.suggested_text;
  } else if (op.op === "update_entry_summary" && op.module_id && op.entry_id) {
    const entry = draft.modules
      .find((m) => m.id === op.module_id)
      ?.items.find((it) => it.id === op.entry_id);
    if (entry) entry.summary = op.suggested_text;
  } else if (op.op === "add_bullet" && op.module_id && op.entry_id) {
    const entry = draft.modules
      .find((m) => m.id === op.module_id)
      ?.items.find((it) => it.id === op.entry_id);
    if (entry) {
      entry.bullets.push({
        id: `b_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        text: op.suggested_text,
        fact_refs: [],
        has_unconfirmed: op.suggested_text.includes("【待确认】"),
        slop_warnings: [],
      });
    }
  } else if (op.op === "update_bullet" && op.module_id && op.entry_id && op.bullet_id) {
    const bullet = draft.modules
      .find((m) => m.id === op.module_id)
      ?.items.find((it) => it.id === op.entry_id)
      ?.bullets.find((b) => b.id === op.bullet_id);
    if (bullet) bullet.text = op.suggested_text;
  }
}

export const RightDiagnosticPanel: React.FC = () => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const doc = useResumeStore((s) => s.document);
  const lintReport = useResumeStore((s) => s.lintReport);
  const refreshLint = useResumeStore((s) => s.refreshLint);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const applyExternalDocument = useResumeStore((s) => s.applyExternalDocument);
  const setTargetPages = useResumeStore((s) => s.setTargetPages);
  const loadVault = useVaultStore((s) => s.loadVault);

  const metrics = useWorkbenchStore((s) => s.metrics);
  const focusItem = useWorkbenchStore((s) => s.focusItem);
  const activeModal = useWorkbenchStore((s) => s.activeModal);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const rightWidth = useWorkbenchStore((s) => s.rightWidth);

  const [tab, setTab] = useState<"diag" | "copilot">("diag");
  const [plan, setPlan] = useState<SmartOnePagePlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [l2Diffs, setL2Diffs] = useState<L2TrimDiffItem[]>([]);
  const [l2Loading, setL2Loading] = useState(false);

  // AI 模型就绪状态检测
  const [modelStatus, setModelStatus] = useState<{
    checked: boolean;
    ready: boolean;
    model: string;
  }>({ checked: false, ready: false, model: "" });

  useEffect(() => {
    let cancelled = false;
    void api
      .getSettings()
      .then((res) => {
        if (cancelled) return;
        const isLocal = /localhost|127\.0\.0\.1/.test(res.llm_text.base_url || "");
        const ready = Boolean(res.llm_text.base_url && res.llm_text.model && (res.llm_text.has_api_key || isLocal));
        setModelStatus({ checked: true, ready, model: res.llm_text.model || "" });
      })
      .catch(() => {
        if (!cancelled) setModelStatus({ checked: true, ready: false, model: "" });
      });
    return () => {
      cancelled = true;
    };
  }, [activeModal]);

  // AI 助手对话状态（按 resume_id 持久化隔离，支持随时停止生成）
  const activeResumeId = activeVersion?.id || "";
  const [messages, setMessages] = useState<CopilotChatMessage[]>(() =>
    activeResumeId ? loadChatHistory(activeResumeId) : [DEFAULT_COPILOT_MSG]
  );
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [appliedOpIds, setAppliedOpIds] = useState<string[]>([]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastLoadedResumeRef = useRef<string>(activeResumeId);

  // 切换简历版本时中断正在进行的流并加载对应会话记录
  useEffect(() => {
    if (!activeResumeId) return;
    if (lastLoadedResumeRef.current === activeResumeId) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setAppliedOpIds([]);
    setMessages(loadChatHistory(activeResumeId));
    lastLoadedResumeRef.current = activeResumeId;
  }, [activeResumeId]);

  // 仅保存最近 30 条对话到 localStorage
  useEffect(() => {
    if (!activeResumeId) return;
    try {
      window.localStorage.setItem(
        chatStorageKey(activeResumeId),
        JSON.stringify(messages.slice(-30))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [activeResumeId, messages]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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

  const applyEditOp = (op: CopilotEditOp) => {
    if (appliedOpIds.includes(op.id)) return;
    updateDocument((draft) => {
      applyOpToDraft(draft, op);
    }, true);
    setAppliedOpIds((prev) => [...prev, op.id]);
  };

  const applyAllEditOps = (ops: CopilotEditOp[]) => {
    const pending = ops.filter((o) => !appliedOpIds.includes(o.id));
    if (pending.length === 0) return;
    // 合并为一次原子 updateDocument，确保单次 Ctrl+Z 即可撤回整批建议
    updateDocument((draft) => {
      pending.forEach((op) => applyOpToDraft(draft, op));
    }, true);
    setAppliedOpIds((prev) => [...prev, ...pending.map((o) => o.id)]);
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleClearChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setAppliedOpIds([]);
    setMessages([DEFAULT_COPILOT_MSG]);
    if (activeResumeId) {
      try {
        window.localStorage.removeItem(chatStorageKey(activeResumeId));
      } catch {
        // ignore
      }
    }
  };

  const handleSendChat = async (rawPrompt?: string) => {
    const prompt = (rawPrompt ?? input).trim();
    if (!prompt || streaming) return;
    setInput("");
    const userMsg: CopilotChatMessage = { role: "user", content: prompt };
    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, { role: "assistant", content: "" }]);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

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
          onPatchBatch: (ops) => {
            setMessages((prev) => {
              const copy = [...prev];
              copy[copy.length - 1] = { ...copy[copy.length - 1], patchBatch: ops };
              return copy;
            });
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
          },
          onDocumentUpdated: (payload) => {
            applyExternalDocument(payload.document_json);
            void loadVault();
            setMessages((prev) => {
              const copy = [...prev];
              copy[copy.length - 1] = {
                ...copy[copy.length - 1],
                documentUpdate: {
                  added_title: payload.added_title,
                  bullet_count: payload.bullet_count,
                  repo_name: payload.repo_name,
                  synthesis_mode: payload.synthesis_mode,
                  action: payload.action,
                },
              };
              return copy;
            });
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
          },
          onDone: () => {
            setStreaming(false);
          },
        },
        { signal: controller.signal }
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          const content = last?.content ? `${last.content}\n（已停止生成）` : "（已停止生成）";
          copy[copy.length - 1] = { ...last, content };
          return copy;
        });
      } else {
        setMessages((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = {
            role: "assistant",
            content: err instanceof Error ? err.message : "对话请求失败，请稍后重试。",
          };
          return copy;
        });
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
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
    <aside
      className="flex h-full shrink-0 flex-col border-l border-slate-200 bg-white"
      style={{ width: `${rightWidth}px` }}
      data-testid="right-sidebar"
    >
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
            排版检查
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
            AI 助手
          </button>
        </div>
        {tab === "diag" ? (
          <button
            type="button"
            onClick={() => void refreshLint()}
            className="ml-1 rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            title="重新检测"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            data-testid="copilot-clear-btn"
            onClick={handleClearChat}
            className="ml-1 rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
            title="清空当前简历对话记录"
          >
            <Trash2 className="h-3.5 w-3.5" />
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
                智能一页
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
                {planning ? "测算中..." : "自动微调排版间距"}
              </button>
              {metrics.overflowMm <= 0.5 && metrics.fillPercent > 0 && metrics.fillPercent < 82 && doc && (
                <button
                  type="button"
                  data-testid="golden-stretch-btn"
                  onClick={() => {
                    const s = doc.style;
                    const factor = metrics.fillPercent < 68 ? 1.2 : 1.08;
                    updateStyle(
                      {
                        font_size_pt: Math.min(10.6, Number((s.font_size_pt + (factor > 1.1 ? 0.5 : 0.3)).toFixed(1))),
                        line_height: Math.min(1.62, Number((s.line_height + (factor > 1.1 ? 0.1 : 0.06)).toFixed(2))),
                        section_gap_px: Math.min(18, Math.round(s.section_gap_px + (factor > 1.1 ? 5 : 3))),
                        entry_gap_px: Math.min(14, Math.round(s.entry_gap_px + (factor > 1.1 ? 3 : 2))),
                        margin_top_mm: Math.min(18, Number((s.margin_top_mm + (factor > 1.1 ? 3 : 1.5)).toFixed(1))),
                        margin_bottom_mm: Math.min(17, Number((s.margin_bottom_mm + (factor > 1.1 ? 3 : 1.5)).toFixed(1))),
                      },
                      true
                    );
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100/70"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  一键黄金舒展（目标 88%–94%）
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleLoadL2Diffs()}
                disabled={l2Loading}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {l2Loading && <Loader2 className="h-3 w-3 animate-spin" />}
                查找可精简句子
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
                      : "排版间距已接近最小可读范围（8.2pt），建议精简部分文字内容。"}
                  </div>
                )}
              </div>
            )}

            {l2Diffs.length > 0 && (
              <div className="mt-2.5 space-y-2 border-t border-slate-200 pt-2.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  文字精简建议（{l2Diffs.length}）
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
              <span className="text-xs font-semibold text-slate-800">内容检查</span>
              <span className={`rounded border px-2 py-0.5 text-xs font-semibold tabular-nums ${scoreTone}`}>
                {score} 分
              </span>
            </div>

            {!lintReport || lintReport.issues.length === 0 ? (
              <div className="flex items-start gap-2 rounded-md bg-emerald-50 p-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>内容检查通过，未发现待确认项或异常表述，可直接导出。</span>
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
        /* AI 助手 SSE 流式对话面板 */
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* 当前文本模型状态条 */}
          {modelStatus.checked && (
            <div
              className={`flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[10.5px] ${
                modelStatus.ready
                  ? "border-emerald-100 bg-emerald-50/70 text-emerald-800"
                  : "border-amber-100 bg-amber-50/80 text-amber-800"
              }`}
              data-testid="copilot-model-status"
            >
              <span className="truncate">
                {modelStatus.ready
                  ? `模型就绪：${modelStatus.model}`
                  : "未配置 AI 模型（读仓将用本地代码提炼）"}
              </span>
              <button
                type="button"
                onClick={() => setActiveModal("settings")}
                className="inline-flex shrink-0 items-center gap-0.5 rounded border border-current/25 bg-white/80 px-1.5 py-0.5 text-[10px] font-medium hover:bg-white"
              >
                <Settings className="h-2.5 w-2.5" />
                {modelStatus.ready ? "切换" : "去设置"}
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 p-2.5">
            {["检查简历常见问题", "精简冗长要点", "怎么压缩为一页"].map((quick) => (
              <button
                key={quick}
                type="button"
                onClick={() => void handleSendChat(quick)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10.5px] text-slate-600 hover:border-[#0f6eb4] hover:text-[#0f6eb4]"
              >
                {quick}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setInput("帮我读取仓库 /mnt/d/AI/RepoCV 并自动写入项目经历");
                chatInputRef.current?.focus();
              }}
              className="rounded-full border border-[#0f6eb4]/35 bg-sky-50 px-2.5 py-0.5 text-[10.5px] font-medium text-[#0f6eb4] hover:bg-sky-100/70"
            >
              读取仓库并写入简历
            </button>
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
                {m.role === "assistant" ? (
                  <div data-testid="copilot-assistant-msg">
                    <ChatMarkdown
                      text={
                        m.content || (streaming && idx === messages.length - 1 ? "思考中..." : "")
                      }
                    />
                  </div>
                ) : (
                  <div className="whitespace-pre-wrap">{m.content}</div>
                )}

                {m.citations && m.citations.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-200/70 pt-1.5">
                    {m.citations.slice(0, 3).map((c) => (
                      <span
                        key={c.fact_id}
                        className="rounded bg-white px-1.5 py-0.2 text-[9.5px] text-slate-500 ring-1 ring-slate-200"
                      >
                        来源：{c.title.slice(0, 14)}
                      </span>
                    ))}
                  </div>
                )}

                {m.documentUpdate && (
                  <div
                    className="mt-2 flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[10.5px] text-emerald-800"
                    data-testid="copilot-doc-updated"
                  >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <div>
                      <div className="font-semibold">
                        已自动{m.documentUpdate.action === "updated" ? "更新" : "写入"}当前简历 ·{" "}
                        {m.documentUpdate.added_title}
                      </div>
                      <div className="text-[10px] text-emerald-700">
                        共 {m.documentUpdate.bullet_count} 条要点 · 来源 {m.documentUpdate.repo_name}（支持 Ctrl+Z 撤销）
                      </div>
                    </div>
                  </div>
                )}

                {m.patchBatch && m.patchBatch.length > 0 && (
                  <div className="mt-2 space-y-1.5" data-testid="copilot-patch-batch">
                    {m.patchBatch.length > 1 && (
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-medium text-slate-600">
                          共 {m.patchBatch.length} 项修改建议
                        </span>
                        <button
                          type="button"
                          onClick={() => applyAllEditOps(m.patchBatch!)}
                          className="rounded bg-[#0f6eb4] px-2 py-0.5 font-medium text-white hover:bg-[#0d5e9b]"
                        >
                          全部采纳
                        </button>
                      </div>
                    )}
                    {m.patchBatch.map((op) => {
                      const applied = appliedOpIds.includes(op.id);
                      return (
                        <div
                          key={op.id}
                          className="rounded-lg border border-sky-200 bg-white p-2 text-[10.5px] space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-[#0f6eb4]">{op.label}</span>
                            {applied ? (
                              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.2 text-[9.5px] text-emerald-700">
                                <Check className="h-2.5 w-2.5" />
                                已采纳
                              </span>
                            ) : (
                              <button
                                type="button"
                                data-testid={`apply-op-${op.id}`}
                                onClick={() => applyEditOp(op)}
                                className="rounded bg-[#0f6eb4] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#0d5e9b]"
                              >
                                采纳
                              </button>
                            )}
                          </div>
                          {op.original_text && (
                            <div className="text-slate-400 line-through">
                              {renderRichInline(op.original_text, `op_orig_${op.id}`)}
                            </div>
                          )}
                          <div className="rounded bg-emerald-50/70 px-1.5 py-1 font-medium text-emerald-900">
                            {renderRichInline(op.suggested_text, `op_sug_${op.id}`)}
                          </div>
                          {op.reason && <div className="text-[9.5px] text-slate-500">{op.reason}</div>}
                        </div>
                      );
                    })}
                  </div>
                )}

                {m.patch && (
                  <div className="mt-2 rounded-lg border border-sky-200 bg-white p-2 text-[10.5px]">
                    <div className="font-semibold text-[#0f6eb4]">建议修改：{m.patch.reason}</div>
                    <div className="mt-1 text-slate-700">
                      {renderRichInline(m.patch.suggested_text, `patch_sug_${m.patch.id}`)}
                    </div>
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
              ref={chatInputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="提问，或贴入 GitHub 链接 / 本地仓库路径自动写入..."
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white"
            />
            {streaming ? (
              <button
                type="button"
                data-testid="copilot-stop-btn"
                onClick={handleStopStream}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-2 text-[11px] font-medium text-white hover:bg-rose-700"
                title="停止生成"
              >
                <Square className="h-3 w-3 fill-current" />
                停止
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="rounded-lg bg-[#0f6eb4] p-2 text-white hover:bg-[#0d5e9b] disabled:opacity-40"
                title="发送"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>
        </div>
      )}
    </aside>
  );
};
