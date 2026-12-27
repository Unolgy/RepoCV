import React, { Suspense, lazy, useState } from "react";
import { History, Loader2, RotateCcw } from "lucide-react";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { ErrorBoundary } from "../common/ErrorBoundary";
import { ModalShell } from "./ModalShell";

const ConflictDiffModal = lazy(() => import("./ConflictDiffModal"));
const PdfExportModal = lazy(() => import("./PdfExportModal"));
const SettingsModal = lazy(() => import("./SettingsModal"));
const GitIngestModal = lazy(() =>
  import("../ingest/GitIngestModal").then((m) => ({ default: m.GitIngestModal }))
);
const FolderIngestModal = lazy(() =>
  import("../ingest/FolderIngestModal").then((m) => ({ default: m.FolderIngestModal }))
);
const CareerToolboxModal = lazy(() =>
  import("../career/CareerToolboxModal").then((m) => ({ default: m.CareerToolboxModal }))
);
const ApplicationTrackerModal = lazy(() =>
  import("../career/ApplicationTrackerModal").then((m) => ({
    default: m.ApplicationTrackerModal,
  }))
);
const MockInterviewModal = lazy(() =>
  import("../career/MockInterviewModal").then((m) => ({ default: m.MockInterviewModal }))
);
const MarkdownGuideModal = lazy(() =>
  import("./MarkdownGuideModal").then((m) => ({ default: m.MarkdownGuideModal }))
);
const TemplateGalleryModal = lazy(() =>
  import("./TemplateGalleryModal").then((m) => ({ default: m.TemplateGalleryModal }))
);
const VersionDiffModal = lazy(() =>
  import("./VersionDiffModal").then((m) => ({ default: m.VersionDiffModal }))
);
const ResumeImportModal = lazy(() =>
  import("./ResumeImportModal").then((m) => ({ default: m.ResumeImportModal }))
);
const MyResumesModal = lazy(() =>
  import("./MyResumesModal").then((m) => ({ default: m.MyResumesModal }))
);
const JobPilotModal = lazy(() =>
  import("../career/JobPilotModal").then((m) => ({ default: m.JobPilotModal }))
);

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

const ModalLoadingFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-[1px]">
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-lg">
      <Loader2 className="h-4 w-4 animate-spin text-[#0f6eb4]" />
      加载模块中...
    </div>
  </div>
);

export const WorkbenchModals: React.FC = () => {
  const activeModal = useWorkbenchStore((s) => s.activeModal);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const close = () => setActiveModal("none");

  if (activeModal === "none") return null;

  let content: React.ReactNode = null;
  if (activeModal === "conflicts") content = <ConflictDiffModal onClose={close} />;
  else if (activeModal === "export") content = <PdfExportModal onClose={close} />;
  else if (activeModal === "settings") content = <SettingsModal onClose={close} />;
  else if (activeModal === "snapshots") content = <SnapshotsModal onClose={close} />;
  else if (activeModal === "fork") content = <ForkModal onClose={close} />;
  else if (activeModal === "git_ingest") content = <GitIngestModal onClose={close} />;
  else if (activeModal === "folder_ingest") content = <FolderIngestModal onClose={close} />;
  else if (activeModal === "career_toolbox") content = <CareerToolboxModal onClose={close} />;
  else if (activeModal === "applications") content = <ApplicationTrackerModal onClose={close} />;
  else if (activeModal === "mock_interview") content = <MockInterviewModal onClose={close} />;
  else if (activeModal === "md_guide") content = <MarkdownGuideModal onClose={close} />;
  else if (activeModal === "template_gallery") content = <TemplateGalleryModal onClose={close} />;
  else if (activeModal === "version_diff") content = <VersionDiffModal onClose={close} />;
  else if (activeModal === "resume_import") content = <ResumeImportModal onClose={close} />;
  else if (activeModal === "my_resumes") content = <MyResumesModal onClose={close} />;
  else if (activeModal === "job_pilot") content = <JobPilotModal onClose={close} />;

  if (!content) return null;

  return (
    <ErrorBoundary fallbackTitle="弹窗模块渲染失败" onReset={close}>
      <Suspense fallback={<ModalLoadingFallback />}>{content}</Suspense>
    </ErrorBoundary>
  );
};
