import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  EyeOff,
  FileCode2,
  FileText,
  FileType2,
  History,
  ImageDown,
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
import type { MaskedSettingsResponse, ModelDetectResponse } from "../../types/settings";
import type { PdfExportResponse } from "../../types/template";
import { SOURCE_TYPE_LABELS } from "../editor/FactEvidenceBadge";
import { GitIngestModal } from "../ingest/GitIngestModal";
import { FolderIngestModal } from "../ingest/FolderIngestModal";
import { CareerToolboxModal } from "../career/CareerToolboxModal";
import { ApplicationTrackerModal } from "../career/ApplicationTrackerModal";
import { MockInterviewModal } from "../career/MockInterviewModal";
import { MarkdownGuideModal } from "./MarkdownGuideModal";
import { TemplateGalleryModal } from "./TemplateGalleryModal";
import { VersionDiffModal } from "./VersionDiffModal";
import { ResumeImportModal } from "./ResumeImportModal";
import { MyResumesModal } from "./MyResumesModal";
import { JobPilotModal } from "../career/JobPilotModal";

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

const CONFLICT_FIELD_LABELS: Record<string, string> = {
  gpa: "GPA",
  date_range: "起止时间",
  title: "名称",
  value: "数值",
};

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
    <ModalShell title="信息冲突核对" widthClass="max-w-2xl" onClose={onClose}>
      {conflicts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-emerald-700">
          <CheckCircle2 className="h-8 w-8 text-emerald-500" />
          <p>当前没有需要核对的信息冲突。</p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            同一项信息在不同文件中的内容不一致，请勾选你要保留的版本。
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
                    项目：{CONFLICT_FIELD_LABELS[conflict.field_name] || conflict.field_name}
                  </span>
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
                              <span>匹配度 {Math.round(cand.confidence * 100)}%</span>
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
                    {busyId === conflict.id ? "合并中..." : "保留所选版本"}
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
  const globalPrivacy = useWorkbenchStore((s) => s.privacyMode);
  const globalMaskId = useWorkbenchStore((s) => s.privacyMaskIdentity);

  const [privacyExport, setPrivacyExport] = useState(globalPrivacy);
  const [maskIdentity, setMaskIdentity] = useState(globalMaskId);
  const [phase, setPhase] = useState<"idle" | "exporting" | "blocked" | "done" | "error">("idle");
  const [blockedCount, setBlockedCount] = useState(0);
  const [blockedIssues, setBlockedIssues] = useState<Array<{ message: string; matched_text: string }>>([]);
  const [result, setResult] = useState<PdfExportResponse | null>(null);
  const [errMsg, setErrMsg] = useState("");
  const [otherBusy, setOtherBusy] = useState<"" | "png" | "docx" | "md" | "html">("");
  const [otherTip, setOtherTip] = useState("");

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runExport = async (
    allowUnconfirmed: boolean,
    opts?: { privacy?: boolean; maskId?: boolean }
  ) => {
    if (!activeVersion) return;
    const usePrivacy = opts?.privacy ?? privacyExport;
    const useMaskId = opts?.maskId ?? maskIdentity;
    setPhase("exporting");
    setErrMsg("");
    try {
      await flushSave();
      const res = await api.exportPdfReport(activeVersion.id, allowUnconfirmed, {
        privacyMask: usePrivacy,
        maskIdentity: usePrivacy && useMaskId,
      });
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

  const handleOtherExport = async (kind: "png" | "docx" | "md" | "html") => {
    if (!activeVersion || otherBusy) return;
    setOtherBusy(kind);
    setOtherTip("");
    const suffix = privacyExport ? "-脱敏版" : "";
    const exportOpts = {
      privacyMask: privacyExport,
      maskIdentity: privacyExport && maskIdentity,
    };
    try {
      await flushSave();
      if (kind === "png") {
        const { blob, ext } = await api.exportPng(activeVersion.id, exportOpts);
        triggerDownload(blob, `${activeVersion.title}${suffix}.${ext}`);
        setOtherTip(ext === "zip" ? "高清分页 PNG 已打包下载 (.zip)" : "高清 PNG 图片已导出");
      } else if (kind === "docx") {
        const blob = await api.exportDocx(activeVersion.id, exportOpts);
        triggerDownload(blob, `${activeVersion.title}${suffix}.docx`);
        setOtherTip("原生可编辑 Word (.docx) 已导出");
      } else if (kind === "md") {
        const text = await api.exportMarkdown(activeVersion.id, exportOpts);
        triggerDownload(
          new Blob([text], { type: "text/markdown;charset=utf-8" }),
          `${activeVersion.title}${suffix}.md`
        );
        setOtherTip("标准 Markdown (.md) 已导出");
      } else {
        const html = await api.exportEditableHtml(activeVersion.id, exportOpts);
        triggerDownload(
          new Blob([html], { type: "text/html;charset=utf-8" }),
          `${activeVersion.title}${suffix}-可编辑版.html`
        );
        setOtherTip("独立可编辑网页 (.html) 已导出");
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "导出失败");
    } finally {
      setOtherBusy("");
    }
  };

  useEffect(() => {
    void runExport(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ModalShell title="导出简历" widthClass="max-w-xl" onClose={onClose}>
      <div className="space-y-4">
        {/* 脱敏导出开关 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={privacyExport}
                data-testid="export-privacy-toggle"
                onChange={(e) => {
                  const next = e.target.checked;
                  setPrivacyExport(next);
                  void runExport(false, { privacy: next, maskId: maskIdentity });
                }}
                className="rounded border-slate-300 accent-[#0f6eb4]"
              />
              <EyeOff className="h-3.5 w-3.5 text-[#0f6eb4]" />
              脱敏导出（隐藏电话/邮箱/链接）
            </label>
            {privacyExport && (
              <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-600">
                <input
                  type="checkbox"
                  checked={maskIdentity}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setMaskIdentity(next);
                    void runExport(false, { privacy: privacyExport, maskId: next });
                  }}
                  className="rounded border-slate-300 accent-[#0f6eb4]"
                />
                同时隐藏姓名/照片/学校
              </label>
            )}
          </div>
          {privacyExport && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
              当前将导出脱敏副本
            </span>
          )}
        </div>

        {/* 矢量 PDF 主卡片 */}
        {phase === "exporting" && (
          <div className="flex flex-col items-center gap-2.5 rounded-xl border border-slate-200 py-7 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#0f6eb4]" />
            <div className="text-xs font-medium text-slate-800">
              正在通过常驻无头浏览器生成矢量 A4 PDF 并验页...
            </div>
            <p className="text-[11px] text-slate-500">文字 100% 可复制、链接可点击，按 210×297mm 排版</p>
          </div>
        )}

        {phase === "blocked" && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
            <div className="flex items-start gap-2.5 text-amber-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <div className="text-xs font-semibold">
                  检测到 {blockedCount} 处【待确认】内容
                </div>
                <p className="mt-1 text-xs leading-relaxed text-amber-800">
                  建议返回补充真实信息后再导出，避免误发占位文字。
                </p>
              </div>
            </div>
            {blockedIssues.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-amber-200/70 bg-white/80 p-2.5 text-[11px] text-slate-700">
                {blockedIssues.map((it, i) => (
                  <li key={i}>• {it.matched_text}：{it.message}</li>
                ))}
              </ul>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                返回修改
              </button>
              <button
                type="button"
                onClick={() => void runExport(true)}
                className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
              >
                忽略并继续导出 PDF
              </button>
            </div>
          </div>
        )}

        {phase === "error" && (
          <div className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/70 py-4 text-center">
            <AlertTriangle className="mx-auto h-6 w-6 text-rose-500" />
            <div className="text-xs font-medium text-rose-700">{errMsg}</div>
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
          <div className="space-y-3 rounded-xl border border-slate-200 p-3.5">
            <div
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                result.verify.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                {result.verify.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span>
                  {result.verify.ok ? "矢量 A4 PDF 已就绪（验页通过）" : "PDF 已生成，请留意以下提示"}
                </span>
              </div>
              <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                {result.verify.engine}
              </span>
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

            <div className="space-y-1 rounded-lg border border-slate-100 bg-slate-50/50 px-2.5 py-2 text-[11px] text-slate-600">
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

            <div className="flex justify-end">
              <a
                href={result.download_url}
                data-testid="export-pdf-download-link"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
              >
                <Download className="h-3.5 w-3.5" />
                下载矢量 PDF
              </a>
            </div>
          </div>
        )}

        {/* 其他格式导出 */}
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">其他导出格式</span>
            {otherTip && (
              <span className="text-[11px] font-medium text-emerald-700">{otherTip}</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["png", "高清图片 (PNG)", ImageDown, "export-png-btn"],
                ["docx", "Word (.docx)", FileType2, "export-docx-btn"],
                ["md", "Markdown (.md)", FileText, "export-md-btn"],
                ["html", "可编辑网页", FileCode2, "export-html-btn"],
              ] as const
            ).map(([kind, label, Icon, testId]) => (
              <button
                key={kind}
                type="button"
                data-testid={testId}
                disabled={!!otherBusy}
                onClick={() => void handleOtherExport(kind)}
                className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-3 text-[11px] font-medium text-slate-700 transition hover:border-[#0f6eb4] hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-50"
              >
                {otherBusy === kind ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#0f6eb4]" />
                ) : (
                  <Icon className="h-4 w-4 text-[#0f6eb4]" />
                )}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
          >
            关闭
          </button>
        </div>
      </div>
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
    <ModalShell title="历史版本" widthClass="max-w-md" onClose={onClose}>
      <form onSubmit={handleCreate} className="mb-4 flex gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="备注（如：投递前备份）"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
        >
          保存当前版本
        </button>
      </form>

      {snapshots.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 py-8 text-xs text-slate-400">
          <History className="h-6 w-6" />
          暂无历史记录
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
    <ModalShell title="复制为新版本" widthClass="max-w-md" onClose={onClose}>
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
  const [detecting, setDetecting] = useState<"llm_text" | "llm_vision" | null>(null);
  const [detectResult, setDetectResult] = useState<
    Partial<Record<"llm_text" | "llm_vision", ModelDetectResponse>>
  >({});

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
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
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

            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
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

            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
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
  if (activeModal === "applications") return <ApplicationTrackerModal onClose={close} />;
  if (activeModal === "mock_interview") return <MockInterviewModal onClose={close} />;
  if (activeModal === "md_guide") return <MarkdownGuideModal onClose={close} />;
  if (activeModal === "template_gallery") return <TemplateGalleryModal onClose={close} />;
  if (activeModal === "version_diff") return <VersionDiffModal onClose={close} />;
  if (activeModal === "resume_import") return <ResumeImportModal onClose={close} />;
  if (activeModal === "my_resumes") return <MyResumesModal onClose={close} />;
  if (activeModal === "job_pilot") return <JobPilotModal onClose={close} />;
  return null;
};
