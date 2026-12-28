import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Loader2,
  Play,
  PlusCircle,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { isDesktopApp, pickDirectory } from "../../utils/desktopBridge";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { GitProvider, GitRepo, ScanJobEvent } from "../../types/ingestion";
import type { ResumeEntryItem } from "../../types/resume";

const TIER_STYLES: Record<GitRepo["tier"], { label: string; cls: string }> = {
  S: { label: "推荐项目", cls: "bg-sky-50 text-[#0f6eb4] ring-1 ring-sky-200" },
  A: { label: "备选项目", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  skip: { label: "建议忽略", cls: "bg-slate-100 text-slate-500 ring-1 ring-slate-200" },
};

export const GitIngestModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const loadVault = useVaultStore((s) => s.loadVault);
  const insertEntryFromFact = useResumeStore((s) => s.insertEntryFromFact);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [provider, setProvider] = useState<GitProvider>("local");
  const [target, setTarget] = useState("");
  const [includePrivate, setIncludePrivate] = useState(true);
  const [useGhCli, setUseGhCli] = useState(false);
  const [autoInsert, setAutoInsert] = useState(true);
  const [autoInsertTip, setAutoInsertTip] = useState("");
  const [maxTokens, setMaxTokens] = useState(12000);

  const [repos, setRepos] = useState<GitRepo[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  const [events, setEvents] = useState<ScanJobEvent[]>([]);
  const [progressText, setProgressText] = useState("");
  const [doneSummary, setDoneSummary] = useState<ScanJobEvent | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    void api
      .listGitRepos()
      .then((list) => {
        setRepos(list);
        setSelectedIds(list.filter((r) => r.selected_for_deep_read).map((r) => r.id));
      })
      .catch(() => {});
    return () => {
      unsubRef.current?.();
    };
  }, []);

  const handleInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target.trim()) {
      setErrMsg(provider === "local" ? "请输入本地代码目录路径" : "请输入用户名或组织名");
      return;
    }
    setLoading(true);
    setErrMsg("");
    try {
      const list = await api.inventoryGitRepos({
        provider,
        target: target.trim(),
        include_private: includePrivate,
        use_gh_cli: useGhCli,
      });
      setRepos(list);
      setSelectedIds(list.filter((r) => r.selected_for_deep_read).map((r) => r.id));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "扫描仓库失败");
    } finally {
      setLoading(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllS = () => {
    setSelectedIds(repos.filter((r) => r.tier === "S").map((r) => r.id));
  };

  const handleStartDeepRead = async () => {
    if (selectedIds.length === 0) {
      setErrMsg("请至少选择 1 个仓库");
      return;
    }
    setErrMsg("");
    setEvents([]);
    setDoneSummary(null);
    setProgressText("正在准备解析仓库...");
    setStep(2);

    try {
      await api.updateGitSelection(selectedIds);
      const job = await api.startGitDeepRead({
        repo_ids: selectedIds,
        max_tokens_per_repo: maxTokens,
      });
      unsubRef.current?.();
      unsubRef.current = api.subscribeJobStream(
        job.id,
        (eventType, payload) => {
          setEvents((prev) => [...prev.slice(-120), { ...payload, event: eventType }]);
          if (eventType === "file_read") {
            setProgressText(
              `正在读取 ${String(payload.repo_name || "")} · ${String(payload.file || "")}`
            );
          } else if (eventType === "stage") {
            setProgressText(String(payload.message || ""));
          } else if (eventType === "repo_progress") {
            setProgressText(
              `仓库 ${String(payload.index || "")}/${String(payload.total || "")}：${String(
                payload.repo_name || ""
              )}`
            );
          }
        },
        async (donePayload) => {
          setDoneSummary(donePayload);
          setProgressText("仓库解析已完成");
          const [freshRepos] = await Promise.all([api.listGitRepos(), loadVault()]);
          setRepos(freshRepos);
          if (autoInsert) {
            const newlyDone = freshRepos.filter(
              (r) => selectedIds.includes(r.id) && r.deep_read_status === "done"
            );
            const count = insertReposDedup(newlyDone);
            if (count > 0) {
              setAutoInsertTip(`已自动将 ${count} 个解析好的仓库项目写入当前简历（支持 Ctrl+Z 撤销）`);
            }
          }
          setStep(3);
        },
        (errPayload) => {
          setErrMsg(String(errPayload.message || "解析中断"));
        }
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "启动解析失败");
      setStep(1);
    }
  };

  const buildRepoEntry = (repo: GitRepo): ResumeEntryItem => {
    const ev = repo.evidence_json || {};
    const nid = `it_git_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const bulletsRaw = Array.isArray(ev.star_bullets) ? ev.star_bullets : [];
    return {
      id: nid,
      title: String(ev.project_name || repo.full_name.split("/").pop() || repo.full_name),
      subtitle: "",
      role: String(ev.role || "独立开发者"),
      date_range: "",
      school: "",
      tags: [],
      major: "",
      degree: "",
      detail: "",
      category: "",
      skills_text: "",
      link_display: repo.remote_url.replace(/^https?:\/\//, ""),
      link_url: repo.remote_url,
      summary: String(ev.summary || ""),
      bullets: bulletsRaw.map((text, idx) => ({
        id: `b_${nid}_${idx}`,
        text: String(text),
        fact_refs: [repo.id],
        has_unconfirmed: String(text).includes("【待确认】"),
        slop_warnings: [],
      })),
      fact_refs: [repo.id],
    };
  };

  const insertReposDedup = (targets: GitRepo[]): number => {
    const doc = useResumeStore.getState().document;
    const existingItems = doc?.modules.find((m) => m.type === "projects")?.items || [];
    let added = 0;
    for (const repo of targets) {
      const entry = buildRepoEntry(repo);
      const normUrl = (entry.link_url || "").toLowerCase().replace(/\/$/, "");
      const normTitle = entry.title.trim().toLowerCase();
      const dup = existingItems.some(
        (it) =>
          (normUrl && (it.link_url || "").toLowerCase().replace(/\/$/, "") === normUrl) ||
          it.title.trim().toLowerCase() === normTitle
      );
      if (!dup) {
        insertEntryFromFact("projects", entry, repo.id);
        added += 1;
      }
    }
    return added;
  };

  const handleInsertRepoProject = (repo: GitRepo) => {
    insertEntryFromFact("projects", buildRepoEntry(repo), repo.id);
    setLeftTab("editor");
    onClose();
  };

  const handleInsertAllDone = () => {
    const count = insertReposDedup(deepReadDoneRepos);
    setAutoInsertTip(
      count > 0
        ? `已将 ${count} 个新项目写入当前简历`
        : "所选项目均已在当前简历中，无需重复插入"
    );
    setLeftTab("editor");
  };

  const deepReadDoneRepos = repos.filter((r) => r.deep_read_status === "done");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">从 Git 仓库导入项目</h2>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            {(
              [
                [1, "1. 筛选仓库"],
                [2, "2. 解析代码"],
                [3, "3. 导入项目"],
              ] as const
            ).map(([num, label]) => (
              <button
                key={num}
                type="button"
                onClick={() => setStep(num)}
                className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                  step === num
                    ? "bg-[#0f6eb4] text-white"
                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              className="ml-2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 rc-scroll">
          {errMsg && (
            <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errMsg}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <form
                onSubmit={handleInventory}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ["local", "本地 Git 目录"],
                      ["github", "GitHub"],
                      ["gitee", "Gitee"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setProvider(key)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        provider === key
                          ? "bg-slate-900 text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {provider !== "local" && (
                    <label className="ml-2 inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={includePrivate}
                        onChange={(e) => setIncludePrivate(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      含私有仓库
                    </label>
                  )}
                  {provider === "github" && (
                    <label className="ml-2 inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={useGhCli}
                        onChange={(e) => setUseGhCli(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      复用本机 gh CLI
                    </label>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    placeholder={
                      provider === "local"
                        ? "输入单仓库或代码父目录路径，例如 D:\\AI\\RepoCV 或 /mnt/d/AI"
                        : provider === "github"
                        ? "输入单个仓库链接（https://github.com/owner/repo）、owner/repo 或用户名"
                        : "输入单个仓库链接（https://gitee.com/owner/repo）、owner/repo 或用户名"
                    }
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#0f6eb4]"
                  />
                  {provider === "local" && isDesktopApp() && (
                    <button
                      type="button"
                      data-testid="git-pick-dir-btn"
                      onClick={async () => {
                        const picked = await pickDirectory("选择本地 Git 代码目录");
                        if (picked) setTarget(picked);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
                      浏览目录
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-2 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                  >
                    {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                    扫描仓库
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-slate-600">
                  <span>已发现 {repos.length} 个仓库</span>
                  <span>·</span>
                  <span>已选择 {selectedIds.length} 个仓库</span>
                  <button
                    type="button"
                    onClick={handleSelectAllS}
                    className="ml-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] text-[#0f6eb4] hover:bg-sky-50"
                  >
                    全选推荐
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={autoInsert}
                      onChange={(e) => setAutoInsert(e.target.checked)}
                      className="rounded border-slate-300 text-[#0f6eb4]"
                    />
                    解析后自动写入简历
                  </label>
                  <label className="text-[11px] text-slate-500">
                    单仓读取上限
                    <select
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(Number(e.target.value))}
                      className="ml-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
                    >
                      <option value={6000}>6,000 tokens</option>
                      <option value={12000}>12,000 tokens</option>
                      <option value={24000}>24,000 tokens</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleStartDeepRead()}
                    disabled={selectedIds.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    开始解析所选仓库
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] text-slate-500">
                    <tr>
                      <th className="w-9 px-3 py-2">选</th>
                      <th className="px-3 py-2">仓库名称</th>
                      <th className="px-3 py-2">推荐度</th>
                      <th className="px-3 py-2">语言 / 体量</th>
                      <th className="px-3 py-2">说明与状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {repos.map((repo) => {
                      const tier = TIER_STYLES[repo.tier];
                      const langs = Object.entries(repo.languages_json || {})
                        .slice(0, 2)
                        .map(([k, v]) => `${k} ${v}%`)
                        .join(" · ");
                      return (
                        <tr key={repo.id} className="hover:bg-slate-50/80">
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(repo.id)}
                              onChange={() => toggleSelect(repo.id)}
                              className="rounded border-slate-300 text-[#0f6eb4]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5 font-medium text-slate-900">
                              <GitBranch className="h-3.5 w-3.5 text-slate-400" />
                              <span>{repo.full_name}</span>
                              {repo.is_private && (
                                <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-500">
                                  私有
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-block rounded-full px-2 py-0.5 text-[10.5px] font-medium ${tier.cls}`}>
                              {tier.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-600 tabular-nums">
                            <div>{langs || "未识别语言"}</div>
                            <div className="text-[10px] text-slate-400">约 {repo.loc_estimate} 行</div>
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-600">
                            <div>{repo.tier_reason}</div>
                            {repo.deep_read_status === "done" && (
                              <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-emerald-600">
                                <CheckCircle2 className="h-3 w-3" />
                                已解析
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {repos.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-10 text-center text-xs text-slate-400">
                          填写本地代码目录或 GitHub/Gitee 账号后点击「扫描仓库」
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-[#0f6eb4]">
                {doneSummary ? (
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600" />
                ) : (
                  <Loader2 className="h-4.5 w-4.5 shrink-0 animate-spin" />
                )}
                <span className="font-medium">{progressText || "等待开始..."}</span>
              </div>

              <div className="max-h-[380px] space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-950 p-3.5 font-mono text-[11px] text-slate-200 rc-scroll">
                {events.map((ev, i) => (
                  <div key={i} className="flex gap-2 leading-relaxed">
                    <span className="w-28 shrink-0 text-sky-400">[{ev.event}]</span>
                    <span className="min-w-0 flex-1 break-all">
                      {String(
                        ev.message ||
                          (ev.file ? `${ev.repo_name} → ${ev.file} (${ev.chars_read} 字符)` : "") ||
                          (ev.title ? `提取记录：${ev.title}` : "") ||
                          (ev.filtered_count ? `已优化 ${ev.filtered_count} 处项目表述` : "") ||
                          (ev.repo_name ? `${ev.repo_name} (${ev.status})` : "")
                      )}
                    </span>
                  </div>
                ))}
                {events.length === 0 && <div className="text-slate-500">正在连接...</div>}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              {doneSummary && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      解析完成：已分析 {String(doneSummary.repos_succeeded ?? 0)} 个仓库，提取{" "}
                      {String(doneSummary.facts_created ?? 0)} 条项目记录。
                    </span>
                  </div>
                  {deepReadDoneRepos.length > 0 && (
                    <button
                      type="button"
                      onClick={handleInsertAllDone}
                      className="shrink-0 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                    >
                      一键全部写入当前简历
                    </button>
                  )}
                </div>
              )}

              {!doneSummary && deepReadDoneRepos.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleInsertAllDone}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    一键全部写入当前简历
                  </button>
                </div>
              )}

              {autoInsertTip && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-[#0f6eb4]">
                  {autoInsertTip}
                </div>
              )}

              {deepReadDoneRepos.map((repo) => {
                const ev = repo.evidence_json || {};
                const bullets = Array.isArray(ev.star_bullets) ? ev.star_bullets : [];
                return (
                  <div key={repo.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {String(ev.project_name || repo.full_name)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          来源：{repo.provider}:{repo.full_name}@{repo.last_commit_sha || repo.default_branch}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleInsertRepoProject(repo)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
                      >
                        <PlusCircle className="h-3.5 w-3.5" />
                        插入核心项目
                      </button>
                    </div>
                    {bullets.length > 0 && (
                      <ul className="mt-2.5 space-y-1 text-xs leading-relaxed text-slate-700">
                        {bullets.map((b, i) => (
                          <li key={i}>• {String(b).replace(/\*\*/g, "")}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}

              {deepReadDoneRepos.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">
                  暂无解析结果，请先返回第 1 步选择仓库并开始解析。
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
