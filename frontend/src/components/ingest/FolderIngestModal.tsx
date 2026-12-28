import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import { withAccessTokenUrl } from "../../api/auth";
import { api } from "../../api/client";
import { isDesktopApp, pickDirectory } from "../../utils/desktopBridge";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { AssetCategory, IngestedAsset, ScanJobEvent } from "../../types/ingestion";

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  pdf_text: "文本 PDF",
  pdf_scanned: "扫描版 PDF",
  docx: "Word 文档",
  markdown: "Markdown / TXT",
  id_photo: "1 寸证件照",
  certificate: "获奖证书",
  transcript: "成绩单",
  project_screenshot: "项目截图",
  other: "其他图片",
};

export const FolderIngestModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const loadVault = useVaultStore((s) => s.loadVault);
  const facts = useVaultStore((s) => s.facts);
  const conflictsCount = useVaultStore((s) => s.conflicts.length);
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);

  const [mode, setMode] = useState<"upload" | "path">("upload");
  const [folderPath, setFolderPath] = useState("");
  const [recursive, setRecursive] = useState(true);
  const [forceRescan, setForceRescan] = useState(false);

  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [events, setEvents] = useState<ScanJobEvent[]>([]);
  const [summary, setSummary] = useState<ScanJobEvent | null>(null);
  const [assets, setAssets] = useState<IngestedAsset[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  const projectFacts = facts.filter((f) => f.fact_type === "project");

  const refreshAssets = async () => {
    try {
      setAssets(await api.listIngestedAssets());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshAssets();
    return () => {
      unsubRef.current?.();
    };
  }, []);

  const watchJob = (jobId: string) => {
    setRunning(true);
    setEvents([]);
    setSummary(null);
    setErrMsg("");
    unsubRef.current?.();
    unsubRef.current = api.subscribeJobStream(
      jobId,
      (eventType, payload) => {
        setEvents((prev) => [...prev.slice(-120), { ...payload, event: eventType }]);
      },
      async (donePayload) => {
        setRunning(false);
        setSummary(donePayload);
        await Promise.all([refreshAssets(), loadVault()]);
      },
      (errPayload) => {
        setRunning(false);
        setErrMsg(String(errPayload.message || "扫描任务异常"));
      }
    );
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;
    setErrMsg("");
    try {
      const job = await api.uploadFolderFiles(arr, forceRescan);
      watchJob(job.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "上传失败");
    }
  };

  const handleScanPath = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath.trim()) {
      setErrMsg("请输入本机资料文件夹路径");
      return;
    }
    setErrMsg("");
    try {
      const job = await api.scanFolderPath({
        folder_path: folderPath.trim(),
        recursive,
        force_rescan: forceRescan,
      });
      watchJob(job.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "启动扫描失败");
    }
  };

  const handleUsePhoto = (asset: IngestedAsset) => {
    updateDocument((draft) => {
      draft.basics.photo_asset_id = asset.id;
      draft.style.show_photo = true;
    });
    onClose();
  };

  const handleLinkProject = async (assetId: string, projectFactId: string) => {
    const updated = await api.linkAssetToProject(assetId, projectFactId || null);
    setAssets((prev) => prev.map((a) => (a.id === assetId ? updated : a)));
  };

  const handleDeleteAsset = async (assetId: string) => {
    try {
      await api.deleteAsset(assetId);
      setAssets((prev) => prev.filter((a) => a.id !== assetId));
      setConfirmDeleteId(null);
      await loadVault();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "删除资产失败");
    }
  };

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
            <FolderOpen className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">导入本地资料</h2>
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
          {errMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errMsg}
            </div>
          )}

          {conflictsCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveModal("conflicts")}
              className="flex w-full items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100/70"
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-amber-600" />
                发现 {conflictsCount} 处信息不一致，请核对
              </span>
              <span className="underline">去核对</span>
            </button>
          )}

          {/* 入口模式切换 */}
          <div className="flex items-center justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMode("upload")}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  mode === "upload"
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                上传文件
              </button>
              <button
                type="button"
                onClick={() => setMode("path")}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  mode === "path"
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                扫描本地文件夹
              </button>
              {mode === "upload" && (
                <>
                  <button
                    type="button"
                    data-testid="folder-pick-dir-btn"
                    onClick={() => dirInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-[#0f6eb4] hover:bg-sky-100"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    选择整个文件夹
                  </button>
                  <input
                    ref={dirInputRef}
                    type="file"
                    multiple
                    {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) void handleUploadFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </>
              )}
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={forceRescan}
                onChange={(e) => setForceRescan(e.target.checked)}
                className="rounded border-slate-300"
              />
              强制重新识别全部文件
            </label>
          </div>

          {mode === "upload" ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void handleUploadFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${
                dragging
                  ? "border-[#0f6eb4] bg-sky-50"
                  : "border-slate-300 bg-slate-50/70 hover:border-[#0f6eb4]/60"
              }`}
            >
              <Upload className="mx-auto h-7 w-7 text-[#0f6eb4]" />
              <div className="mt-2 text-xs font-semibold text-slate-800">
                拖拽旧简历、证书、成绩单、项目截图或证件照至此，或点击批量选择
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                支持 PDF、Word、Markdown、TXT 及常见图片格式，已识别过的文件会自动跳过
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.md,.markdown,.txt,.jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void handleUploadFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
          ) : (
            <form
              onSubmit={handleScanPath}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
            >
              <div className="flex gap-2">
                <input
                  value={folderPath}
                  onChange={(e) => setFolderPath(e.target.value)}
                  placeholder="输入本地资料目录路径，例如 C:\Users\...\简历资料 或 /mnt/d/..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#0f6eb4]"
                />
                {isDesktopApp() && (
                  <button
                    type="button"
                    data-testid="folder-browse-native-btn"
                    onClick={async () => {
                      const picked = await pickDirectory("选择个人资料文件夹");
                      if (picked) setFolderPath(picked);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
                    浏览目录
                  </button>
                )}
                <button
                  type="submit"
                  disabled={running}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-2 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                >
                  {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  开始扫描
                </button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={recursive}
                  onChange={(e) => setRecursive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                递归扫描子目录
              </label>
            </form>
          )}

          {/* SSE 进度日志 */}
          {(running || events.length > 0) && (
            <div className="space-y-2">
              {summary && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>
                    扫描完成：新增解析 {String(summary.parsed_count ?? 0)} 个文件，跳过未变更文件{" "}
                    {String(summary.cached_skipped ?? 0)} 个，提取{" "}
                    {String(summary.facts_created ?? 0)} 条资料。
                  </span>
                </div>
              )}
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-slate-200 rc-scroll">
                {events.map((ev, i) => (
                  <div key={i} className="flex gap-2">
                    <span className="w-36 shrink-0 text-sky-400">[{ev.event}]</span>
                    <span className="min-w-0 flex-1 break-all">
                      {String(
                        ev.message ||
                          (ev.category ? `${ev.file_name} → ${ev.category}` : "") ||
                          (ev.sha256 ? `${ev.file_name} (${ev.sha256})` : "") ||
                          ev.file_name ||
                          ""
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 已导入多模态资产列表 */}
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-800">
              已导入文件（{assets.length}）
            </div>
            {assets.length === 0 ? (
              <div className="rounded-xl border border-slate-200 py-8 text-center text-xs text-slate-400">
                暂未导入外部文件
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {assets.map((asset) => {
                  const isImg = ["id_photo", "certificate", "transcript", "project_screenshot", "other"].includes(
                    asset.asset_category
                  );
                  return (
                    <div
                      key={asset.id}
                      className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3"
                    >
                      {isImg ? (
                        <img
                          src={withAccessTokenUrl(asset.cropped_url || asset.preview_url)}
                          alt={asset.file_name}
                          className="h-16 w-14 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-50"
                        />
                      ) : (
                        <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                          <ImageIcon className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-sky-50 px-1.5 py-0.2 text-[10px] font-medium text-[#0f6eb4]">
                            {CATEGORY_LABELS[asset.asset_category]}
                          </span>
                          <span className="truncate text-xs font-medium text-slate-800">
                            {asset.file_name}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-[10.5px] leading-snug text-slate-500">
                          {asset.extracted_text || "暂无文字摘要"}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {asset.asset_category === "id_photo" && (
                            <button
                              type="button"
                              onClick={() => handleUsePhoto(asset)}
                              className="inline-flex items-center gap-1 rounded bg-[#0f6eb4] px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#0d5e9b]"
                            >
                              <UserCheck className="h-3 w-3" />
                              设为当前证件照
                            </button>
                          )}
                          {asset.asset_category === "project_screenshot" && (
                            <select
                              value={asset.linked_project_fact_id || ""}
                              onChange={(e) => void handleLinkProject(asset.id, e.target.value)}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10.5px] text-slate-700"
                            >
                              <option value="">关联到项目...</option>
                              {projectFacts.map((pf) => (
                                <option key={pf.id} value={pf.id}>
                                  {pf.title}
                                </option>
                              ))}
                            </select>
                          )}
                          {confirmDeleteId === asset.id ? (
                            <span className="ml-auto inline-flex items-center gap-1">
                              <button
                                type="button"
                                data-testid={`confirm-delete-asset-${asset.id}`}
                                onClick={() => void handleDeleteAsset(asset.id)}
                                className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-700"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                              >
                                取消
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              data-testid="delete-asset-btn"
                              onClick={() => setConfirmDeleteId(asset.id)}
                              className="ml-auto rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="删除资产"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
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
    </div>
  );
};
