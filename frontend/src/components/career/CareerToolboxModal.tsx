import React, { useState } from "react";
import {
  BriefcaseBusiness,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  GitBranch,
  KanbanSquare,
  Loader2,
  MessageSquareText,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  HrOpenerResponse,
  InterviewPrepResponse,
  JdMatchReport,
} from "../../types/career";

export function buildInterviewPrepMarkdown(res: InterviewPrepResponse): string {
  const lines: string[] = ["# 面试深挖防坑题库", ""];
  for (const grp of res.groups) {
    lines.push(`## ${grp.project_title}`);
    if (grp.repo_source_ref) {
      lines.push(`> 项目来源：${grp.repo_source_ref}`);
    }
    lines.push("");
    grp.questions.forEach((q, idx) => {
      lines.push(`### ${idx + 1}. [${q.category}] ${q.question}`);
      lines.push(`- **考察点**：${q.why_asked}`);
      lines.push(`- **应答思路**：${q.answer_framework}`);
      lines.push("");
    });
  }
  return lines.join("\n");
}

type TabId = "jd" | "opener" | "interview";

export const CareerToolboxModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const selectVersion = useResumeStore((s) => s.selectVersion);
  const loadInitial = useResumeStore((s) => s.loadInitial);
  const openMockInterview = useWorkbenchStore((s) => s.openMockInterview);

  const [tab, setTab] = useState<TabId>("jd");
  const [jdText, setJdText] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [targetRole, setTargetRole] = useState(activeVersion?.target_role || "");
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [tipMsg, setTipMsg] = useState("");

  // JD 匹配
  const [matchReport, setMatchReport] = useState<JdMatchReport | null>(null);

  // HR 开场白
  const [companyStyle, setCompanyStyle] = useState<"bigtech" | "startup">("bigtech");
  const [channel, setChannel] = useState<"boss" | "wechat">("boss");
  const [openerRes, setOpenerRes] = useState<HrOpenerResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<"" | "opener" | "backup" | "missing" | "interview">("");

  // 面试追问题库
  const [interviewRes, setInterviewRes] = useState<InterviewPrepResponse | null>(null);
  const [openQKey, setOpenQKey] = useState<string>("");

  if (!activeVersion) return null;

  const flashTip = (msg: string) => {
    setTipMsg(msg);
    setTimeout(() => setTipMsg(""), 2500);
  };

  const handleJdScore = async () => {
    if (jdText.trim().length < 10) {
      setErrMsg("请粘贴至少 10 个字符的目标岗位 JD 内容");
      return;
    }
    setBusy(true);
    setErrMsg("");
    try {
      const report = await api.jdMatch(activeVersion.id, {
        jd_text: jdText.trim(),
        target_role: targetRole.trim(),
      });
      setMatchReport(report);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "评分失败");
    } finally {
      setBusy(false);
    }
  };

  const handleTailor = async (pages: 1 | 2) => {
    if (jdText.trim().length < 10) {
      setErrMsg("请先粘贴岗位要求（JD）");
      return;
    }
    setBusy(true);
    setErrMsg("");
    try {
      const res = await api.tailorResume(activeVersion.id, {
        jd_text: jdText.trim(),
        target_role: targetRole.trim(),
        target_pages: pages,
        create_new_version: true,
      });
      setMatchReport(res.jd_match);
      await loadInitial();
      await selectVersion(res.resume_id);
      flashTip(`已生成「${res.title}」并自动切换`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "生成定制版本失败");
    } finally {
      setBusy(false);
    }
  };

  const handleGenOpener = async () => {
    setBusy(true);
    setErrMsg("");
    try {
      const res = await api.generateHrOpener(activeVersion.id, {
        jd_text: jdText.trim(),
        company_style: companyStyle,
        channel,
      });
      setOpenerRes(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "生成开场白失败");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (key: "opener" | "backup" | "missing" | "interview", text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // ignore
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? "" : cur)), 1800);
  };

  const handleSaveToTracker = async () => {
    if (!activeVersion) return;
    setBusy(true);
    setErrMsg("");
    try {
      await api.createApplication({
        company: companyName.trim() || "目标公司",
        role: targetRole.trim() || activeVersion.target_role || "目标岗位",
        jd_text: jdText.trim(),
        resume_id: activeVersion.id,
        status: "wishlist",
      });
      flashTip("已保存到「投递追踪看板」（待投递）");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "保存到投递看板失败");
    } finally {
      setBusy(false);
    }
  };

  const handleExportInterviewMd = () => {
    if (!interviewRes) return;
    const md = buildInterviewPrepMarkdown(interviewRes);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeVersion.title || "简历"}-面试追问题库.md`.replace(/[\\/:*?"<>|]+/g, "_");
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGenInterview = async () => {
    setBusy(true);
    setErrMsg("");
    try {
      const res = await api.generateInterviewPrep(activeVersion.id, {});
      setInterviewRes(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "生成面试题库失败");
    } finally {
      setBusy(false);
    }
  };

  const dimRows = matchReport
    ? [
        { label: "关键词覆盖", value: matchReport.dimensions.keyword_coverage, color: "bg-[#0f6eb4]" },
        { label: "量化结果占比", value: matchReport.dimensions.quantification_ratio, color: "bg-emerald-600" },
        { label: "排版与规范度", value: matchReport.dimensions.layout_norm, color: "bg-sky-600" },
        { label: "岗位定位相关度", value: matchReport.dimensions.role_relevance, color: "bg-slate-700" },
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 弹窗头部与三标签 */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">求职工具</h2>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
            {(
              [
                ["jd", "岗位匹配", Target],
                ["opener", "打招呼话术", MessageSquareText],
                ["interview", "面试模拟题", Sparkles],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setErrMsg("");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                  tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openMockInterview({
                  targetRole: targetRole.trim() || activeVersion.target_role,
                  jdText: jdText.trim(),
                })
              }
              className="hidden rounded-lg border border-[#0f6eb4]/35 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-[#0f6eb4] hover:bg-sky-100 sm:inline-flex"
            >
              进入 AI 模拟面试
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 rc-scroll">
          {errMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errMsg}
            </div>
          )}
          {tipMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
              {tipMsg}
            </div>
          )}

          {/* 标签 1：JD 匹配 & ATS 评分 */}
          {tab === "jd" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex gap-2">
                  <input
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value)}
                    placeholder="目标岗位名称（如：AI 应用后端工程师）"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleJdScore()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    开始分析
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={jdText}
                  onChange={(e) => setJdText(e.target.value)}
                  placeholder="粘贴目标岗位的职责与任职要求，分析匹配度、缺失关键词与优先展示的项目..."
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed outline-none focus:border-[#0f6eb4]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="目标公司（可选，用于存入投递看板）"
                    className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-[#0f6eb4] sm:max-w-[240px]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="career-save-to-tracker"
                      disabled={busy || jdText.trim().length < 5}
                      onClick={() => void handleSaveToTracker()}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-[#0f6eb4] hover:bg-sky-100 disabled:opacity-40"
                    >
                      <KanbanSquare className="h-3.5 w-3.5" />
                      保存到投递看板
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTailor(1)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      生成 1 页定制版
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTailor(2)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      生成 2 页完整版
                    </button>
                  </div>
                </div>
              </div>

              {matchReport && (
                <div className="space-y-4">
                  {/* 图表优先：总分 KPI + 四维水平条形评分 */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-4">
                      <span className="text-[11px] font-medium text-slate-500">综合匹配分</span>
                      <span className="mt-1 text-4xl font-bold tracking-tight text-slate-900 tabular-nums">
                        {matchReport.overall_score}
                      </span>
                      <span className="mt-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-[#0f6eb4]">
                        {matchReport.overall_score >= 80
                          ? "高度匹配"
                          : matchReport.overall_score >= 60
                          ? "建议针对性补强"
                          : "匹配度偏低"}
                      </span>
                    </div>

                    <div className="col-span-2 space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
                      {dimRows.map((d) => (
                        <div key={d.label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-600">{d.label}</span>
                            <span className="font-semibold text-slate-900 tabular-nums">{d.value}%</span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${d.color}`}
                              style={{ width: `${d.value}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 命中与缺失关键词 */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="mb-2 text-xs font-semibold text-slate-800">
                        已命中关键词（{matchReport.matched_keywords.length}）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {matchReport.matched_keywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                          >
                            {kw}
                          </span>
                        ))}
                        {matchReport.matched_keywords.length === 0 && (
                          <span className="text-xs text-slate-400">暂无直接命中</span>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-800">
                          缺失关键词（{matchReport.missing_keywords.length}）
                        </div>
                        {matchReport.missing_keywords.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void copyText("missing", matchReport.missing_keywords.join("、"))}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-600 hover:bg-slate-50"
                          >
                            {copiedKey === "missing" ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedKey === "missing" ? "已复制" : "复制"}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {matchReport.missing_keywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                          >
                            {kw}
                          </span>
                        ))}
                        {matchReport.missing_keywords.length === 0 && (
                          <span className="text-xs text-emerald-600">核心关键词均已覆盖</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Top-3 事实库项目排序推荐 */}
                  {matchReport.top_projects.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="mb-2 text-xs font-semibold text-slate-800">
                        建议优先展示的项目
                      </div>
                      <div className="space-y-2">
                        {matchReport.top_projects.map((p, idx) => (
                          <div
                            key={p.fact_id}
                            className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">
                                {idx + 1}. {p.title}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-600">{p.reason}</div>
                              {p.source_ref && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-slate-400">
                                  <GitBranch className="h-3 w-3" />
                                  {p.source_ref}
                                </div>
                              )}
                            </div>
                            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0f6eb4] ring-1 ring-sky-200 tabular-nums">
                              {p.relevance_score} 分
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 优化建议 */}
                  {matchReport.suggestions.length > 0 && (
                    <ul className="space-y-1 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700">
                      {matchReport.suggestions.map((s, i) => (
                        <li key={i}>• {s}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 标签 2：Boss 直聘 / 微信 HR 开场白 */}
          {tab === "opener" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="flex items-center gap-1">
                    <span className="text-slate-500">口吻：</span>
                    {(
                      [
                        ["bigtech", "专业克制"],
                        ["startup", "直接务实"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setCompanyStyle(k)}
                        className={`rounded-md px-2.5 py-1 font-medium ${
                          companyStyle === k
                            ? "bg-slate-900 text-white"
                            : "border border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-slate-500">渠道：</span>
                    {(
                      [
                        ["boss", "Boss 直聘"],
                        ["wechat", "微信"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setChannel(k)}
                        className={`rounded-md px-2.5 py-1 font-medium ${
                          channel === k
                            ? "bg-[#0f6eb4] text-white"
                            : "border border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGenOpener()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  生成话术
                </button>
              </div>

              {openerRes && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">
                        推荐话术（{openerRes.char_count} 字）
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyText("opener", openerRes.opener_text)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                      >
                        {copiedKey === "opener" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === "opener" ? "已复制" : "一键复制"}
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-800">
                      {openerRes.opener_text}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">备选简明自我介绍</span>
                      <button
                        type="button"
                        data-testid="career-copy-backup-intro"
                        onClick={() => void copyText("backup", openerRes.self_intro_backup)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                      >
                        {copiedKey === "backup" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === "backup" ? "已复制" : "一键复制"}
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-600">
                      {openerRes.self_intro_backup}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 标签 3：面试深挖题库 */}
          {tab === "interview" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
                <p className="text-xs text-slate-600">
                  根据当前简历中的项目经历，为每个核心项目生成 3 道常见面试追问题及回答思路。
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  {interviewRes && (
                    <>
                      <button
                        type="button"
                        onClick={() => void copyText("interview", buildInterviewPrepMarkdown(interviewRes))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        {copiedKey === "interview" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedKey === "interview" ? "已复制" : "复制全部题库"}
                      </button>
                      <button
                        type="button"
                        data-testid="career-export-interview-md"
                        onClick={handleExportInterviewMd}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5 text-[#0f6eb4]" />
                        导出题库 (.md)
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGenInterview()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    生成面试题
                  </button>
                </div>
              </div>

              {interviewRes?.groups.map((grp, gIdx) => (
                <div key={grp.project_title} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">{grp.project_title}</h3>
                    {grp.repo_source_ref && (
                      <span className="truncate text-[10.5px] text-slate-400">
                        项目来源：{grp.repo_source_ref}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {grp.questions.map((q, qIdx) => {
                      const key = `${gIdx}_${qIdx}`;
                      const opened = openQKey === key;
                      return (
                        <div key={key} className="rounded-lg border border-slate-200 bg-slate-50/60">
                          <button
                            type="button"
                            onClick={() => setOpenQKey(opened ? "" : key)}
                            className="flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left"
                          >
                            <div className="min-w-0">
                              <span className="mr-1.5 rounded bg-sky-50 px-1.5 py-0.2 text-[10px] font-medium text-[#0f6eb4]">
                                {q.category}
                              </span>
                              <span className="text-xs font-medium text-slate-800">{q.question}</span>
                            </div>
                            {opened ? (
                              <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            )}
                          </button>
                          {opened && (
                            <div className="space-y-1.5 border-t border-slate-200 bg-white px-3 py-2.5 text-[11.5px] leading-relaxed text-slate-600">
                              <div>
                                <span className="font-semibold text-slate-800">考察点：</span>
                                {q.why_asked}
                              </div>
                              <div>
                                <span className="font-semibold text-slate-800">应答思路：</span>
                                {q.answer_framework}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
