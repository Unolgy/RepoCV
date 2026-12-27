import React, { useEffect, useState } from "react";
import { Bot, Loader2, MessageSquare, Sparkles, Target, X } from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  DiscoveredJob,
  HrConversation,
  HrMessage,
  IncomingHrMessageResponse,
  JobPreference,
  PilotStatusResponse,
  ProjectPitchCard,
} from "../../types/pilot";
import { PilotChatTab } from "./pilot/PilotChatTab";
import { PilotJobsTab } from "./pilot/PilotJobsTab";
import { PilotPitchesTab } from "./pilot/PilotPitchesTab";
import { listToText, textToList } from "./pilot/pilotShared";
import { PilotStrategyTab } from "./pilot/PilotStrategyTab";

type PilotTab = "strategy" | "pitches" | "jobs" | "chat";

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
              <h2 className="text-sm font-semibold text-slate-900">Boss 自动求职控制台</h2>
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
            <PilotStrategyTab
              pref={pref}
              setPref={setPref}
              rolesInput={rolesInput}
              setRolesInput={setRolesInput}
              citiesInput={citiesInput}
              setCitiesInput={setCitiesInput}
              excludeKwInput={excludeKwInput}
              setExcludeKwInput={setExcludeKwInput}
              excludeCompInput={excludeCompInput}
              setExcludeCompInput={setExcludeCompInput}
              versions={versions}
              token={token}
              extInstalled={extInstalled}
              copiedKey={copiedKey}
              setCopiedKey={setCopiedKey}
              pairHint={pairHint}
              busy={busy}
              onPairExtension={handlePairExtension}
              onRotateToken={() => {
                void api.rotatePilotToken().then((r) => {
                  setToken(r.token);
                  flash("配对凭证已重置");
                });
              }}
              onSavePrefs={() => void handleSavePrefs()}
            />
          ) : tab === "pitches" ? (
            <PilotPitchesTab
              pitches={pitches}
              setPitches={setPitches}
              busy={busy}
              onGeneratePitches={() => void handleGeneratePitches()}
              onSavePitch={(card) => void handleSavePitch(card)}
              onDeletePitch={(id) => void handleDeletePitch(id)}
            />
          ) : tab === "jobs" ? (
            <PilotJobsTab
              jobs={jobs}
              tierCounts={tierCounts}
              tierFilter={tierFilter}
              onChangeTier={(t) => {
                setTierFilter(t);
                void refreshJobs(t);
              }}
              askCompanyQuestion={askCompanyQuestion}
              setAskCompanyQuestion={setAskCompanyQuestion}
              showAnalyze={showAnalyze}
              setShowAnalyze={setShowAnalyze}
              jCompany={jCompany}
              setJCompany={setJCompany}
              jCompanyIntro={jCompanyIntro}
              setJCompanyIntro={setJCompanyIntro}
              jTitle={jTitle}
              setJTitle={setJTitle}
              jCity={jCity}
              setJCity={setJCity}
              jSalary={jSalary}
              setJSalary={setJSalary}
              jHrActive={jHrActive}
              setJHrActive={setJHrActive}
              jJd={jJd}
              setJJd={setJJd}
              openerModes={openerModes}
              busy={busy}
              onAnalyzeSampleJob={handleAnalyzeSampleJob}
              onGenOpener={(jobId) => void handleGenOpener(jobId)}
              onSyncApp={(job) => void handleSyncApp(job)}
            />
          ) : (
            <PilotChatTab
              convs={convs}
              activeConvId={activeConvId}
              onSelectConv={(id) => void selectConv(id)}
              messages={messages}
              simCompany={simCompany}
              setSimCompany={setSimCompany}
              simCompanyIntro={simCompanyIntro}
              setSimCompanyIntro={setSimCompanyIntro}
              simTitle={simTitle}
              setSimTitle={setSimTitle}
              simJd={simJd}
              setSimJd={setSimJd}
              simHrName={simHrName}
              setSimHrName={setSimHrName}
              simHrTitle={simHrTitle}
              setSimHrTitle={setSimHrTitle}
              simMsg={simMsg}
              setSimMsg={setSimMsg}
              busy={busy}
              lastDecision={lastDecision}
              onSimulateIncoming={handleSimulateIncoming}
              onAcceptReply={(content) => void handleAcceptReply(content)}
              onGotoSettings={() => setActiveModal("settings")}
              onFlash={flash}
            />
          )}
        </div>
      </div>
    </div>
  );
};
