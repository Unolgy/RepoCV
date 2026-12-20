import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  KeyRound,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { api, ApiError } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { MaskedSettingsResponse } from "../../types/settings";
import type { PdfExportResponse } from "../../types/template";
import { SOURCE_TYPE_LABELS } from "../editor/FactEvidenceBadge";
import { GitIngestModal } from "../ingest/GitIngestModal";
import { FolderIngestModal } from "../ingest/FolderIngestModal";
import { CareerToolboxModal } from "../career/CareerToolboxModal";
import { MarkdownGuideModal } from "./MarkdownGuideModal";

const ModalShell: React.FC<{
  title: string;
  widthClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, widthClass = "max-w-xl", onClose, children }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
    onClick={onClose}
  >
    <div
      className={`w-full ${widthClass} rounded-2xl border border-slate-200 bg-white shadow-2xl`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[76vh] overflow-y-auto px-5 py-4 rc-scroll">{children}</div>
    </div>
  </div>
);

export const ConflictDiffModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const conflicts = useVaultStore((s) => s.conflicts);
  const resolveConflict = useVaultStore((s) => s.resolveConflict);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");

  const handleResolve = async (conflictId: string, factId: string) => {
    setBusyId(conflictId);
    try {
      await resolveConflict(conflictId, factId);
    } finally {
      setBusyId("");
    }
  };

  return (
    <ModalShell title="跨源信息冲突 Diff 合并确认" widthClass="max-w-2xl" onClose={onClose}>
      {conflicts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-emerald-700">
          <CheckCircle2 className="h-8 w-8 text-emerald-500" />
          <p>当前档案库没有未处理的跨源冲突。</p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            同一字段在不同来源中的取值不一致。请选择要采信的版本，未选中记录会保留为「已忽略」以便审计回溯，不会静默覆盖。
          </p>
          {conflicts.map((conflict) => {
            const pick =
              selected[conflict.id] ||
              conflict.candidates[0]?.fact_id ||
              "";
            return (
              <div key={conflict.id} className="rounded-xl border border-slate-200 p-3.5">
                <div className="mb-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    冲突键：<code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{conflict.canonical_key}</code>
                  </span>
                  <span className="text-slate-500">字段：{conflict.field_name}</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {conflict.candidates.map((cand) => {
                    const checked = pick === cand.fact_id;
                    return (
                      <label
                        key={cand.fact_id}
                        className={`cursor-pointer rounded-lg border p-3 transition ${
                          checked
                            ? "border-[#0f6eb4] bg-sky-50/70"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="radio"
                            name={`c_${conflict.id}`}
                            checked={checked}
                            onChange={() =>
                              setSelected((prev) => ({ ...prev, [conflict.id]: cand.fact_id }))
                            }
                            className="mt-1 accent-[#0f6eb4]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900">{cand.value}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                              <span className="rounded bg-white px-1 ring-1 ring-slate-200">
                                {SOURCE_TYPE_LABELS[cand.source_type]}
                              </span>
                              <span>置信度 {Math.round(cand.confidence * 100)}%</span>
                            </div>
                            <div className="mt-1 truncate text-[10px] text-slate-500">
                              {cand.source_ref}
                            </div>
                            {cand.source_excerpt && (
                              <p className="mt-1 text-[10.5px] leading-snug text-slate-600">
                                “{cand.source_excerpt}”
                              </p>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={!pick || busyId === conflict.id}
                    onClick={() => void handleResolve(conflict.id, pick)}
                    className="rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                  >
                    {busyId === conflict.id ? "合并中..." : "采信所选版本"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
};

export const PdfExportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const flushSave = useResumeStore((s) => s.flushSave);
  const [phase, setPhase] = useState<"idle" | "exporting" | "blocked" | "done" | "error">("idle");
  const [blockedCount, setBlockedCount] = useState(0);
  const [blockedIssues, setBlockedIssues] = useState<Array<{ message: string; matched_text: string }>>([]);
  const [result, setResult] = useState<PdfExportResponse | null>(null);
  const [errMsg, setErrMsg] = useState("");

  const runExport = async (allowUnconfirmed: boolean) => {
    if (!activeVersion) return;
    setPhase("exporting");
    setErrMsg("");
    try {
      await flushSave();
      const res = await api.exportPdfReport(activeVersion.id, allowUnconfirmed);
      setResult(res);
      setPhase("done");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const body = err.payload as {
          unconfirmed_count?: number;
          unconfirmed_issues?: Array<{ message: string; matched_text: string }>;
        };
        setBlockedCount(body?.unconfirmed_count || 1);
        setBlockedIssues(body?.unconfirmed_issues || []);
        setPhase("blocked");
        return;
      }
      setErrMsg(err instanceof Error ? err.message : "导出 PDF 失败");
      setPhase("error");
    }
  };

  useEffect(() => {
    void runExport(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ModalShell title="导出矢量 A4 PDF（含自动验页）" widthClass="max-w-lg" onClose={onClose}>
      {phase === "exporting" && (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-[#0f6eb4]" />
          <div className="text-sm font-medium text-slate-800">
            正在通过无头浏览器打印矢量 PDF 并执行 PyMuPDF 验页...
          </div>
          <p className="text-xs text-slate-500">保证文字 100% 可复制、超链接可点击与精确 210×297mm 尺寸</p>
        </div>
      )}

      {phase === "blocked" && (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <div className="text-xs font-semibold">
                防幻觉门禁：检测到 {blockedCount} 处【待确认】占位指标
              </div>
              <p className="mt-1 text-xs leading-relaxed text-amber-800">
                为防止未核实数据误投递，默认已拦截导出。建议返回编辑器核实真实数字后再导出。
              </p>
            </div>
          </div>
          {blockedIssues.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700">
              {blockedIssues.map((it, i) => (
                <li key={i}>• {it.matched_text}：{it.message}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              返回核实修改
            </button>
            <button
              type="button"
              onClick={() => void runExport(true)}
              className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
            >
              已知晓，强制导出预览
            </button>
          </div>
        </div>
      )}

      {phase === "error" && (
        <div className="space-y-3 py-4 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-rose-500" />
          <div className="text-sm font-medium text-rose-700">{errMsg}</div>
          <button
            type="button"
            onClick={() => void runExport(false)}
            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white"
          >
            重试
          </button>
        </div>
      )}

      {phase === "done" && result && (
        <div className="space-y-4">
          <div
            className={`flex items-start gap-2.5 rounded-xl border p-3.5 ${
              result.verify.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {result.verify.ok ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            )}
            <div className="text-xs">
              <div className="font-semibold">
                {result.verify.ok ? "验页通过，标准矢量 A4 PDF 已就绪" : "PDF 已生成，请留意以下版面提示"}
              </div>
              <div className="mt-0.5 text-[11px] opacity-85">渲染引擎：{result.verify.engine}</div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
              <div className="text-[10px] text-slate-500">总页数</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                {result.verify.pages} 页
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
              <div className="text-[10px] text-slate-500">可复制字符</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                {result.verify.total_text_chars}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
              <div className="text-[10px] text-slate-500">可点击链接</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                {result.verify.total_links}
              </div>
            </div>
          </div>

          <div className="space-y-1 rounded-lg border border-slate-200 p-2.5 text-[11px] text-slate-600">
            {result.verify.page_details.map((p) => (
              <div key={p.page} className="flex items-center justify-between tabular-nums">
                <span>第 {p.page} 页</span>
                <span>
                  {p.width_mm} × {p.height_mm} mm · {p.text_chars} 字符 · {p.link_count} 链接
                </span>
              </div>
            ))}
          </div>

          {result.verify.warnings.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-800">
              {result.verify.warnings.map((w, i) => (
                <li key={i}>• {w}</li>
              ))}
            </ul>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
            >
              关闭
            </button>
            <a
              href={result.download_url}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
            >
              <Download className="h-3.5 w-3.5" />
              下载 PDF 文件
            </a>
          </div>
        </div>
      )}
    </ModalShell>
  );
};

export const SnapshotsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const snapshots = useResumeStore((s) => s.snapshots);
  const createSnapshot = useResumeStore((s) => s.createSnapshot);
  const restoreSnapshot = useResumeStore((s) => s.restoreSnapshot);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await createSnapshot(label.trim() || "手动保存节点");
      setLabel("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="持久化历史快照" widthClass="max-w-md" onClose={onClose}>
      <form onSubmit={handleCreate} className="mb-4 flex gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="快照备注（如：投递字节前版本）"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
        >
          创建快照
        </button>
      </form>

      {snapshots.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 py-8 text-xs text-slate-400">
          <History className="h-6 w-6" />
          暂无历史快照
        </div>
      ) : (
        <div className="space-y-2">
          {snapshots.map((snap) => (
            <div
              key={snap.id}
              className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
            >
              <div>
                <div className="text-xs font-medium text-slate-800">{snap.label}</div>
                <div className="text-[10.5px] text-slate-400">
                  {new Date(snap.created_at).toLocaleString("zh-CN")} · 模板 {snap.template_id}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await restoreSnapshot(snap.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" />
                恢复
              </button>
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
};

export const ForkModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const forkVersion = useResumeStore((s) => s.forkVersion);
  const [title, setTitle] = useState(`${activeVersion?.title || "简历"}（定制版）`);
  const [role, setRole] = useState(activeVersion?.target_role || "");
  const [pages, setPages] = useState(1);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await forkVersion(title.trim(), role.trim(), pages);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="派生岗位定制简历版本" widthClass="max-w-md" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">新版本名称</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">目标岗位</span>
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">目标页数</span>
          <select
            value={pages}
            onChange={(e) => setPages(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
          >
            <option value={1}>1 页精简版</option>
            <option value={2}>2 页完整版</option>
          </select>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs text-slate-600"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
          >
            {busy ? "创建中..." : "创建并切换"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

export const SettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [data, setData] = useState<MaskedSettingsResponse | null>(null);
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
  }, []);

  const flash = (msg: string) => {
    setSavedTip(msg);
    setTimeout(() => setSavedTip(""), 2200);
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
    flash("文本模型配置已加密保存");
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
    flash("视觉模型配置已加密保存");
  };

  const saveGithub = async () => {
    const res = await api.updateSettingsSection("git_github", {
      username: ghUser,
      token: ghToken,
      use_gh_cli: ghUseCli,
    });
    setData(res);
    setGhToken(res.git_github.token_masked);
    flash("GitHub 凭据已加密保存");
  };

  const runConnTest = async (section: "llm_text" | "llm_vision" | "git_github" | "git_gitee") => {
    const res = await api.testConnection(section);
    flash(`${res.ok ? "✓ " : "✗ "}${res.message}（${res.latency_ms}ms）`);
  };

  return (
    <ModalShell title="模型与 Git 凭据设置（本地加密存储）" widthClass="max-w-xl" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          <KeyRound className="h-4 w-4 shrink-0 text-[#0f6eb4]" />
          <span>所有 API Key 与 Token 均使用 Fernet 对称加密存放在本地 SQLite，界面仅回显脱敏尾号。</span>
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
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-slate-800">文本大模型（OpenAI-Compatible）</div>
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
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-slate-800">视觉多模态模型（VLM）</div>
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
                  保存视觉模型
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-slate-800">GitHub 凭据</div>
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
                    保存 GitHub 凭据
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
};

export const WorkbenchModals: React.FC = () => {
  const activeModal = useWorkbenchStore((s) => s.activeModal);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const close = () => setActiveModal("none");

  if (activeModal === "conflicts") return <ConflictDiffModal onClose={close} />;
  if (activeModal === "export") return <PdfExportModal onClose={close} />;
  if (activeModal === "settings") return <SettingsModal onClose={close} />;
  if (activeModal === "snapshots") return <SnapshotsModal onClose={close} />;
  if (activeModal === "fork") return <ForkModal onClose={close} />;
  if (activeModal === "git_ingest") return <GitIngestModal onClose={close} />;
  if (activeModal === "folder_ingest") return <FolderIngestModal onClose={close} />;
  if (activeModal === "career_toolbox") return <CareerToolboxModal onClose={close} />;
  if (activeModal === "md_guide") return <MarkdownGuideModal onClose={close} />;
  return null;
};
