import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Flag,
  History,
  Loader2,
  MessageSquareCode,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { MockInterviewSession } from "../../types/career";
import { ChatMarkdown } from "../common/ChatMarkdown";

export function buildInterviewMarkdown(session: MockInterviewSession): string {
  const lines: string[] = [
    `# 模拟面试复盘：${session.company ? `${session.company} · ` : ""}${session.target_role}`,
    "",
    `- 面试强度：${session.difficulty === "hard" ? "大厂深挖" : "标准面试"}`,
    `- 状态：${session.status === "completed" ? "已结束并生成报告" : `第 ${session.current_round}/${session.max_rounds} 轮`}`,
    "",
  ];
  for (const m of session.messages) {
    if (m.role === "interviewer") {
      lines.push(`## 第 ${m.round} 轮提问${m.question_type ? `（${m.question_type}）` : ""}`);
      lines.push("");
      lines.push(m.content);
      lines.push("");
    } else {
      lines.push("### 我的回答");
      lines.push("");
      lines.push(m.content);
      lines.push("");
      if (m.evaluation) {
        const ev = m.evaluation;
        lines.push(
          `> 评分：综合 **${ev.overall}**（技术深度 ${ev.tech_depth} / 表达结构 ${ev.structure} / 证据匹配 ${ev.evidence_match}）`
        );
        if (ev.strengths.length > 0) lines.push(`- 亮点：${ev.strengths.join("；")}`);
        if (ev.gaps.length > 0) lines.push(`- 可补强漏洞：${ev.gaps.join("；")}`);
        if (ev.improved_answer) {
          lines.push("");
          lines.push("**参考示范答法：**");
          lines.push(ev.improved_answer);
        }
        lines.push("");
      }
    }
  }
  if (session.report) {
    const r = session.report;
    lines.push("## 综合面试复盘报告");
    lines.push("");
    lines.push(`- 综合得分：**${r.overall_score} 分**`);
    lines.push(`- 平均技术深度：${r.avg_tech_depth} · 平均表达结构：${r.avg_structure} · 平均证据匹配：${r.avg_evidence_match}`);
    lines.push(`- 结论：${r.verdict}`);
    if (r.top_strengths.length > 0) lines.push(`- 核心优势：${r.top_strengths.join("；")}`);
    if (r.priority_fixes.length > 0) lines.push(`- 优先补齐项：${r.priority_fixes.join("；")}`);
    if (r.recommended_drills.length > 0) lines.push(`- 建议加练方向：${r.recommended_drills.join("；")}`);
  }
  return lines.join("\n");
}

