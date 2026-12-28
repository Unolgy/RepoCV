import React, { useEffect, useRef, useState } from "react";
import { Database, Download, FolderOpen, KeyRound, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { api } from "../../api/client";
import { getDesktopInfo, isDesktopApp, openDataFolder, type DesktopInfo } from "../../utils/desktopBridge";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import type { MaskedSettingsResponse, ModelDetectResponse } from "../../types/settings";
import { ModalShell } from "./ModalShell";

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const loadInitial = useResumeStore((s) => s.loadInitial);
  const loadVault = useVaultStore((s) => s.loadVault);

  const [data, setData] = useState<MaskedSettingsResponse | null>(null);
  const [diag, setDiag] = useState<Awaited<ReturnType<typeof api.getSystemDiagnostics>> | null>(null);
  const [savedTip, setSavedTip] = useState("");
  const [textBase, setTextBase] = useState("");
  const [textModel, setTextModel] = useState("");
  const [textKey, setTextKey] = useState("");
  const [visBase, setVisBase] = useState("");
  const [visModel, setVisModel] = useState("");
  const [visKey, setVisKey] = useState("");
  const [ghUser, setGhUser] = useState("");
  const [ghToken, setGhToken] = useState("");
  const [ghUseCli, setGhUseCli] = useState(false);
  const [detecting, setDetecting] = useState<"llm_text" | "llm_vision" | null>(null);
  const [detectResult, setDetectResult] = useState<
    Partial<Record<"llm_text" | "llm_vision", ModelDetectResponse>>
  >({});
  const [resetConfirm, setResetConfirm] = useState(false);
  const [maintBusy, setMaintBusy] = useState(false);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [desktopInfo, setDesktopInfo] = useState<DesktopInfo | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isDesktopApp()) return;
    void getDesktopInfo().then((info) => {
      if (info) setDesktopInfo(info);
    });
  }, []);

  const refreshDiagnostics = async () => {
    try {
      const d = await api.getSystemDiagnostics();
      setDiag(d);
    } catch {
      // ignore diagnostics error when offline
    }
  };

  const runDetect = async (section: "llm_text" | "llm_vision") => {
    setDetecting(section);
    try {
      const res = await api.detectModels(
        section === "llm_text"
          ? { section, base_url: textBase, api_key: textKey, model: textModel }
          : { section, base_url: visBase, api_key: visKey, model: visModel }
      );
      setDetectResult((prev) => ({ ...prev, [section]: res }));
    } catch (err) {
      setDetectResult((prev) => ({
        ...prev,
        [section]: {
          section,
          ok: false,
          message: err instanceof Error ? err.message : "检测失败",
          models: [],
          current_model_found: false,
          latency_ms: 0,
        },
      }));
    } finally {
      setDetecting(null);
    }
  };

  const PROVIDER_PRESETS: Array<{ label: string; base: string; text: string; vision: string }> = [
    { label: "DeepSeek", base: "https://api.deepseek.com/v1", text: "deepseek-chat", vision: "" },
    {
      label: "通义千问",
      base: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      text: "qwen-plus",
      vision: "qwen-vl-max",
    },
    { label: "OpenAI", base: "https://api.openai.com/v1", text: "gpt-4o-mini", vision: "gpt-4o" },
    { label: "本地 Ollama", base: "http://127.0.0.1:11434/v1", text: "qwen2.5:7b", vision: "llava" },
  ];

  const renderDetectBlock = (
    section: "llm_text" | "llm_vision",
    onPick: (m: string) => void,
    currentModel: string
  ) => {
    const res = detectResult[section];
    if (!res) return null;
    return (
      <div className="space-y-1.5">
        <div
          className={`rounded px-2.5 py-1.5 text-[11px] ${
            res.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
          }`}
        >
          {res.message}
          {res.latency_ms > 0 && <span className="ml-1 text-slate-400">（{res.latency_ms}ms）</span>}
        </div>
        {res.models.length > 0 && (
          <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto rc-scroll" data-testid={`models-${section}`}>
            {res.models.slice(0, 80).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onPick(m)}
                className={`rounded border px-1.5 py-0.5 font-mono text-[10.5px] ${
                  m === currentModel
                    ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  useEffect(() => {
    void api.getSettings().then((res) => {
      setData(res);
      setTextBase(res.llm_text.base_url);
      setTextModel(res.llm_text.model);
      setTextKey(res.llm_text.api_key_masked);
      setVisBase(res.llm_vision.base_url);
      setVisModel(res.llm_vision.model);
      setVisKey(res.llm_vision.api_key_masked);
      setGhUser(res.git_github.username);
      setGhToken(res.git_github.token_masked);
      setGhUseCli(res.git_github.use_gh_cli);
    });
    void refreshDiagnostics();
  }, []);

  const flash = (msg: string) => {
    setSavedTip(msg);
    setTimeout(() => setSavedTip(""), 2600);
  };

  const saveText = async () => {
    const res = await api.updateSettingsSection("llm_text", {
      provider_name: "OpenAI-Compatible",
      base_url: textBase,
      model: textModel,
      api_key: textKey,
    });
    setData(res);
    setTextKey(res.llm_text.api_key_masked);
    flash("文本模型设置已保存");
  };

  const saveVision = async () => {
    const res = await api.updateSettingsSection("llm_vision", {
      provider_name: "Qwen-VL / OpenAI-Compatible",
      base_url: visBase,
      model: visModel,
      api_key: visKey,
    });
    setData(res);
    setVisKey(res.llm_vision.api_key_masked);
    flash("图片识别模型设置已保存");
  };

  const saveGithub = async () => {
    const res = await api.updateSettingsSection("git_github", {
      username: ghUser,
      token: ghToken,
      use_gh_cli: ghUseCli,
    });
    setData(res);
    setGhToken(res.git_github.token_masked);
    flash("GitHub 账号已保存");
  };

  const runConnTest = async (section: "llm_text" | "llm_vision" | "git_github" | "git_gitee") => {
    const overrides =
      section === "llm_text"
        ? { base_url: textBase, model: textModel, api_key: textKey }
        : section === "llm_vision"
        ? { base_url: visBase, model: visModel, api_key: visKey }
        : section === "git_github"
        ? { token: ghToken, use_gh_cli: ghUseCli }
        : {};
    const res = await api.testConnection(section, overrides);
    flash(`${res.ok ? "✓ " : "✗ "}${res.message}（${res.latency_ms}ms）`);
    void refreshDiagnostics();
  };

  const handleBackup = async () => {
    setMaintBusy(true);
    try {
      const { blob, filename } = await api.downloadSystemBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      flash("全库备份已下载（不含密钥）");
      void refreshDiagnostics();
    } catch (err) {
      flash(err instanceof Error ? err.message : "备份下载失败");
    } finally {
      setMaintBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setMaintBusy(true);
    try {
      await api.resetDemoData();
      setResetConfirm(false);
      await Promise.all([loadVault(), loadInitial(), refreshDiagnostics()]);
      flash("已清空演示数据，保留了已保存的模型配置");
    } catch (err) {
      flash(err instanceof Error ? err.message : "重置失败");
    } finally {
      setMaintBusy(false);
    }
  };

  const handleMaintenance = async (opts: { clean_exports?: boolean; checkpoint_wal?: boolean }) => {
    setMaintBusy(true);
    try {
      const res = await api.runSystemMaintenance(opts);
      setDiag(res.diagnostics);
      if (opts.clean_exports) {
        flash(`已清理 ${res.removed_exports_count} 个临时导出文件（释放 ${formatBytes(res.freed_bytes)}）`);
      } else {
        flash("数据库 WAL 整理完成");
      }
    } catch (err) {
      flash(err instanceof Error ? err.message : "维护操作失败");
    } finally {
      setMaintBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreFile) return;
    setMaintBusy(true);
    try {
      const res = await api.restoreSystemBackup(pendingRestoreFile);
      setPendingRestoreFile(null);
      await Promise.all([loadVault(), loadInitial(), refreshDiagnostics()]);
      flash(`备份已还原：共 ${res.resume_count} 份简历、${res.vault_files_count} 个附件`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "备份还原失败");
    } finally {
      setMaintBusy(false);
    }
  };

  return (
    <ModalShell title="模型与账号设置" widthClass="max-w-xl" onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2.5 text-[11px] text-slate-600">
          <div className="flex items-start gap-2">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#0f6eb4]" />
            <span>
              配置保存后会加密写入本地数据库（data/repocv.db），刷新页面或重启服务都会自动恢复，无需重复填写。界面只显示密钥末尾几位。
            </span>
          </div>
          {data && (
            <div className="flex flex-wrap gap-1.5" data-testid="settings-status">
              {(
                [
                  ["文本模型", data.llm_text.has_api_key || /localhost|127\.0\.0\.1/.test(data.llm_text.base_url), data.llm_text.model],
                  ["图片识别模型", data.llm_vision.has_api_key && !!data.llm_vision.base_url, data.llm_vision.model],
                  ["GitHub", data.git_github.has_token || data.git_github.use_gh_cli, data.git_github.username],
                ] as Array<[string, boolean, string]>
              ).map(([label, ready, detail]) => (
                <span
                  key={label}
                  className={`rounded-full px-2 py-0.5 text-[10.5px] ${
                    ready ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-500"
                  }`}
                >
                  {label}：{ready ? `已保存${detail ? ` · ${detail}` : ""}` : "未配置"}
                </span>
              ))}
            </div>
          )}
        </div>

        {savedTip && (
          <div className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
            {savedTip}
          </div>
        )}

        {!data ? (
          <div className="py-6 text-center text-xs text-slate-400">加载配置中...</div>
        ) : (
          <>
            <div className="space-y-2 rounded-xl border border-slate-200 p-3.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-800">文本模型（兼容 OpenAI 接口）</div>
                <div className="flex gap-1">
                  {PROVIDER_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setTextBase(p.base);
                        setTextModel(p.text);
                      }}
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                value={textBase}
                onChange={(e) => setTextBase(e.target.value)}
                placeholder="https://api.deepseek.com/v1"
                className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={textModel}
                  onChange={(e) => setTextModel(e.target.value)}
                  placeholder="deepseek-chat"
                  className="rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={textKey}
                  onChange={(e) => setTextKey(e.target.value)}
                  placeholder="sk-..."
                  className="rounded border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void runDetect("llm_text")}
                  disabled={detecting === "llm_text"}
                  className="rounded-md border border-[#0f6eb4]/40 px-3 py-1 text-xs text-[#0f6eb4] hover:bg-sky-50 disabled:opacity-50"
                >
                  {detecting === "llm_text" ? "检测中..." : "检测可用模型"}
                </button>
                <button
                  type="button"
                  onClick={() => void runConnTest("llm_text")}
                  className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  测试连接
                </button>
                <button
                  type="button"
                  onClick={() => void saveText()}
                  className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800"
                >
                  保存文本模型
                </button>
              </div>
              {renderDetectBlock("llm_text", setTextModel, textModel)}
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-800">图片识别模型（可选）</div>
                <div className="flex gap-1">
                  {PROVIDER_PRESETS.filter((p) => p.vision).map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setVisBase(p.base);
                        setVisModel(p.vision);
                      }}
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                value={visBase}
                onChange={(e) => setVisBase(e.target.value)}
                placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={visModel}
                  onChange={(e) => setVisModel(e.target.value)}
                  placeholder="qwen-vl-max"
                  className="rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={visKey}
                  onChange={(e) => setVisKey(e.target.value)}
                  placeholder="API Key"
                  className="rounded border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void runDetect("llm_vision")}
                  disabled={detecting === "llm_vision"}
                  className="rounded-md border border-[#0f6eb4]/40 px-3 py-1 text-xs text-[#0f6eb4] hover:bg-sky-50 disabled:opacity-50"
                >
                  {detecting === "llm_vision" ? "检测中..." : "检测可用模型"}
                </button>
                <button
                  type="button"
                  onClick={() => void runConnTest("llm_vision")}
                  className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  测试连接
                </button>
                <button
                  type="button"
                  onClick={() => void saveVision()}
                  className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800"
                >
                  保存模型
                </button>
              </div>
              {renderDetectBlock("llm_vision", setVisModel, visModel)}
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-800">GitHub 账号</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={ghUser}
                  onChange={(e) => setGhUser(e.target.value)}
                  placeholder="GitHub 用户名"
                  className="rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={ghToken}
                  onChange={(e) => setGhToken(e.target.value)}
                  placeholder="ghp_... / github_pat_..."
                  className="rounded border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={ghUseCli}
                    onChange={(e) => setGhUseCli(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  优先复用本机 gh CLI 登录态
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runConnTest("git_github")}
                    className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    测试连接
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveGithub()}
                    className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    保存 GitHub 账号
                  </button>
                </div>
              </div>
            </div>

            {/* 数据管理与系统诊断 */}
            <div
              className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              data-testid="settings-system-card"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Database className="h-3.5 w-3.5 text-[#0f6eb4]" />
                数据管理与系统诊断
              </div>

              {diag && (
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 sm:grid-cols-4">
                  <div className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200">
                    <div className="text-[10px] text-slate-400">主数据库</div>
                    <div className="font-medium text-slate-800 tabular-nums">
                      {formatBytes(diag.db_size_bytes)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200">
                    <div className="text-[10px] text-slate-400">WAL 日志</div>
                    <div className="font-medium text-slate-800 tabular-nums">
                      {formatBytes(diag.wal_size_bytes)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200">
                    <div className="text-[10px] text-slate-400">简历 / 资料</div>
                    <div className="font-medium text-slate-800 tabular-nums">
                      {diag.resume_count} / {diag.fact_count}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200">
                    <div className="text-[10px] text-slate-400">访问口令</div>
                    <div className="font-medium text-slate-800">
                      {diag.access_token_enabled ? "已开启" : "仅本机"}
                    </div>
                  </div>
                </div>
              )}

              {diag?.last_llm_error && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                  最近一次 AI 调用异常（{diag.last_llm_error.model || diag.last_llm_error.section}）：
                  {diag.last_llm_error.status_code ? `HTTP ${diag.last_llm_error.status_code} · ` : ""}
                  {diag.last_llm_error.reason}
                </div>
              )}

              {desktopInfo && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-[11px] text-slate-700">
                  桌面应用 v{desktopInfo.version} · 本地端口 {desktopInfo.port} · 数据目录：
                  <span className="font-mono text-[10.5px]">{desktopInfo.data_dir}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="system-backup-btn"
                  disabled={maintBusy}
                  onClick={() => void handleBackup()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-[#0f6eb4]" />
                  导出全库备份 (.zip)
                </button>

                {isDesktopApp() && (
                  <button
                    type="button"
                    data-testid="desktop-open-data-btn"
                    onClick={() => void openDataFolder()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    title={desktopInfo?.data_dir || "打开本地数据目录"}
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
                    打开数据目录
                  </button>
                )}

                <button
                  type="button"
                  data-testid="system-restore-btn"
                  disabled={maintBusy}
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5 text-[#0f6eb4]" />
                  导入备份恢复 (.zip)
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setPendingRestoreFile(f);
                    e.target.value = "";
                  }}
                />

                <button
                  type="button"
                  data-testid="system-clean-exports-btn"
                  disabled={maintBusy}
                  onClick={() => void handleMaintenance({ clean_exports: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-slate-500" />
                  清理导出缓存{diag ? ` (${diag.exports_count})` : ""}
                </button>

                <button
                  type="button"
                  data-testid="system-checkpoint-btn"
                  disabled={maintBusy}
                  onClick={() => void handleMaintenance({ checkpoint_wal: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                  整理数据库
                </button>
              </div>

              {pendingRestoreFile && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                  <span className="truncate">
                    即将用 <strong>{pendingRestoreFile.name}</strong> 覆盖当前数据库与附件，是否继续？
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={maintBusy}
                      onClick={() => void handleConfirmRestore()}
                      className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-700"
                    >
                      确认还原
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingRestoreFile(null)}
                      className="rounded border border-amber-300 bg-white px-2 py-1 text-amber-800"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/70 pt-2">
                {!resetConfirm ? (
                  <button
                    type="button"
                    data-testid="system-reset-demo-btn"
                    disabled={maintBusy}
                    onClick={() => setResetConfirm(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空演示数据，从空白开始
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-rose-700">确认清空全部简历与资料？（保留模型密钥）</span>
                    <button
                      type="button"
                      disabled={maintBusy}
                      onClick={() => void handleResetDemo()}
                      className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                    >
                      确认清空
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetConfirm(false)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
};

export default SettingsModal;
