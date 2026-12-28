import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FileJson,
  FilePlus2,
  FolderKanban,
  Loader2,
  Pencil,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { getTemplateMeta } from "../../engine/templateLoader";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { ResumeImportPayload, TemplateId } from "../../types/resume";

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // fallback below
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

function formatUpdatedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

export const MyResumesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const versions = useResumeStore((s) => s.versions);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const selectVersion = useResumeStore((s) => s.selectVersion);
  const createBlankResume = useResumeStore((s) => s.createBlankResume);
  const duplicateVersion = useResumeStore((s) => s.duplicateVersion);
  const renameVersionById = useResumeStore((s) => s.renameVersionById);
  const deleteVersion = useResumeStore((s) => s.deleteVersion);
  const importFromJson = useResumeStore((s) => s.importFromJson);
  const flushSave = useResumeStore((s) => s.flushSave);
  const templates = useWorkbenchStore((s) => s.templates);
  const facts = useVaultStore((s) => s.facts);

  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busyKey, setBusyKey] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createRole, setCreateRole] = useState("");
  const [createPages, setCreatePages] = useState(1);
  const [createTpl, setCreateTpl] = useState<TemplateId>(
    (activeVersion?.template_id as TemplateId) || "classic-blue"
  );
  const [createMode, setCreateMode] = useState<"blank" | "sample" | "vault">("blank");
  const [pickedFactIds, setPickedFactIds] = useState<string[]>([]);

  const [showPaste, setShowPaste] = useState(false);
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteContent, setPasteContent] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState("");
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const tid of timersRef.current) {
        window.clearTimeout(tid);
      }
      timersRef.current = [];
    };
  }, []);

  const scheduleTimer = (fn: () => void, ms: number) => {
    const tid = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((id) => id !== tid);
      fn();
    }, ms);
    timersRef.current.push(tid);
  };

  const flashNotice = (msg: string) => {
    setErrorMsg("");
    setNotice(msg);
    scheduleTimer(() => setNotice((cur) => (cur === msg ? "" : cur)), 2400);
  };

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase();
    if (!kw) return versions;
    return versions.filter(
      (v) =>
        v.title.toLowerCase().includes(kw) ||
        (v.target_role || "").toLowerCase().includes(kw)
    );
  }, [versions, query]);

  const handleSaveCurrent = async () => {
    setBusyKey("save");
    try {
      await flushSave();
      flashNotice("当前简历已保存");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusyKey("");
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey("create");
    setErrorMsg("");
    try {
      await createBlankResume({
        title: createTitle.trim() || "未命名简历",
        targetRole: createRole.trim(),
        targetPages: createPages,
        templateId: createTpl,
        useSample: createMode === "sample",
        factIds: createMode === "vault" ? pickedFactIds : undefined,
      });
      setShowCreate(false);
      setCreateTitle("");
      setCreateRole("");
      setCreateMode("blank");
      setPickedFactIds([]);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "创建简历失败");
    } finally {
      setBusyKey("");
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = pasteContent.trim();
    if (!raw) {
      setErrorMsg("请先粘贴简历内容（支持 Markdown、纯文本或 JSON）");
      return;
    }
    setBusyKey("paste");
    setErrorMsg("");
    try {
      if (raw.startsWith("{")) {
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
        if (
          parsed &&
          ("document" in parsed ||
            "document_json" in parsed ||
            ("basics" in parsed && "modules" in parsed))
        ) {
          const docCandidate = (
            "document" in parsed
              ? parsed.document
              : "document_json" in parsed
              ? parsed.document_json
              : parsed
          ) as ResumeImportPayload["document"];
          const payload: ResumeImportPayload = {
            title:
              pasteTitle.trim() ||
              (typeof parsed.title === "string" && parsed.title.trim()) ||
              "粘贴导入简历",
            target_role:
              (typeof parsed.target_role === "string" && parsed.target_role) ||
              String((docCandidate?.basics?.target_role) || ""),
            target_pages:
              typeof parsed.target_pages === "number" ? parsed.target_pages : 1,
            document: docCandidate,
          };
          await importFromJson(JSON.stringify(payload));
          setShowPaste(false);
          setPasteTitle("");
          setPasteContent("");
          onClose();
          return;
        }
      }

      const fileName = `${(pasteTitle.trim() || "粘贴简历").replace(/[\\/:*?"<>|]/g, "_")}.md`;
      const file = new File([raw], fileName, { type: "text/markdown" });
      const res = await api.importResumeDocument(file, {
        mode: "new_version",
        title: pasteTitle.trim() || "粘贴简历",
      });
      const list = await api.listResumes();
      useResumeStore.setState({ versions: list });
      if (res.version) {
        await selectVersion(res.version.id);
      }
      setShowPaste(false);
      setPasteTitle("");
      setPasteContent("");
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "粘贴解析失败");
    } finally {
      setBusyKey("");
    }
  };

  const handleDuplicate = async (id: string) => {
    setBusyKey(`dup:${id}`);
    setErrorMsg("");
    try {
      await duplicateVersion(id);
      flashNotice("已复制新简历副本");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "复制副本失败");
    } finally {
      setBusyKey("");
    }
  };

  const handleCopyMarkdown = async (id: string) => {
    setBusyKey(`md:${id}`);
    setErrorMsg("");
    try {
      if (id === activeVersion?.id) await flushSave();
      const md = await api.exportMarkdown(id);
      await copyTextToClipboard(md);
      setCopiedKey(`md:${id}`);
      flashNotice("简历全文（Markdown）已复制，可直接粘贴使用");
      scheduleTimer(() => setCopiedKey((cur) => (cur === `md:${id}` ? "" : cur)), 1800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "复制全文失败");
    } finally {
      setBusyKey("");
    }
  };

  const handleCopyJson = async (id: string) => {
    setBusyKey(`json:${id}`);
    setErrorMsg("");
    try {
      if (id === activeVersion?.id) await flushSave();
      const payload = await api.exportJson(id);
      await copyTextToClipboard(JSON.stringify(payload, null, 2));
      setCopiedKey(`json:${id}`);
      flashNotice("简历 JSON 已复制，可通过「粘贴新建」无损还原");
      setTimeout(() => setCopiedKey((cur) => (cur === `json:${id}` ? "" : cur)), 1800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "复制 JSON 失败");
    } finally {
      setBusyKey("");
    }
  };

  const handleRenameSubmit = async (id: string) => {
    if (!editingTitle.trim()) return;
    setBusyKey(`ren:${id}`);
    try {
      await renameVersionById(id, editingTitle.trim());
      setEditingId(null);
      flashNotice("已重命名");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "重命名失败");
    } finally {
      setBusyKey("");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="my-resumes-modal"
      >
        {/* 顶栏标题 */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-[#0f6eb4]">
              <FolderKanban className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                我的简历库（共 {versions.length} 份）
              </h2>
              <p className="text-[11px] text-slate-500">
                所有简历自动保存在本地 SQLite 数据库，下次打开可直接继续编辑、复制副本或复制全文粘贴使用
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 工具栏 */}
        <div className="space-y-2.5 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索简历名称或目标岗位..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
            </div>
            <button
              type="button"
              data-testid="my-resumes-save-now"
              disabled={busyKey === "save"}
              onClick={() => void handleSaveCurrent()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {busyKey === "save" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5 text-emerald-600" />
              )}
              保存当前
            </button>
            <button
              type="button"
              data-testid="my-resumes-paste-btn"
              onClick={() => {
                setShowPaste((v) => !v);
                setShowCreate(false);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                showPaste
                  ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-[#0f6eb4]" />
              粘贴新建
            </button>
            <button
              type="button"
              data-testid="my-resumes-create-btn"
              onClick={() => {
                setShowCreate((v) => !v);
                setShowPaste(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              新建简历
            </button>
          </div>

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

          {showCreate && (
            <form
              onSubmit={handleCreateSubmit}
              className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  placeholder="简历名称（如：某厂后端一页版）"
                  className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4] sm:col-span-4"
                />
                <input
                  value={createRole}
                  onChange={(e) => setCreateRole(e.target.value)}
                  placeholder="目标岗位（可选）"
                  className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4] sm:col-span-3"
                />
                <select
                  value={createTpl}
                  onChange={(e) => setCreateTpl(e.target.value as TemplateId)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs sm:col-span-2"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  value={createPages}
                  onChange={(e) => setCreatePages(Number(e.target.value))}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs sm:col-span-1"
                >
                  <option value={1}>1 页</option>
                  <option value={2}>2 页</option>
                </select>
                <button
                  type="submit"
                  disabled={busyKey === "create"}
                  className="inline-flex items-center justify-center rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 sm:col-span-2"
                >
                  {busyKey === "create" ? "创建中..." : "创建并打开"}
                </button>
              </div>

              {/* 初始内容来源（3 选 1） */}
              <div className="space-y-2 border-t border-slate-100 pt-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-600">初始内容：</span>
                  <button
                    type="button"
                    data-testid="create-mode-blank"
                    onClick={() => setCreateMode("blank")}
                    className={`rounded-md border px-2.5 py-1 transition ${
                      createMode === "blank"
                        ? "border-[#0f6eb4] bg-sky-50 font-medium text-[#0f6eb4]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    纯空白简历
                  </button>
                  <button
                    type="button"
                    data-testid="create-mode-sample"
                    onClick={() => setCreateMode("sample")}
                    className={`rounded-md border px-2.5 py-1 transition ${
                      createMode === "sample"
                        ? "border-[#0f6eb4] bg-sky-50 font-medium text-[#0f6eb4]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    填入标准示例
                  </button>
                  <button
                    type="button"
                    data-testid="create-mode-vault"
                    onClick={() => setCreateMode("vault")}
                    className={`rounded-md border px-2.5 py-1 transition ${
                      createMode === "vault"
                        ? "border-[#0f6eb4] bg-sky-50 font-medium text-[#0f6eb4]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    从资料库挑选（{facts.length}）
                  </button>
                </div>

                {createMode === "sample" && (
                  <p className="text-[11px] text-slate-500">
                    将预填「周屿安 · 后端与 AI 应用」完整一页示例内容，并保留所选模板风格，方便直接替换文字。
                  </p>
                )}

                {createMode === "vault" && (
                  <div
                    data-testid="create-vault-picker"
                    className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5"
                  >
                    <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                      <span>仅将勾选的资料组装到新简历（已选 {pickedFactIds.length} 条）</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPickedFactIds(facts.map((f) => f.id))}
                          className="text-[#0f6eb4] hover:underline"
                        >
                          全选
                        </button>
                        <button
                          type="button"
                          onClick={() => setPickedFactIds([])}
                          className="text-slate-500 hover:text-slate-800"
                        >
                          清空
                        </button>
                      </div>
                    </div>
                    {facts.length === 0 ? (
                      <div className="py-2 text-center text-slate-400">资料库暂无条目</div>
                    ) : (
                      <div className="max-h-36 space-y-1 overflow-y-auto pr-1 rc-scroll">
                        {facts.map((f) => (
                          <label
                            key={f.id}
                            className="flex cursor-pointer items-center gap-2 rounded bg-white px-2 py-1 text-[11px] text-slate-700 ring-1 ring-slate-200/70 hover:bg-sky-50/50"
                          >
                            <input
                              type="checkbox"
                              data-testid={`create-pick-fact-${f.id}`}
                              checked={pickedFactIds.includes(f.id)}
                              onChange={() =>
                                setPickedFactIds((prev) =>
                                  prev.includes(f.id)
                                    ? prev.filter((id) => id !== f.id)
                                    : [...prev, f.id]
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0f6eb4]"
                            />
                            <span className="truncate font-medium">{f.title}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </form>
          )}

          {showPaste && (
            <form
              onSubmit={handlePasteSubmit}
              data-testid="my-resumes-paste-panel"
              className="space-y-2 rounded-xl border border-sky-200 bg-white p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="新简历名称（可选，如：粘贴版简历）"
                  className="min-w-[200px] flex-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
                />
                <span className="text-[11px] text-slate-500">
                  支持直接粘贴 Markdown、纯文本经历或本系统复制的 JSON
                </span>
              </div>
              <textarea
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                rows={5}
                placeholder="在这里 Ctrl+V 粘贴 Markdown 简历、纯文本内容，或从「复制 JSON」得到的 JSON 数据..."
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11.5px] leading-relaxed outline-none focus:border-[#0f6eb4] focus:bg-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaste(false)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "paste"}
                  className="inline-flex items-center gap-1 rounded-md bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
                >
                  {busyKey === "paste" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  识别并保存为新简历
                </button>
              </div>
            </form>
          )}
        </div>

        {/* 卡片网格 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 rc-scroll">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              没有找到匹配的简历，可以点击上方「新建空白」或「粘贴新建」
            </div>
          ) : (
            <div
              className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"
              data-testid="my-resumes-grid"
            >
              {filtered.map((ver) => {
                const isActive = ver.id === activeVersion?.id;
                const tpl = getTemplateMeta(ver.template_id, templates);
                const accent = tpl.default_style.accent_color || "#0f6eb4";
                return (
                  <div
                    key={ver.id}
                    data-testid={`resume-card-${ver.id}`}
                    className={`flex flex-col overflow-hidden rounded-xl border bg-white transition ${
                      isActive
                        ? "border-[#0f6eb4] ring-1 ring-[#0f6eb4]/25"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />
                    <div className="flex flex-1 flex-col p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        {editingId === ver.id ? (
                          <div className="flex w-full items-center gap-1">
                            <input
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void handleRenameSubmit(ver.id);
                                if (e.key === "Escape") setEditingId(null);
                              }}
                              className="min-w-0 flex-1 rounded border border-[#0f6eb4] px-2 py-0.5 text-xs outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameSubmit(ver.id)}
                              className="rounded bg-[#0f6eb4] px-2 py-0.5 text-[10.5px] text-white"
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded border border-slate-200 px-1.5 py-0.5 text-[10.5px] text-slate-500"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <>
                            <h3 className="line-clamp-2 min-w-0 flex-1 text-xs font-semibold text-slate-900">
                              {ver.title}
                            </h3>
                            <div className="flex shrink-0 items-center gap-1">
                              {isActive && (
                                <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-[#0f6eb4]">
                                  当前
                                </span>
                              )}
                              {ver.is_master && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                  母版
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      <div className="mt-2 space-y-1 text-[11px] text-slate-500">
                        <div className="truncate">
                          岗位：{ver.target_role || "未设置目标岗位"}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-slate-400">
                          <span>模板：{tpl.name}</span>
                          <span>{ver.target_pages} 页</span>
                          <span>内容分 {ver.anti_slop_score}</span>
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          更新：{formatUpdatedAt(ver.updated_at)}
                        </div>
                      </div>

                      <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                        <button
                          type="button"
                          data-testid={`open-resume-${ver.id}`}
                          onClick={() => {
                            void selectVersion(ver.id).then(() => onClose());
                          }}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                            isActive
                              ? "bg-sky-50 text-[#0f6eb4] hover:bg-sky-100"
                              : "bg-slate-900 text-white hover:bg-slate-800"
                          }`}
                        >
                          {isActive ? "继续编辑" : "打开编辑"}
                        </button>
                        <button
                          type="button"
                          data-testid={`duplicate-resume-${ver.id}`}
                          disabled={busyKey === `dup:${ver.id}`}
                          onClick={() => void handleDuplicate(ver.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                          title="基于此份复制出一个新副本"
                        >
                          <CopyPlus className="h-3 w-3" />
                          复制一份
                        </button>
                        <button
                          type="button"
                          data-testid={`copy-resume-md-${ver.id}`}
                          disabled={busyKey === `md:${ver.id}`}
                          onClick={() => void handleCopyMarkdown(ver.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                          title="复制整份简历纯文本/Markdown 到剪贴板"
                        >
                          {copiedKey === `md:${ver.id}` ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedKey === `md:${ver.id}` ? "已复制" : "复制全文"}
                        </button>
                        <button
                          type="button"
                          data-testid={`copy-resume-json-${ver.id}`}
                          disabled={busyKey === `json:${ver.id}`}
                          onClick={() => void handleCopyJson(ver.id)}
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10.5px] text-slate-600 hover:bg-slate-50"
                          title="复制结构化 JSON（可用于跨版本粘贴新建）"
                        >
                          {copiedKey === `json:${ver.id}` ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <FileJson className="h-3 w-3" />
                          )}
                          JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(ver.id);
                            setEditingTitle(ver.title);
                          }}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="重命名"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        {versions.length > 1 &&
                          (confirmDeleteId === ver.id ? (
                            <div className="ml-auto flex items-center gap-1">
                              <button
                                type="button"
                                data-testid={`confirm-delete-resume-${ver.id}`}
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  void deleteVersion(ver.id);
                                }}
                                className="rounded bg-rose-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-rose-700"
                              >
                                确认删
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-slate-200 px-1.5 py-0.5 text-[10.5px] text-slate-500"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid={`delete-resume-${ver.id}`}
                              onClick={() => setConfirmDeleteId(ver.id)}
                              className="ml-auto rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="删除这份简历"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
