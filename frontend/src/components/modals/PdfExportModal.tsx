import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  EyeOff,
  FileCode2,
  FileText,
  FileType2,
  ImageDown,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { withAccessTokenUrl } from "../../api/auth";
import { api, ApiError } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { PdfExportResponse } from "../../types/template";
import { ModalShell } from "./ModalShell";

export const PdfExportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const doc = useResumeStore((s) => s.document);
  const flushSave = useResumeStore((s) => s.flushSave);
  const globalPrivacy = useWorkbenchStore((s) => s.privacyMode);
  const globalMaskId = useWorkbenchStore((s) => s.privacyMaskIdentity);

  const defaultBaseName = (() => {
    const name = (doc?.basics.name || "").trim();
    const role = (doc?.basics.target_role || "").trim().replace(/[\\/:*?"<>|]+/g, "-");
    if (name && role) return `${name}-${role}`;
    return activeVersion?.title || name || "resume";
  })();

  const [fileBaseName, setFileBaseName] = useState(defaultBaseName);
  const [privacyExport, setPrivacyExport] = useState(globalPrivacy);
  const [maskIdentity, setMaskIdentity] = useState(globalMaskId);
  const [phase, setPhase] = useState<"idle" | "exporting" | "blocked" | "done" | "error">("idle");
  const [pdfStale, setPdfStale] = useState(false);
  const [blockedCount, setBlockedCount] = useState(0);
  const [blockedIssues, setBlockedIssues] = useState<Array<{ message: string; matched_text: string }>>([]);
  const [result, setResult] = useState<PdfExportResponse | null>(null);
  const [errMsg, setErrMsg] = useState("");
  const [otherBusy, setOtherBusy] = useState<"" | "png" | "docx" | "md" | "html">("");
  const [otherTip, setOtherTip] = useState("");

  const effectiveBaseName = () => {
    const cleaned = fileBaseName.trim() || activeVersion?.title || "resume";
    if (privacyExport && !cleaned.endsWith("-脱敏版")) return `${cleaned}-脱敏版`;
    return cleaned;
  };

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
    const baseName = fileBaseName.trim() || activeVersion.title || "resume";
    setPhase("exporting");
    setErrMsg("");
    setPdfStale(false);
    try {
      await flushSave();
      const res = await api.exportPdfReport(activeVersion.id, allowUnconfirmed, {
        privacyMask: usePrivacy,
        maskIdentity: usePrivacy && useMaskId,
        downloadName: baseName,
        includePreviews: true,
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
    const base = effectiveBaseName();
    const exportOpts = {
      privacyMask: privacyExport,
      maskIdentity: privacyExport && maskIdentity,
    };
    try {
      await flushSave();
      if (kind === "png") {
        const { blob, ext } = await api.exportPng(activeVersion.id, exportOpts);
        triggerDownload(blob, `${base}.${ext}`);
        setOtherTip(ext === "zip" ? "高清分页 PNG 已打包下载 (.zip)" : "高清 PNG 图片已导出");
      } else if (kind === "docx") {
        const blob = await api.exportDocx(activeVersion.id, exportOpts);
        triggerDownload(blob, `${base}.docx`);
        setOtherTip("原生可编辑 Word (.docx) 已导出");
      } else if (kind === "md") {
        const text = await api.exportMarkdown(activeVersion.id, exportOpts);
        triggerDownload(
          new Blob([text], { type: "text/markdown;charset=utf-8" }),
          `${base}.md`
        );
        setOtherTip("标准 Markdown (.md) 已导出");
      } else {
        const html = await api.exportEditableHtml(activeVersion.id, exportOpts);
        triggerDownload(
          new Blob([html], { type: "text/html;charset=utf-8" }),
          `${base}-可编辑版.html`
        );
        setOtherTip("独立可编辑网页 (.html) 已导出");
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "导出失败");
    } finally {
      setOtherBusy("");
    }
  };

  return (
    <ModalShell title="导出简历" widthClass="max-w-2xl" onClose={onClose}>
      <div className="space-y-4">
        {/* 自定义导出文件名 + 脱敏开关 */}
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-slate-700">导出文件名（不含后缀）</span>
            <input
              value={fileBaseName}
              data-testid="export-filename-input"
              onChange={(e) => {
                setFileBaseName(e.target.value);
                if (phase === "done") setPdfStale(true);
              }}
              placeholder="如：张三-后端开发-2026"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0f6eb4]"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={privacyExport}
                  data-testid="export-privacy-toggle"
                  onChange={(e) => {
                    const next = e.target.checked;
                    setPrivacyExport(next);
                    if (phase === "done") setPdfStale(true);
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
                      setMaskIdentity(e.target.checked);
                      if (phase === "done") setPdfStale(true);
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
        </div>

        {/* 矢量 PDF 主导出区域（按需触发，打开弹窗不浪费等待） */}
        {phase === "idle" && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Sparkles className="h-4 w-4 text-[#0f6eb4]" />
                矢量 A4 PDF（推荐投递）
              </div>
              <p className="text-[11px] text-slate-600">
                按 210×297mm 精确渲染，文字 100% 可复制、链接可点击，并自动附带每页缩略图预览与验页报告。
              </p>
            </div>
            <button
              type="button"
              data-testid="export-generate-pdf-btn"
              onClick={() => void runExport(false)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-2 text-xs font-medium text-white hover:bg-[#0d5e9b]"
            >
              <Download className="h-3.5 w-3.5" />
              生成矢量 PDF 并验页
            </button>
          </div>
        )}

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
                <div className="text-xs font-semibold">检测到 {blockedCount} 处【待确认】内容</div>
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

            {pdfStale && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
                <span>文件名或脱敏选项已修改，请重新生成以更新 PDF。</span>
                <button
                  type="button"
                  onClick={() => void runExport(false)}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-amber-700"
                >
                  <RefreshCw className="h-3 w-3" />
                  重新生成
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="text-[10px] text-slate-500">总页数</div>
                <div className="text-sm font-semibold text-slate-900 tabular-nums">{result.verify.pages} 页</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="text-[10px] text-slate-500">可复制字符</div>
                <div className="text-sm font-semibold text-slate-900 tabular-nums">{result.verify.total_text_chars}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="text-[10px] text-slate-500">可点击链接</div>
                <div className="text-sm font-semibold text-slate-900 tabular-nums">{result.verify.total_links}</div>
              </div>
            </div>

            {result.preview_urls && result.preview_urls.length > 0 && (
              <div className="space-y-1.5" data-testid="export-pdf-previews">
                <div className="text-[11px] font-medium text-slate-600">
                  实际 PDF 分页缩略图（点击查看大图）
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1 rc-scroll">
                  {result.preview_urls.map((rawUrl, idx) => {
                    const url = withAccessTokenUrl(rawUrl);
                    return (
                      <a
                        key={rawUrl}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="group shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition hover:border-[#0f6eb4]"
                      >
                        <img
                          src={url}
                          alt={`第 ${idx + 1} 页预览`}
                          className="h-44 w-auto object-contain bg-white"
                        />
                        <div className="flex items-center justify-between border-t border-slate-100 px-2 py-1 text-[10px] text-slate-500">
                          <span>第 {idx + 1} 页</span>
                          <ExternalLink className="h-2.5 w-2.5 opacity-60 group-hover:text-[#0f6eb4]" />
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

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

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void runExport(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重新生成
              </button>
              <a
                href={withAccessTokenUrl(result.download_url)}
                data-testid="export-pdf-download-link"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
              >
                <Download className="h-3.5 w-3.5" />
                下载矢量 PDF
              </a>
            </div>
          </div>
        )}

        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">其他导出格式（免等待 PDF 生成）</span>
            {otherTip && <span className="text-[11px] font-medium text-emerald-700">{otherTip}</span>}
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

export default PdfExportModal;
