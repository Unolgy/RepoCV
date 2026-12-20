import type {
  FactConflict,
  FactItem,
  FactItemCreate,
  PhotoUploadResponse,
  VerificationStatus,
} from "../types/fact";
import type {
  LintReport,
  ResumeDocument,
  ResumeImportPayload,
  ResumeSnapshot,
  ResumeVersion,
  ResumeVersionSummary,
  SmartOnePagePlan,
  StyleConfig,
  TemplateId,
} from "../types/resume";
import type {
  ConnectionTestResponse,
  GitProvider,
  GitRepo,
  IngestedAsset,
  ScanJob,
  ScanJobEvent,
} from "../types/ingestion";
import type { MaskedSettingsResponse } from "../types/settings";
import type { PdfExportResponse, TemplateMeta } from "../types/template";

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let payload: unknown = null;
    let message = `请求失败 (${res.status})`;
    try {
      payload = await res.json();
      if (payload && typeof payload === "object" && "detail" in payload) {
        message = String((payload as { detail: unknown }).detail);
      }
    } catch {
      // 保留默认错误信息
    }
    throw new ApiError(res.status, message, payload);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  // 模板
  listTemplates: () => requestJson<TemplateMeta[]>("/api/v1/templates"),

  // 简历版本
  listResumes: () => requestJson<ResumeVersionSummary[]>("/api/v1/resumes"),
  getResume: (id: string) => requestJson<ResumeVersion>(`/api/v1/resumes/${id}`),
  createResume: (body: {
    title: string;
    target_role?: string;
    target_pages?: number;
    template_id?: TemplateId;
  }) =>
    requestJson<ResumeVersion>("/api/v1/resumes", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateResume: (
    id: string,
    body: {
      title?: string;
      target_role?: string;
      target_pages?: number;
      template_id?: TemplateId;
      style_config_json?: StyleConfig;
      document_json?: ResumeDocument;
    }
  ) =>
    requestJson<ResumeVersion>(`/api/v1/resumes/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteResume: (id: string) =>
    requestJson<void>(`/api/v1/resumes/${id}`, { method: "DELETE" }),
  forkResume: (
    id: string,
    body: {
      title: string;
      target_role?: string;
      target_pages?: number;
      template_id?: TemplateId;
    }
  ) =>
    requestJson<ResumeVersion>(`/api/v1/resumes/${id}/fork`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 快照
  listSnapshots: (resumeId: string) =>
    requestJson<ResumeSnapshot[]>(`/api/v1/resumes/${resumeId}/snapshots`),
  createSnapshot: (resumeId: string, label: string) =>
    requestJson<ResumeSnapshot>(`/api/v1/resumes/${resumeId}/snapshots`, {
      method: "POST",
      body: JSON.stringify({ label }),
    }),
  restoreSnapshot: (resumeId: string, snapshotId: string) =>
    requestJson<ResumeVersion>(
      `/api/v1/resumes/${resumeId}/snapshots/${snapshotId}/restore`,
      { method: "POST" }
    ),

  // JSON 导入导出
  exportJson: (resumeId: string) =>
    requestJson<ResumeImportPayload>(`/api/v1/resumes/${resumeId}/export/json`),
  importJson: (payload: ResumeImportPayload) =>
    requestJson<ResumeVersion>("/api/v1/resumes/import/json", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // 诊断体检与智能一页
  lintResume: (resumeId: string) =>
    requestJson<LintReport>(`/api/v1/resumes/${resumeId}/lint`, { method: "POST" }),
  planSmartOnePage: (
    resumeId: string,
    body: { content_height_mm: number; target_pages: number; style: StyleConfig }
  ) =>
    requestJson<SmartOnePagePlan>(`/api/v1/resumes/${resumeId}/smart-one-page/plan`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 导出矢量 PDF（返回验页报告）与可编辑 HTML
  exportPdfReport: (resumeId: string, allowUnconfirmed = false) =>
    requestJson<PdfExportResponse>(
      `/api/v1/resumes/${resumeId}/export/pdf-report?allow_unconfirmed=${allowUnconfirmed}`,
      { method: "POST" }
    ),
  exportEditableHtml: async (resumeId: string): Promise<string> => {
    const res = await fetch(`/api/v1/resumes/${resumeId}/export/editable-html`, {
      method: "POST",
    });
    if (!res.ok) {
      throw new ApiError(res.status, `导出可编辑 HTML 失败 (${res.status})`);
    }
    return await res.text();
  },

  // 事实档案库与冲突
  listFacts: (params?: { fact_type?: string; status?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.fact_type && params.fact_type !== "all") qs.set("fact_type", params.fact_type);
    if (params?.status && params.status !== "all") qs.set("status", params.status);
    if (params?.q?.trim()) qs.set("q", params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return requestJson<FactItem[]>(`/api/v1/facts${suffix}`);
  },
  createFact: (body: FactItemCreate) =>
    requestJson<FactItem>("/api/v1/facts", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateFact: (id: string, body: Partial<FactItemCreate>) =>
    requestJson<FactItem>(`/api/v1/facts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteFact: (id: string) =>
    requestJson<void>(`/api/v1/facts/${id}`, { method: "DELETE" }),
  batchVerifyFacts: (fact_ids: string[], verification_status: VerificationStatus) =>
    requestJson<{ updated: number }>("/api/v1/facts/batch-verify", {
      method: "POST",
      body: JSON.stringify({ fact_ids, verification_status }),
    }),
  listConflicts: (status: "open" | "resolved" | "all" = "open") =>
    requestJson<FactConflict[]>(`/api/v1/facts/conflicts?status=${status}`),
  resolveConflict: (conflictId: string, resolvedFactId: string) =>
    requestJson<FactConflict>(`/api/v1/facts/conflicts/${conflictId}/resolve`, {
      method: "POST",
      body: JSON.stringify({ resolved_fact_id: resolvedFactId }),
    }),
  uploadPhoto: async (file: File): Promise<PhotoUploadResponse> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/v1/assets/photo", { method: "POST", body: form });
    if (!res.ok) {
      let msg = `上传证件照失败 (${res.status})`;
      try {
        const data = (await res.json()) as { detail?: string };
        if (data.detail) msg = data.detail;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return (await res.json()) as PhotoUploadResponse;
  },

  // 加密系统配置与连通性测试
  getSettings: () => requestJson<MaskedSettingsResponse>("/api/v1/settings"),
  updateSettingsSection: (
    section: "llm_text" | "llm_vision" | "git_github" | "git_gitee",
    payload: Record<string, unknown>
  ) =>
    requestJson<MaskedSettingsResponse>(`/api/v1/settings/${section}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  testConnection: (section: "llm_text" | "llm_vision" | "git_github" | "git_gitee") =>
    requestJson<ConnectionTestResponse>("/api/v1/settings/test-connection", {
      method: "POST",
      body: JSON.stringify({ section }),
    }),

  // Git 仓库取证三段式漏斗
  listGitRepos: () => requestJson<GitRepo[]>("/api/v1/ingest/git/repos"),
  inventoryGitRepos: (body: {
    provider: GitProvider;
    target: string;
    include_private?: boolean;
    use_gh_cli?: boolean;
  }) =>
    requestJson<GitRepo[]>("/api/v1/ingest/git/inventory", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateGitSelection: (selected_repo_ids: string[]) =>
    requestJson<GitRepo[]>("/api/v1/ingest/git/selection", {
      method: "PATCH",
      body: JSON.stringify({ selected_repo_ids }),
    }),
  startGitDeepRead: (body: { repo_ids?: string[]; max_tokens_per_repo?: number }) =>
    requestJson<ScanJob>("/api/v1/ingest/git/deep-read", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 本地文件夹多模态识别与资产管理
  listIngestedAssets: () => requestJson<IngestedAsset[]>("/api/v1/ingest/assets"),
  scanFolderPath: (body: { folder_path: string; recursive?: boolean; force_rescan?: boolean }) =>
    requestJson<ScanJob>("/api/v1/ingest/folder/scan-path", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  uploadFolderFiles: async (files: File[], forceRescan = false): Promise<ScanJob> => {
    const form = new FormData();
    form.append("force_rescan", String(forceRescan));
    for (const file of files) {
      form.append("files", file);
    }
    const res = await fetch("/api/v1/ingest/folder/upload", { method: "POST", body: form });
    if (!res.ok) {
      let msg = `上传文件失败 (${res.status})`;
      try {
        const body = (await res.json()) as { detail?: string };
        if (body.detail) msg = body.detail;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return (await res.json()) as ScanJob;
  },
  linkAssetToProject: (assetId: string, project_fact_id: string | null) =>
    requestJson<IngestedAsset>(`/api/v1/ingest/assets/${assetId}/link-project`, {
      method: "PATCH",
      body: JSON.stringify({ project_fact_id }),
    }),
  deleteAsset: (assetId: string) =>
    requestJson<void>(`/api/v1/ingest/assets/${assetId}`, { method: "DELETE" }),

  getScanJob: (jobId: string) => requestJson<ScanJob>(`/api/v1/ingest/jobs/${jobId}`),

  subscribeJobStream: (
    jobId: string,
    onEvent: (eventType: string, payload: ScanJobEvent) => void,
    onDone?: (payload: ScanJobEvent) => void,
    onError?: (payload: ScanJobEvent) => void
  ): (() => void) => {
    const es = new EventSource(`/api/v1/ingest/jobs/${jobId}/stream`);
    const knownEvents = [
      "stage",
      "repo_progress",
      "file_read",
      "file_hashed",
      "file_skipped_cached",
      "file_classified",
      "file_progress",
      "photo_cropped",
      "fact_created",
      "conflict_detected",
      "slop_filtered",
      "warning",
    ];
    for (const evt of knownEvents) {
      es.addEventListener(evt, (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data) as ScanJobEvent;
          onEvent(evt, data);
        } catch {
          // ignore malformed event
        }
      });
    }
    es.addEventListener("done", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data) as ScanJobEvent;
        onEvent("done", data);
        onDone?.(data);
      } finally {
        es.close();
      }
    });
    es.addEventListener("error", (e) => {
      if (e instanceof MessageEvent && e.data) {
        try {
          const data = JSON.parse(e.data) as ScanJobEvent;
          onEvent("error", data);
          onError?.(data);
        } catch {
          onError?.({ event: "error", message: "流连接异常中断" });
        }
        es.close();
      }
    });
    return () => es.close();
  },
};
