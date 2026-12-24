import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  AutomationLevel,
  DiscoveredJob,
  HrConversation,
  HrMessage,
  IncomingHrMessageResponse,
  JobPreference,
  PilotStatusResponse,
  ProjectPitchCard,
} from "../../types/pilot";

type PilotTab = "strategy" | "pitches" | "jobs" | "chat";

const TIER_STYLES: Record<string, string> = {
  S: "bg-emerald-50 text-emerald-700 border-emerald-200",
  A: "bg-sky-50 text-[#0f6eb4] border-sky-200",
  B: "bg-slate-100 text-slate-600 border-slate-200",
  skip: "bg-rose-50 text-rose-600 border-rose-200",
};

const RISK_LABELS: Record<string, { text: string; cls: string }> = {
  green: { text: "常规可发", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  yellow: { text: "建议确认", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  red: { text: "已暂停，等你回复", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const PERSONA_LABELS: Record<string, string> = {
  hr: "HR 招聘专员",
  tech_lead: "技术主管 / 架构师",
  headhunter: "猎头顾问",
};

async function copyText(val: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(val);
      return;
    } catch {
      // fallback
    }
  }
  const ta = document.createElement("textarea");
  ta.value = val;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

const listToText = (arr?: string[]) => (arr || []).join("、");
const textToList = (s: string) =>
  s
    .split(/[、,，\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export const JobPilotModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const versions = useResumeStore((s) => s.versions);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);

  const [tab, setTab] = useState<PilotTab>("strategy");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [status, setStatus] = useState<PilotStatusResponse | null>(null);
  const [token, setToken] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [extInstalled, setExtInstalled] = useState(false);
  const [pairHint, setPairHint] = useState("");

  const [pref, setPref] = useState<JobPreference | null>(null);
  const [rolesInput, setRolesInput] = useState("");
  const [citiesInput, setCitiesInput] = useState("");
  const [excludeKwInput, setExcludeKwInput] = useState("");
  const [excludeCompInput, setExcludeCompInput] = useState("");

  const [pitches, setPitches] = useState<ProjectPitchCard[]>([]);
  const [jobs, setJobs] = useState<DiscoveredJob[]>([]);
  const [tierCounts, setTierCounts] = useState<Record<string, number>>({});
  const [tierFilter, setTierFilter] = useState("all");

  // 快速分析岗位表单
  const [showAnalyze, setShowAnalyze] = useState(false);
  const [jCompany, setJCompany] = useState("");
  const [jCompanyIntro, setJCompanyIntro] = useState("");
  const [jTitle, setJTitle] = useState("");
  const [jCity, setJCity] = useState("杭州");
  const [jSalary, setJSalary] = useState("20-30K");
  const [jHrActive, setJHrActive] = useState("刚刚活跃");
  const [jJd, setJJd] = useState("");
  const [askCompanyQuestion, setAskCompanyQuestion] = useState(true);
  const [openerModes, setOpenerModes] = useState<Record<string, "llm">>({});

  // 对话台与模拟器
  const [convs, setConvs] = useState<HrConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<HrMessage[]>([]);
  const [simCompany, setSimCompany] = useState("示例科技");
  const [simCompanyIntro, setSimCompanyIntro] = useState("");
  const [simTitle, setSimTitle] = useState("后端 / AI 应用开发");
  const [simJd, setSimJd] = useState("");
  const [simHrName, setSimHrName] = useState("陈先生");
  const [simHrTitle, setSimHrTitle] = useState("招聘专员");
  const [simMsg, setSimMsg] = useState("");
  const [lastDecision, setLastDecision] = useState<IncomingHrMessageResponse | null>(null);

  const flash = (msg: string) => {
    setErrorMsg("");
    setNotice(msg);
    setTimeout(() => setNotice((c) => (c === msg ? "" : c)), 2500);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [st, tok, pr, pi, jb, cv] = await Promise.all([
        api.getPilotStatus("boss"),
        api.getPilotToken().catch(() => ({ token: "" })),
        api.getPilotPreferences(),
        api.listPilotPitches(),
        api.listPilotJobs("all"),
        api.listPilotConversations(),
      ]);
      setStatus(st);
      setToken(tok.token);
      setPref(pr);
      setRolesInput(listToText(pr.target_roles_json));
      setCitiesInput(listToText(pr.target_cities_json));
      setExcludeKwInput(listToText(pr.exclude_keywords_json));
      setExcludeCompInput(listToText(pr.exclude_companies_json));
      setPitches(pi);
      setJobs(jb.items);
      setTierCounts(jb.counts_by_tier);
      setConvs(cv);
      if (cv.length > 0 && !activeConvId) {
        setActiveConvId(cv[0].id);
        const detail = await api.getPilotConversation(cv[0].id);
        setMessages(detail.messages);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载求职控制台失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || !event.data || typeof event.data !== "object") return;
      const d = event.data as { type?: string; installed?: boolean; ok?: boolean; error?: string };
      if (d.type === "REPOCV_PONG_EXTENSION" && d.installed) {
        setExtInstalled(true);
      } else if (d.type === "REPOCV_PAIR_ACK") {
        if (d.ok) {
          setExtInstalled(true);
          setPairHint("Chrome 扩展配对成功 ✓");
          flash("Chrome 扩展已一键配对成功");
        } else {
          setPairHint(`配对失败：${d.error || "请检查后端状态"}`);
        }
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "REPOCV_PING_EXTENSION" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePairExtension = () => {
    if (!token) return;
    setPairHint("正在连接 Chrome 扩展...");
    let acked = false;
    const onOnce = (ev: MessageEvent) => {
      const d = ev.data as { type?: string };
      if (d?.type === "REPOCV_PAIR_ACK") {
        acked = true;
        window.removeEventListener("message", onOnce);
      }
    };
    window.addEventListener("message", onOnce);
    window.postMessage(
      {
        type: "REPOCV_PAIR_EXTENSION",
        backendUrl: "http://127.0.0.1:8765",
        token,
      },
      window.location.origin
    );
    window.setTimeout(() => {
      window.removeEventListener("message", onOnce);
      if (!acked) {
        setPairHint(
          "未检测到扩展：请在 Chrome 打开 chrome://extensions → 开启开发者模式 → 加载已解压的扩展程序，选择 RepoCV/extension/dist"
        );
      }
    }, 1500);
  };

  const refreshJobs = async (nextTier = tierFilter) => {
    const jb = await api.listPilotJobs(nextTier);
    setJobs(jb.items);
    setTierCounts(jb.counts_by_tier);
  };

  const refreshStatus = async () => {
    const st = await api.getPilotStatus("boss");
    setStatus(st);
  };

  const handleSavePrefs = async () => {
    if (!pref) return;
    setBusy("save_pref");
    try {
      const updated = await api.updatePilotPreferences({
        automation_level: pref.automation_level,
        auto_greet_min_score: pref.auto_greet_min_score,
        yellow_auto_send_sec: pref.yellow_auto_send_sec,
        target_roles_json: textToList(rolesInput),
        target_cities_json: textToList(citiesInput),
        salary_min_k: pref.salary_min_k,
        exclude_keywords_json: textToList(excludeKwInput),
        exclude_companies_json: textToList(excludeCompInput),
        min_hr_active_days: pref.min_hr_active_days,
        availability_text: pref.availability_text,
        salary_expectation_text: pref.salary_expectation_text,
        daily_greet_limit: pref.daily_greet_limit,
        hourly_greet_limit: pref.hourly_greet_limit,
        active_hours_start: pref.active_hours_start,
        active_hours_end: pref.active_hours_end,
        default_resume_id: pref.default_resume_id,
        boss_attachment_map_json: pref.boss_attachment_map_json,
      });
      setPref(updated);
      await refreshStatus();
      flash("求职设置已保存");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "保存策略失败");
    } finally {
      setBusy("");
    }
  };

  const handleGeneratePitches = async () => {
    setBusy("gen_pitches");
    try {
      const list = await api.generatePilotPitches({ use_llm: true, force_refresh: true });
      setPitches(list);
      await refreshStatus();
      flash(`已生成 ${list.length} 张 4 层项目讲解卡`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "生成项目讲解卡失败");
    } finally {
      setBusy("");
    }
  };

  const handleSavePitch = async (card: ProjectPitchCard) => {
    setBusy(`save_pitch:${card.id}`);
    try {
      const updated = await api.updatePilotPitch(card.id, {
        pitch_15s: card.pitch_15s,
        pitch_60s: card.pitch_60s,
        deep_dive: card.deep_dive,
        honest_boundary: card.honest_boundary,
        verified_by_user: card.verified_by_user,
      });
      setPitches((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      flash(`「${updated.project_name}」讲解卡已保存`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "保存讲解卡失败");
    } finally {
      setBusy("");
    }
  };

  const handleDeletePitch = async (id: string) => {
    await api.deletePilotPitch(id);
    setPitches((prev) => prev.filter((p) => p.id !== id));
    await refreshStatus();
  };

  const handleAnalyzeSampleJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jCompany.trim() || !jTitle.trim() || !jJd.trim()) {
      setErrorMsg("请填写公司、岗位名和 JD 正文");
      return;
    }
    setBusy("analyze_job");
    try {
      await api.analyzePilotJob({
        company: jCompany.trim(),
        company_intro: jCompanyIntro.trim(),
        title: jTitle.trim(),
        city: jCity.trim(),
        salary_raw: jSalary.trim(),
        hr_active_text: jHrActive.trim(),
        jd_text: jJd.trim(),
        source_channel: "manual",
      });
      setShowAnalyze(false);
      setJCompanyIntro("");
      setJJd("");
      await Promise.all([refreshJobs("all"), refreshStatus()]);
      setTierFilter("all");
      flash("岗位已完成 L1+L2 匹配评估并加入岗位池");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "评估岗位失败");
    } finally {
      setBusy("");
    }
  };

  const handleGenOpener = async (jobId: string) => {
    setBusy(`opener:${jobId}`);
    try {
      const res = await api.generatePilotOpener(jobId, {
        tone: "pragmatic",
        ask_company_question: askCompanyQuestion,
        use_llm: true,
      });
      setJobs((prev) =>
        prev.map((j) => (j.id === jobId ? { ...j, opener_draft: res.opener_text } : j))
      );
      if (res.generation_mode) {
        setOpenerModes((prev) => ({ ...prev, [jobId]: res.generation_mode! }));
      }
      flash(res.should_auto_greet ? "AI已生成开场白（满足自动打招呼条件）" : "AI已生成开场白");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "生成开场白失败");
    } finally {
      setBusy("");
    }
  };

  const handleSyncApp = async (job: DiscoveredJob) => {
    setBusy(`sync:${job.id}`);
    try {
      const res = await api.syncPilotJobApplication(job.id, {
        opener_text: job.opener_draft,
        action_type: "greet_sent",
      });
      setJobs((prev) => prev.map((j) => (j.id === job.id ? res.job : j)));
      await refreshStatus();
      flash("已同步至「投递追踪看板」并计入今日频控");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "同步看板失败");
    } finally {
      setBusy("");
    }
  };

  const selectConv = async (convId: string) => {
    setActiveConvId(convId);
    setLastDecision(null);
    const detail = await api.getPilotConversation(convId);
    setMessages(detail.messages);
  };

  const handleSimulateIncoming = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simMsg.trim()) return;
    setBusy("sim_msg");
    try {
      const res = await api.sendIncomingHrMessage({
        conversation_id: undefined,
        company: simCompany.trim() || "示例科技",
        company_intro: simCompanyIntro.trim(),
        job_title: simTitle.trim() || "后端 / AI 应用开发",
        jd_text: simJd.trim(),
        hr_name: simHrName.trim() || "HR",
        hr_title: simHrTitle.trim(),
        message_text: simMsg.trim(),
        use_llm: true,
      });
      setLastDecision(res);
      setSimMsg("");
      const [list, detail] = await Promise.all([
        api.listPilotConversations(),
        api.getPilotConversation(res.conversation.id),
      ]);
      setConvs(list);
      setActiveConvId(res.conversation.id);
      setMessages(detail.messages);
      await refreshStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "模拟分析失败");
    } finally {
      setBusy("");
    }
  };

  const handleAcceptReply = async (content: string) => {
    if (!activeConvId) return;
    setBusy("send_reply");
    try {
      await api.replyPilotConversation(activeConvId, content, "manual_sent");
      const [list, detail] = await Promise.all([
        api.listPilotConversations(),
        api.getPilotConversation(activeConvId),
      ]);
      setConvs(list);
      setMessages(detail.messages);
      setLastDecision(null);
      await refreshStatus();
      flash("已记录回复并解除该会话暂停状态");
    } finally {
      setBusy("");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="job-pilot-modal"
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-[#0f6eb4]">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Boss 自动求职控制台
              </h2>
              <p className="text-[11px] text-slate-500">
                统一管理求职偏好、项目话术、岗位筛选打分与 HR 回复建议（网页扩展共用）
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {status && (
              <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 sm:inline-flex">
                今日 {status.quota.today_greeted}/{status.quota.daily_limit} · 本小时{" "}
                {status.quota.hour_greeted}/{status.quota.hourly_limit}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 导航 Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50/70 px-5 pt-2">
          {(
            [
              ["strategy", "求职设置", Target],
              ["pitches", `项目讲解话术 (${pitches.length})`, Sparkles],
              ["jobs", `候选岗位 (${jobs.length})`, Bot],
              [
                "chat",
                `HR 对话${
                  status?.paused_conversation_count ? ` (${status.paused_conversation_count} 待处理)` : ""
                }`,
                MessageSquare,
              ],
            ] as Array<[PilotTab, string, React.FC<{ className?: string }>]>
          ).map(([k, lbl, Icon]) => (
            <button
              key={k}
              type="button"
              data-testid={`pilot-tab-${k}`}
              onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 rounded-t-lg border px-3.5 py-2 text-xs font-medium transition ${
                tab === k
                  ? "border-b-0 border-slate-200 bg-white text-[#0f6eb4]"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {lbl}
            </button>
          ))}
        </div>

        {(notice || errorMsg || (status && status.llm_configured === false)) && (
          <div className="space-y-1.5 px-5 pt-2.5">
            {status && status.llm_configured === false && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <span>
                  尚未配置文本大模型：话术、开场白和HR回复均已改为纯AI读取你的资料实时生成，请先配置模型。
                </span>
                <button
                  type="button"
                  data-testid="pilot-goto-settings"
                  onClick={() => setActiveModal("settings")}
                  className="shrink-0 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
                >
                  去设置配置AI模型
                </button>
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-700">
                {notice}
              </div>
            )}
            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
                {errorMsg}
              </div>
            )}
          </div>
        )}

        {/* 主体内容 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 rc-scroll">
          {loading || !pref ? (
            <div className="flex items-center justify-center py-16 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载求职控制台...
            </div>
          ) : tab === "strategy" ? (
            <div className="space-y-4">
              {/* 自动化等级 */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {(
                  [
                    ["L1", "L1 仅生成草稿", "自动筛选岗位并生成开场白与回复草稿，发送全部由你手动确认。"],
                    ["L2", "L2 半自动辅助", "达标岗位自动整理进列表并准备好开场白，聊天按风险分级提示，推荐默认开启。"],
                    ["L3", "L3 常规消息自动回", "限频内自动回复要简历、问到岗时间等常规问题；谈薪、约面和没写过的技能一律暂停等你处理。"],
                  ] as Array<[AutomationLevel, string, string]>
                ).map(([lvl, title, desc]) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setPref({ ...pref, automation_level: lvl })}
                    className={`rounded-xl border p-3 text-left transition ${
                      pref.automation_level === lvl
                        ? "border-[#0f6eb4] bg-sky-50/70 ring-1 ring-[#0f6eb4]/25"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900">{title}</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{desc}</p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">目标岗位关键词（逗号/顿号分隔）</span>
                  <input
                    value={rolesInput}
                    onChange={(e) => setRolesInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">期望城市（留空不限）</span>
                  <input
                    value={citiesInput}
                    onChange={(e) => setCitiesInput(e.target.value)}
                    placeholder="如：杭州、上海"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">黑名单关键词（命中直接过滤）</span>
                  <input
                    value={excludeKwInput}
                    onChange={(e) => setExcludeKwInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">屏蔽公司名</span>
                  <input
                    value={excludeCompInput}
                    onChange={(e) => setExcludeCompInput(e.target.value)}
                    placeholder="可选"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">到岗 / 实习时间说明（供 AI 如实回复）</span>
                  <input
                    value={pref.availability_text}
                    onChange={(e) => setPref({ ...pref, availability_text: e.target.value })}
                    placeholder="如：2026 届本科，随时到岗，可实习 6 个月"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">薪资预期说明（仅作参考草稿，不会自动发送）</span>
                  <input
                    value={pref.salary_expectation_text}
                    onChange={(e) => setPref({ ...pref, salary_expectation_text: e.target.value })}
                    placeholder="如：期望 20-25K，看岗位职责综合评估"
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 md:grid-cols-5">
                <label className="space-y-1 text-[11px]">
                  <span className="text-slate-600">自动投递分数线</span>
                  <input
                    type="number"
                    min={40}
                    max={98}
                    value={pref.auto_greet_min_score}
                    onChange={(e) =>
                      setPref({ ...pref, auto_greet_min_score: Number(e.target.value) || 75 })
                    }
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="text-slate-600">最低月薪 (K)</span>
                  <input
                    type="number"
                    min={0}
                    value={pref.salary_min_k}
                    onChange={(e) => setPref({ ...pref, salary_min_k: Number(e.target.value) || 0 })}
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="text-slate-600">HR 活跃门槛 (天)</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={pref.min_hr_active_days}
                    onChange={(e) =>
                      setPref({ ...pref, min_hr_active_days: Number(e.target.value) || 14 })
                    }
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="text-slate-600">每日打招呼上限</span>
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={pref.daily_greet_limit}
                    onChange={(e) =>
                      setPref({ ...pref, daily_greet_limit: Number(e.target.value) || 35 })
                    }
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="text-slate-600">每小时上限</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={pref.hourly_greet_limit}
                    onChange={(e) =>
                      setPref({ ...pref, hourly_greet_limit: Number(e.target.value) || 10 })
                    }
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                </label>
              </div>

              {/* Boss 附件简历映射 */}
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-800">
                  Boss 附件简历文件名映射（HR 要简历时自动推荐发送哪份）
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {versions.map((v) => (
                    <div key={v.id} className="flex items-center gap-2 text-xs">
                      <span className="w-40 truncate text-slate-600" title={v.title}>
                        {v.title}
                      </span>
                      <input
                        value={pref.boss_attachment_map_json?.[v.id] || ""}
                        onChange={(e) =>
                          setPref({
                            ...pref,
                            boss_attachment_map_json: {
                              ...(pref.boss_attachment_map_json || {}),
                              [v.id]: e.target.value,
                            },
                          })
                        }
                        placeholder="如：后端开发-最新.pdf"
                        className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* 本地扩展配对 Token */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#0f6eb4]" />
                    <span className="font-medium text-slate-700">Chrome 扩展配对码</span>
                    <code className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
                      {token ? `${token.slice(0, 12)}****${token.slice(-4)}` : "未生成"}
                    </code>
                    {extInstalled && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                        扩展已就绪
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="pilot-pair-extension"
                      onClick={handlePairExtension}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                    >
                      一键配对 Chrome 扩展
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!token) return;
                        void copyText(token);
                        setCopiedKey("token");
                        setTimeout(() => setCopiedKey(""), 1600);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === "token" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === "token" ? "已复制" : "复制"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void api.rotatePilotToken().then((r) => {
                          setToken(r.token);
                          flash("配对凭证已重置");
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                    >
                      <RefreshCw className="h-3 w-3" />
                      重置
                    </button>
                    <button
                      type="button"
                      data-testid="pilot-save-prefs"
                      disabled={busy === "save_pref"}
                      onClick={() => void handleSavePrefs()}
                      className="rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
                    >
                      {busy === "save_pref" ? "保存中..." : "保存设置"}
                    </button>
                  </div>
                </div>
                {pairHint && (
                  <div className="rounded-md bg-white px-2.5 py-1.5 text-[11px] text-slate-600 ring-1 ring-slate-200">
                    {pairHint}
                  </div>
                )}
              </div>
            </div>
          ) : tab === "pitches" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="text-xs text-slate-600">
                  预先把简历项目与 Git 仓库证据编译为 4 档纯文本讲法，聊天时严格引用、绝不瞎编或带 Markdown 星号。
                </div>
                <button
                  type="button"
                  data-testid="pilot-generate-pitches"
                  disabled={busy === "gen_pitches"}
                  onClick={() => void handleGeneratePitches()}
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
                          onClick={() => void handleSavePitch(card)}
                          className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePitch(card.id)}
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
          ) : tab === "jobs" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(["all", "S", "A", "B", "skip"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setTierFilter(t);
                        void refreshJobs(t);
                      }}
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
                  onSubmit={handleAnalyzeSampleJob}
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
                            onClick={() => void handleGenOpener(j.id)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                          >
                            {busy === `opener:${j.id}` ? "生成中..." : "生成开场白"}
                          </button>
                          <button
                            type="button"
                            disabled={busy === `sync:${j.id}`}
                            onClick={() => void handleSyncApp(j)}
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
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-12">
              {/* 左侧会话列表 */}
              <div className="space-y-2 md:col-span-4">
                <div className="text-[11px] font-semibold text-slate-500">
                  HR 会话队列（{convs.length}）
                </div>
                {convs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-400">
                    暂无会话，在右侧直接模拟一条 HR 消息测试
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {convs.map((c) => {
                      const rk = RISK_LABELS[c.risk_level] || RISK_LABELS.green;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => void selectConv(c.id)}
                          className={`w-full rounded-xl border p-2.5 text-left transition ${
                            activeConvId === c.id
                              ? "border-[#0f6eb4] bg-sky-50/50"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs font-semibold text-slate-900">
                              {c.company} · {c.hr_name}
                            </span>
                            <span className={`shrink-0 rounded border px-1.5 py-0.2 text-[9.5px] ${rk.cls}`}>
                              {c.risk_level === "red" ? "待处理" : c.risk_level === "yellow" ? "待确认" : "常规"}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-slate-500">
                            <span>{PERSONA_LABELS[c.hr_persona] || "HR"}</span>
                            <span>·</span>
                            <span className="truncate">{c.job_title}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 右侧消息流与模拟器 */}
              <div className="space-y-3 md:col-span-8">
                <form
                  onSubmit={handleSimulateIncoming}
                  className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="text-[11px] font-semibold text-slate-700">
                    模拟 HR 或技术面试官发消息（测试回复效果）
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <input
                      value={simCompany}
                      onChange={(e) => setSimCompany(e.target.value)}
                      placeholder="公司"
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                    <input
                      value={simTitle}
                      onChange={(e) => setSimTitle(e.target.value)}
                      placeholder="岗位"
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                    <input
                      value={simHrName}
                      onChange={(e) => setSimHrName(e.target.value)}
                      placeholder="称呼"
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                    <select
                      value={simHrTitle}
                      onChange={(e) => setSimHrTitle(e.target.value)}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="招聘专员">HR 招聘专员</option>
                      <option value="技术总监 / 后端架构师">技术总监 / 架构师</option>
                      <option value="猎头顾问">猎头顾问</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <input
                      value={simCompanyIntro}
                      onChange={(e) => setSimCompanyIntro(e.target.value)}
                      placeholder="公司简介（可选，AI 结合业务回答）"
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                    <input
                      value={simJd}
                      onChange={(e) => setSimJd(e.target.value)}
                      placeholder="岗位 JD 摘要（可选）"
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      data-testid="pilot-sim-input"
                      value={simMsg}
                      onChange={(e) => setSimMsg(e.target.value)}
                      placeholder="如：方便发一份简历吗？ / 你那个 PulseTrace 架构怎么做的？ / 周四下午3点腾讯会议一面方便吗？"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                    />
                    <button
                      type="submit"
                      data-testid="pilot-sim-submit"
                      disabled={busy === "sim_msg"}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      分析
                    </button>
                  </div>
                </form>

                {lastDecision && (
                  <div
                    data-testid="pilot-decision-card"
                    className={`space-y-2 rounded-xl border p-3 ${
                      lastDecision.risk_level === "red"
                        ? "border-rose-300 bg-rose-50/70"
                        : lastDecision.risk_level === "yellow"
                        ? "border-amber-300 bg-amber-50/70"
                        : "border-emerald-200 bg-emerald-50/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {lastDecision.risk_level === "red" ? (
                        <ShieldAlert className="h-4 w-4 text-rose-600" />
                      ) : lastDecision.risk_level === "yellow" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      )}
                      <span className="font-semibold text-slate-900">
                        {RISK_LABELS[lastDecision.risk_level]?.text}
                      </span>
                      <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10.5px] text-slate-600">
                        角色：{PERSONA_LABELS[lastDecision.persona]}
                      </span>
                      {lastDecision.generation_mode === "llm" && (
                        <span
                          data-testid="pilot-generation-mode"
                          className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800"
                        >
                          AI生成
                        </span>
                      )}
                      <span className="text-[11px] text-slate-600">{lastDecision.risk_reason}</span>
                    </div>

                    {lastDecision.extracted_interview?.raw_time_hint && (
                      <div className="rounded bg-white px-2.5 py-1.5 text-[11px] text-rose-700">
                        已提取约面时间：{lastDecision.extracted_interview.raw_time_hint}
                        {lastDecision.extracted_interview.meeting_tool
                          ? `（${lastDecision.extracted_interview.meeting_tool}）`
                          : ""}
                      </div>
                    )}

                    {lastDecision.cited_sources.length > 0 && (
                      <div className="text-[10.5px] text-slate-500">
                        证据来源：{lastDecision.cited_sources.join(" · ")}
                      </div>
                    )}

                    {lastDecision.reply_options.length === 0 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <span>
                          {lastDecision.ai_error || "尚未配置文本大模型，请先在设置中配置后再生成回复。"}
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveModal("settings")}
                          className="shrink-0 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
                        >
                          去设置配置AI模型
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {lastDecision.reply_options.map((opt, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-200 bg-white p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-700">{opt.label}</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  void copyText(opt.content);
                                  flash("回复已复制");
                                }}
                                className="rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-600 hover:bg-slate-50"
                              >
                                复制
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleAcceptReply(opt.content)}
                                className="rounded bg-slate-900 px-2 py-0.5 text-[10.5px] text-white hover:bg-slate-800"
                              >
                                采纳并标记已回
                              </button>
                            </div>
                          </div>
                          <div className="mt-1.5 space-y-1">
                            {opt.bubbles.map((bub, bi) => (
                              <div
                                key={bi}
                                className="rounded bg-slate-50 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-slate-800"
                              >
                                {bub}
                              </div>
                            ))}
                          </div>
                        </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {messages.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
                    <div className="text-[11px] font-semibold text-slate-500">当前会话记录</div>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto rc-scroll">
                      {messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-lg px-2.5 py-1.5 text-[11.5px] ${
                            m.sender === "hr"
                              ? "bg-slate-100 text-slate-800"
                              : m.sender === "me"
                              ? "ml-8 bg-sky-50 text-[#0f6eb4]"
                              : "mr-4 border border-dashed border-slate-200 bg-white text-slate-500"
                          }`}
                        >
                          <div className="mb-0.5 text-[9.5px] opacity-70">
                            {m.sender === "hr" ? "对方" : m.sender === "me" ? "我方已发" : "AI 草稿"}
                          </div>
                          {m.content}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
