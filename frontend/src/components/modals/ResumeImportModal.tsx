import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardPaste,
  FileUp,
  Loader2,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import type { ResumeDocument } from "../../types/resume";

export const ResumeImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const selectVersion = useResumeStore((s) => s.selectVersion);
  const applyExternalDocument = useResumeStore((s) => s.applyExternalDocument);
  const flushSave = useResumeStore((s) => s.flushSave);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<"file" | "paste">("file");
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [preview, setPreview] = useState<{
    document: ResumeDocument;
    parse_mode: "llm" | "heuristic";
    summary: {
      name: string;
      target_role: string;
      module_count: number;
      entry_count: number;
      bullet_count: number;
    };
    warnings: string[];
  } | null>(null);
  const [newTitle, setNewTitle] = useState("");

  const handleFile = async (picked: File) => {
    setFile(picked);
    setErrMsg("");
    setPreview(null);
    setNewTitle(`${picked.name.replace(/\.[^.]+$/, "")}（导入版）`);
    setBusy(true);
    try {
      const res = await api.importResumeDocument(picked, { mode: "preview" });
      setPreview(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "解析失败，请检查文件格式");
    } finally {
      setBusy(false);
    }
  };

  const handleParsePaste = async () => {
    const trimmed = pastedText.trim();
    if (!trimmed) {
      setErrMsg("请先粘贴 Markdown 或纯文本简历内容");
      return;
    }
    const virtualFile = new File([trimmed], "粘贴简历.md", {
      type: "text/markdown",
    });
    await handleFile(virtualFile);
  };

  const handleCommit = async (mode: "new_version" | "overwrite") => {
    if (!file) return;
    setImporting(true);
    setErrMsg("");
    try {
      const res = await api.importResumeDocument(file, {
        mode,
        resumeId: activeVersion?.id,
        title: newTitle.trim() || undefined,
      });
      if (mode === "new_version" && res.version) {
        const list = await api.listResumes();
        useResumeStore.setState({ versions: list });
        await selectVersion(res.version.id);
      } else if (mode === "overwrite" && res.version) {
        applyExternalDocument(res.version.document_json);
        await flushSave();
      }
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "导入失败");
    } finally {
      setImporting(false);
    }
  };

  const missingContacts: string[] = [];
  if (preview) {
    if (!preview.document.basics.phone) missingContacts.push("电话");
    if (!preview.document.basics.email) missingContacts.push("邮箱");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="resume-import-modal"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2">
            <FileUp className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">导入旧简历一键填充</h2>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              data-testid="import-mode-file"
              onClick={() => {
                setInputMode("file");
                setErrMsg("");
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                inputMode === "file"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <UploadCloud className="h-3.5 w-3.5" />
              上传文件
            </button>
            <button
              type="button"
              data-testid="import-mode-paste"
              onClick={() => {
                setInputMode("paste");
                setErrMsg("");
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                inputMode === "paste"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              粘贴 Markdown / 文本
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 rc-scroll">
          {inputMode === "file" ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center transition hover:border-[#0f6eb4] hover:bg-sky-50/40"
            >
              <UploadCloud className="h-8 w-8 text-[#0f6eb4]" />
              <div className="text-xs font-medium text-slate-800">
                点击或拖拽上传旧简历（支持 PDF / Word .docx / Markdown .md / TXT）
              </div>
              <div className="text-[11px] text-slate-500">
                自动拆解姓名、联系方式、教育、实习、项目、技能与荣誉（先预览确认，不覆盖原数据）
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.md,.markdown,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
              />
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <div className="text-xs font-medium text-slate-700">
                直接粘贴从教程、备忘录或文档复制的 Markdown / 纯文本简历：
              </div>
              <textarea
                rows={7}
                data-testid="import-paste-textarea"
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={`# 姓名\n电话：138-0000-0000 | 邮箱：name@example.com\n\n## 教育背景\n### 学校 · 专业（2022.09 - 2026.06）\n- GPA: 3.7 / 4.0`}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="import-paste-parse-btn"
                  disabled={busy || !pastedText.trim()}
                  onClick={() => void handleParsePaste()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  解析预览
                </button>
              </div>
            </div>
          )}

          {errMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errMsg}
            </div>
          )}

          {busy && (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-[#0f6eb4]" />
              正在解析简历结构...
            </div>
          )}

          {preview && (
            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>解析预览：{preview.summary.name || "未识别姓名"}</span>
                  {preview.summary.target_role && (
                    <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10.5px] font-normal text-[#0f6eb4]">
                      {preview.summary.target_role}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-600">
                  <Sparkles className="h-3 w-3 text-[#0f6eb4]" />
                  {preview.parse_mode === "llm" ? "AI 智能解析" : "本地结构解析"}
                </span>
              </div>

              {missingContacts.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-800">
                  提示：未检测到{missingContacts.join("、")}，导入后可在左侧个人信息区补全。
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-lg bg-slate-50 py-1.5">
                  <div className="text-slate-400">识别模块</div>
                  <div className="font-semibold text-slate-900">{preview.summary.module_count} 个</div>
                </div>
                <div className="rounded-lg bg-slate-50 py-1.5">
                  <div className="text-slate-400">经历/条目</div>
                  <div className="font-semibold text-slate-900">{preview.summary.entry_count} 条</div>
                </div>
                <div className="rounded-lg bg-slate-50 py-1.5">
                  <div className="text-slate-400">正文要点</div>
                  <div className="font-semibold text-slate-900">{preview.summary.bullet_count} 条</div>
                </div>
              </div>

              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1 text-[11px] rc-scroll">
                {preview.document.modules.map((m) => (
                  <div key={m.id} className="rounded border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                    <span className="font-semibold text-slate-800">{m.title}</span>
                    <span className="ml-2 text-slate-500">
                      {m.items.length > 0
                        ? m.items.map((it) => it.title || it.school || it.category).filter(Boolean).join("、")
                        : m.content.slice(0, 50)}
                    </span>
                  </div>
                ))}
              </div>

              {preview.warnings.length > 0 && (
                <ul className="space-y-0.5 rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-800">
                  {preview.warnings.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              )}

              <label className="block text-[11px]">
                <span className="mb-1 block text-slate-600">新版本名称</span>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                />
              </label>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleCommit("overwrite")}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  覆盖当前简历（可撤销）
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleCommit("new_version")}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                >
                  {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  导入为新版本并切换
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