export const MockInterviewModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const preset = useWorkbenchStore((s) => s.mockInterviewPreset);

  const [sessions, setSessions] = useState<MockInterviewSession[]>([]);
  const [activeSession, setActiveSession] = useState<MockInterviewSession | null>(null);
  const [loadingList, setLoadingList] = useState(true);

  // 新建会话表单
  const [company, setCompany] = useState(preset?.company || "");
  const [targetRole, setTargetRole] = useState(preset?.targetRole || activeVersion?.target_role || "");
  const [jdText, setJdText] = useState(preset?.jdText || "");
  const [difficulty, setDifficulty] = useState<"normal" | "hard">("normal");
  const [maxRounds, setMaxRounds] = useState<number>(3);

  // 回答输入与交互状态
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [openImprovedIds, setOpenImprovedIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (preset) {
      setCompany(preset.company || "");
      setTargetRole(preset.targetRole || activeVersion?.target_role || "");
      setJdText(preset.jdText || "");
      setActiveSession(null);
    }
  }, [preset, activeVersion?.target_role]);

  const loadSessions = useCallback(async () => {
    if (!activeVersion) return;
    setLoadingList(true);
    try {
      const list = await api.listMockInterviews(activeVersion.id);
      setSessions(list);
    } catch {
      // ignore
    } finally {
      setLoadingList(false);
    }
  }, [activeVersion]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeSession?.messages.length, activeSession?.status]);

  if (!activeVersion) return null;

  const handleStart = async () => {
    setBusy(true);
    setErrMsg("");
    try {
      const session = await api.startMockInterview(activeVersion.id, {
        company: company.trim(),
        target_role: targetRole.trim() || activeVersion.target_role || "研发工程师",
        jd_text: jdText.trim(),
        difficulty,
        max_rounds: maxRounds,
      });
      setActiveSession(session);
      setSessions((prev) => [session, ...prev.filter((x) => x.id !== session.id)]);
      setAnswer("");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "启动模拟面试失败");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAnswer = async () => {
    if (!activeSession || answer.trim().length < 2 || busy) return;
    setBusy(true);
    setErrMsg("");
    try {
      const updated = await api.answerMockInterview(activeSession.id, answer.trim());
      setActiveSession(updated);
      setSessions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setAnswer("");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "提交回答失败");
    } finally {
      setBusy(false);
    }
  };

  const handleFinishEarly = async () => {
    if (!activeSession || busy) return;
    setBusy(true);
    setErrMsg("");
    try {
      const updated = await api.finishMockInterview(activeSession.id);
      setActiveSession(updated);
      setSessions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "生成报告失败");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await api.deleteMockInterview(id);
      setConfirmDeleteId(null);
      setSessions((prev) => prev.filter((x) => x.id !== id));
      if (activeSession?.id === id) setActiveSession(null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handleCopyMarkdown = async (session: MockInterviewSession) => {
    const md = buildInterviewMarkdown(session);
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      // ignore
    }
    setCopiedMd(true);
    window.setTimeout(() => setCopiedMd(false), 1800);
  };

  const handleExportMarkdown = (session: MockInterviewSession) => {
    const md = buildInterviewMarkdown(session);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const name = `${session.company || "模拟面试"}-${session.target_role}-复盘.md`.replace(/[\\/:*?"<>|]+/g, "_");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const scoreTone = (s: number) =>
    s >= 82
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : s >= 68
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : "bg-rose-50 text-rose-700 border-rose-200";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="mock-interview-modal"
      >
        {/* 头部 */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <MessageSquareCode className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">AI 互动模拟面试官</h2>
            <span className="hidden rounded bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-600 sm:inline">
              基于当前简历：{activeVersion.title}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="切换模拟面试场次"
              value={activeSession?.id || ""}
              onChange={(e) => {
                const picked = sessions.find((s) => s.id === e.target.value) || null;
                setActiveSession(picked);
              }}
              className="max-w-[150px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 md:hidden"
            >
              <option value="">+ 新建面试</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.company ? `${s.company}·` : ""}
                  {s.target_role}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* 左侧历史会话栏 */}
          <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 md:flex">
            <div className="p-2.5">
              <button
                type="button"
                onClick={() => {
                  setActiveSession(null);
                  setErrMsg("");
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
              >
                <Plus className="h-3.5 w-3.5" />
                新建模拟面试
              </button>
            </div>
            <div className="flex items-center gap-1 px-3 pb-1.5 text-[10.5px] font-medium text-slate-500">
              <History className="h-3 w-3" />
              历史场次（{sessions.length}）
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3 rc-scroll">
              {loadingList ? (
                <div className="py-4 text-center text-[11px] text-slate-400">加载中...</div>
              ) : sessions.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11px] text-slate-400">
                  暂无历史练习记录
                </div>
              ) : (
                sessions.map((s) => {
                  const selected = activeSession?.id === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`group flex items-center justify-between rounded-lg border px-2.5 py-2 text-left transition ${
                        selected
                          ? "border-[#0f6eb4] bg-sky-50"
                          : "border-transparent bg-white hover:border-slate-200"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveSession(s)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-[11.5px] font-medium text-slate-800">
                          {s.company ? `${s.company} · ` : ""}
                          {s.target_role}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                          <span>{s.status === "completed" ? "已结束" : `第${s.current_round}/${s.max_rounds}轮`}</span>
                          {s.report && (
                            <span className="font-semibold text-[#0f6eb4] tabular-nums">
                              {s.report.overall_score}分
                            </span>
                          )}
                        </div>
                      </button>
                      {confirmDeleteId === s.id ? (
                        <span className="ml-1 inline-flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteSession(s.id)}
                            className="rounded bg-rose-600 px-1 py-0.5 text-[9.5px] text-white"
                          >
                            删
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[9.5px] text-slate-500"
                          >
                            取消
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.id)}
                          className="ml-1 rounded p-1 text-slate-400 opacity-0 hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                          title="删除记录"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* 右侧主区域 */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {errMsg && (
              <div className="mx-5 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
                {errMsg}
              </div>
            )}

            {!activeSession ? (
              /* 配置发起页 */
              <div className="flex-1 overflow-y-auto p-6 rc-scroll">
                <div className="mx-auto max-w-2xl space-y-5">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      围绕你的真实项目进行多轮深挖演练
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      系统会自动读取当前简历中的项目经历与已绑定的 Git 仓库代码证据，按「项目定位 → 架构权衡 → 线上排障 → 工程复盘」逐轮追问，并在每轮回答后给出三维度评分与改进示范。
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-700">目标岗位</span>
                      <input
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value)}
                        placeholder="如：后端开发 / AI 应用工程师"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0f6eb4]"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-700">目标公司（可选）</span>
                      <input
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder="如：字节跳动 / 阿里 / 某初创公司"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0f6eb4]"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-slate-700">
                      岗位 JD（可选，填入后提问会贴合目标要求）
                    </span>
                    <textarea
                      value={jdText}
                      onChange={(e) => setJdText(e.target.value)}
                      rows={4}
                      placeholder="粘贴岗位描述或任职要求..."
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0f6eb4]"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">面试强度</span>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            ["normal", "标准面试", "重项目思路与权衡"],
                            ["hard", "大厂深挖", "压力追问底层与瓶颈"],
                          ] as const
                        ).map(([id, label, desc]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setDifficulty(id)}
                            className={`rounded-lg border p-2.5 text-left transition ${
                              difficulty === id
                                ? "border-[#0f6eb4] bg-sky-50"
                                : "border-slate-200 hover:border-slate-300"
                            }`}
                          >
                            <div className="text-xs font-semibold text-slate-900">{label}</div>
                            <div className="mt-0.5 text-[10.5px] text-slate-500">{desc}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">面试轮数</span>
                      <div className="flex gap-2">
                        {[3, 4, 5].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setMaxRounds(r)}
                            className={`flex-1 rounded-lg border py-2.5 text-xs font-medium transition ${
                              maxRounds === r
                                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                                : "border-slate-200 text-slate-600 hover:border-slate-300"
                            }`}
                          >
                            {r} 轮
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      data-testid="start-mock-interview-btn"
                      onClick={() => void handleStart()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-5 py-2 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      开始模拟面试
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* 进行中 / 复盘报告视图 */
              <>
                <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <span className="truncate font-semibold text-slate-900">
                      {activeSession.company ? `${activeSession.company} · ` : ""}
                      {activeSession.target_role}
                    </span>
                    <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-700 tabular-nums">
                      {activeSession.status === "completed"
                        ? "已生成评估报告"
                        : `第 ${activeSession.current_round} / ${activeSession.max_rounds} 轮`}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        activeSession.difficulty === "hard"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-sky-50 text-[#0f6eb4]"
                      }`}
                    >
                      {activeSession.difficulty === "hard" ? "大厂深挖" : "标准面试"}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {activeSession.messages.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyMarkdown(activeSession)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                        >
                          {copiedMd ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                          {copiedMd ? "已复制" : "复制复盘"}
                        </button>
                        <button
                          type="button"
                          data-testid="mock-export-md-btn"
                          onClick={() => handleExportMarkdown(activeSession)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="h-3 w-3 text-[#0f6eb4]" />
                          导出复盘 (.md)
                        </button>
                      </>
                    )}
                    {activeSession.status === "in_progress" ? (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid="finish-mock-interview-btn"
                        onClick={() => void handleFinishEarly()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Flag className="h-3 w-3 text-amber-600" />
                        提前结束并生成报告
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveSession(null)}
                        className="shrink-0 rounded-lg border border-[#0f6eb4]/40 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-[#0f6eb4] hover:bg-sky-100"
                      >
                        再练一轮
                      </button>
                    )}
                  </div>
                </div>

                {/* 对话时间线 */}
                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 rc-scroll">
                  {activeSession.messages.map((m) => {
                    if (m.role === "interviewer") {
                      return (
                        <div key={m.id} className="max-w-[85%] space-y-1">
                          <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0f6eb4] text-[10px] font-bold text-white">
                              面
                            </span>
                            <span>面试官</span>
                            {m.question_type && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-600">
                                第 {m.round} 轮 · {m.question_type}
                              </span>
                            )}
                          </div>
                          <div
                            data-testid="mock-interviewer-msg"
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-800"
                          >
                            <ChatMarkdown text={m.content} />
                          </div>
                        </div>
                      );
                    }

                    const ev = m.evaluation;
                    const improvedOpen = !!openImprovedIds[m.id];
                    return (
                      <div key={m.id} className="ml-auto max-w-[88%] space-y-2">
                        <div className="rounded-xl bg-[#0f6eb4] px-3.5 py-2.5 text-xs leading-relaxed text-white whitespace-pre-wrap">
                          {m.content}
                        </div>

                        {ev && (
                          <div
                            data-testid="mock-evaluation-card"
                            className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-800">
                                本轮回答评分
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                  技术深度 {ev.tech_depth}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                  表达结构 {ev.structure}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                  证据匹配 {ev.evidence_match}
                                </span>
                                <span className={`rounded border px-2 py-0.5 font-semibold ${scoreTone(ev.overall)}`}>
                                  综合 {ev.overall}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="rounded-lg bg-emerald-50/70 p-2 text-[11px] text-emerald-900">
                                <div className="mb-1 font-semibold">亮点</div>
                                <ul className="space-y-0.5">
                                  {ev.strengths.map((s, i) => (
                                    <li key={i}>• {s}</li>
                                  ))}
                                </ul>
                              </div>
                              <div className="rounded-lg bg-amber-50/70 p-2 text-[11px] text-amber-900">
                                <div className="mb-1 font-semibold">可补强漏洞</div>
                                <ul className="space-y-0.5">
                                  {ev.gaps.map((g, i) => (
                                    <li key={i}>• {g}</li>
                                  ))}
                                </ul>
                              </div>
                            </div>

                            {ev.improved_answer && (
                              <div className="rounded-lg border border-slate-200 bg-slate-50/80">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenImprovedIds((prev) => ({
                                      ...prev,
                                      [m.id]: !prev[m.id],
                                    }))
                                  }
                                  className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-[#0f6eb4]"
                                >
                                  <span>查看参考示范答法</span>
                                  {improvedOpen ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                {improvedOpen && (
                                  <div className="border-t border-slate-200 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700">
                                    <ChatMarkdown text={ev.improved_answer} />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* 综合面试评估报告 */}
                  {activeSession.status === "completed" && activeSession.report && (
                    <div
                      data-testid="mock-final-report"
                      className="rounded-2xl border border-[#0f6eb4]/30 bg-sky-50/40 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Award className="h-5 w-5 text-[#0f6eb4]" />
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              综合面试复盘报告
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {activeSession.report.verdict}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="rounded-xl border border-[#0f6eb4]/30 bg-white px-3 py-1.5 text-lg font-bold text-[#0f6eb4]">
                            {activeSession.report.overall_score} 分
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center">
                        {[
                          ["平均技术深度", activeSession.report.avg_tech_depth],
                          ["平均表达结构", activeSession.report.avg_structure],
                          ["平均证据匹配", activeSession.report.avg_evidence_match],
                        ].map(([label, val]) => (
                          <div key={String(label)} className="rounded-lg border border-slate-200 bg-white py-2">
                            <div className="text-[10.5px] text-slate-500">{label}</div>
                            <div className="text-sm font-semibold text-slate-900 tabular-nums">
                              {val} 分
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {activeSession.report.top_strengths.length > 0 && (
                          <div className="rounded-xl border border-emerald-200 bg-white p-3 text-[11px]">
                            <div className="mb-1.5 flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              核心优势
                            </div>
                            <ul className="space-y-1 text-slate-700">
                              {activeSession.report.top_strengths.map((s, i) => (
                                <li key={i}>• {s}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        <div className="rounded-xl border border-amber-200 bg-white p-3 text-[11px]">
                          <div className="mb-1.5 font-semibold text-amber-800">优先补齐项</div>
                          <ul className="space-y-1 text-slate-700">
                            {activeSession.report.priority_fixes.map((g, i) => (
                              <li key={i}>• {g}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {activeSession.report.recommended_drills.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px]">
                          <div className="mb-1 font-semibold text-slate-800">建议加练方向</div>
                          <ul className="space-y-0.5 text-slate-600">
                            {activeSession.report.recommended_drills.map((d, i) => (
                              <li key={i}>• {d}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  <div ref={endRef} />
                </div>

                {/* 回答输入区 */}
                {activeSession.status === "in_progress" && (
                  <div className="shrink-0 border-t border-slate-200 bg-white p-3.5">
                    <textarea
                      value={answer}
                      onChange={(e) => setAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                          e.preventDefault();
                          void handleSubmitAnswer();
                        }
                      }}
                      rows={3}
                      data-testid="mock-answer-input"
                      placeholder="按「背景痛点 → 技术选型权衡 → 异常兜底 → 量化结果」作答（Ctrl+Enter 提交）..."
                      className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white"
                    />
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[10.5px] text-slate-400 tabular-nums">
                        {answer.trim().length} 字
                      </span>
                      <button
                        type="button"
                        disabled={busy || answer.trim().length < 2}
                        data-testid="mock-answer-submit-btn"
                        onClick={() => void handleSubmitAnswer()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-40"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        提交回答并评分
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
