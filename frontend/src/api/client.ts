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
import type { MaskedSettingsResponse, ModelDetectResponse } from "../types/settings";
import type {
  CustomSavedTemplate,
  PdfExportResponse,
  TemplateMeta,
  TemplateRecognizeResponse,
} from "../types/template";
import { withAccessTokenUrl } from "./auth";
import { careerApi } from "./careerApi";
import { ApiError, authFetch, requestJson } from "./http";
import { pilotApi } from "./pilotApi";

export { ApiError };

const coreApi = {
  // 模板
  listTemplates: () => requestJson<TemplateMeta[]>("/api/v1/templates"),
  listCustomTemplates: () => requestJson<CustomSavedTemplate[]>("/api/v1/templates/custom"),
  saveCustomTemplate: (body: { name: string; style_config: StyleConfig }) =>
    requestJson<CustomSavedTemplate>("/api/v1/templates/custom", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteCustomTemplate: (id: string) =>
    requestJson<void>(`/api/v1/templates/custom/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  // 简历版本
  listResumes: () => requestJson<ResumeVersionSummary[]>("/api/v1/resumes"),
  getResume: (id: string) => requestJson<ResumeVersion>(`/api/v1/resumes/${id}`),
  getSampleDocument: () => requestJson<ResumeDocument>("/api/v1/resumes/sample-document"),
  createResume: (body: {
    title: string;
    target_role?: string;
    target_pages?: number;
    template_id?: TemplateId;
    use_sample?: boolean;
    fact_ids?: string[];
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
  getSnapshot: (resumeId: string, snapshotId: string) =>
    requestJson<ResumeSnapshot & { document_json: ResumeDocument }>(
      `/api/v1/resumes/${resumeId}/snapshots/${snapshotId}`
    ),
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
  importResumeDocument: async (
    file: File,
    opts: { mode?: "preview" | "new_version" | "overwrite"; resumeId?: string; title?: string } = {}
  ): Promise<{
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
    version?: ResumeVersion;
  }> => {
    const form = new FormData();
    form.append("file", file);
    form.append("mode", opts.mode || "preview");
    if (opts.resumeId) form.append("resume_id", opts.resumeId);
    if (opts.title) form.append("title", opts.title);
    const res = await authFetch("/api/v1/resumes/import/document", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      let msg = `解析旧简历失败 (${res.status})`;
      try {
        const data = (await res.json()) as { detail?: string };
        if (data.detail) msg = data.detail;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return await res.json();
  },
  translateResume: (
    resumeId: string,
    body: { target_lang: "en" | "zh"; create_new_version?: boolean; title?: string }
  ) =>
    requestJson<{
      resume_id: string;
      title: string;
      target_lang: "en" | "zh";
      translation_mode: string;
      version: ResumeVersion;
    }>(`/api/v1/resumes/${resumeId}/translate`, {
      method: "POST",
      body: JSON.stringify(body),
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

  // 导出矢量 PDF（返回验页报告）、高清 PNG、原生 Word、Markdown 与可编辑 HTML
  exportPdfReport: (
    resumeId: string,
    allowUnconfirmed = false,
    opts?: {
      privacyMask?: boolean;
      maskIdentity?: boolean;
      downloadName?: string;
      includePreviews?: boolean;
    }
  ) => {
    const qs = new URLSearchParams();
    qs.set("allow_unconfirmed", String(allowUnconfirmed));
    if (opts?.privacyMask) qs.set("privacy_mask", "true");
    if (opts?.maskIdentity) qs.set("mask_identity", "true");
    if (opts?.downloadName?.trim()) qs.set("download_name", opts.downloadName.trim());
    if (opts?.includePreviews === false) qs.set("include_previews", "false");
    return requestJson<PdfExportResponse>(
      `/api/v1/resumes/${resumeId}/export/pdf-report?${qs.toString()}`,
      { method: "POST" }
    );
  },
  exportPng: async (
    resumeId: string,
    opts?: { privacyMask?: boolean; maskIdentity?: boolean; stitched?: boolean; dpi?: number }
  ): Promise<{ blob: Blob; ext: "png" | "zip" }> => {
    const qs = new URLSearchParams();
    if (opts?.privacyMask) qs.set("privacy_mask", "true");
    if (opts?.maskIdentity) qs.set("mask_identity", "true");
    if (opts?.stitched === false) qs.set("stitched", "false");
    if (opts?.dpi) qs.set("dpi", String(opts.dpi));
    const res = await authFetch(`/api/v1/resumes/${resumeId}/export/png?${qs.toString()}`, {
      method: "POST",
    });
    if (!res.ok) {
      throw new ApiError(res.status, `导出 PNG 失败 (${res.status})`);
    }
    const contentType = res.headers.get("content-type") || "";
    const ext = contentType.includes("zip") ? "zip" : "png";
    return { blob: await res.blob(), ext };
  },
  exportDocx: async (
    resumeId: string,
    opts?: { privacyMask?: boolean; maskIdentity?: boolean }
  ): Promise<Blob> => {
    const qs = new URLSearchParams();
    if (opts?.privacyMask) qs.set("privacy_mask", "true");
    if (opts?.maskIdentity) qs.set("mask_identity", "true");
    const res = await authFetch(`/api/v1/resumes/${resumeId}/export/docx?${qs.toString()}`, {
      method: "POST",
    });
    if (!res.ok) {
      throw new ApiError(res.status, `导出 Word 失败 (${res.status})`);
    }
    return await res.blob();
  },
  exportMarkdown: async (
    resumeId: string,
    opts?: { privacyMask?: boolean; maskIdentity?: boolean }
  ): Promise<string> => {
    const qs = new URLSearchParams();
    if (opts?.privacyMask) qs.set("privacy_mask", "true");
    if (opts?.maskIdentity) qs.set("mask_identity", "true");
    const res = await authFetch(`/api/v1/resumes/${resumeId}/export/markdown?${qs.toString()}`, {
      method: "POST",
    });
    if (!res.ok) {
      throw new ApiError(res.status, `导出 Markdown 失败 (${res.status})`);
    }
    return await res.text();
  },
  recognizeTemplateStyle: async (
    file: File,
    forceRefresh = false
  ): Promise<TemplateRecognizeResponse> => {
    const form = new FormData();
    form.append("file", file);
    const suffix = forceRefresh ? "?force_refresh=true" : "";
    const res = await authFetch(`/api/v1/templates/recognize-style${suffix}`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      let msg = `识别模板失败 (${res.status})`;
      try {
        const data = (await res.json()) as { detail?: string };
        if (data.detail) msg = data.detail;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return (await res.json()) as TemplateRecognizeResponse;
  },
  exportEditableHtml: async (
    resumeId: string,
    opts?: { privacyMask?: boolean; maskIdentity?: boolean }
  ): Promise<string> => {
    const qs = new URLSearchParams();
    if (opts?.privacyMask) qs.set("privacy_mask", "true");
    if (opts?.maskIdentity) qs.set("mask_identity", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const res = await authFetch(`/api/v1/resumes/${resumeId}/export/editable-html${suffix}`, {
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
  batchDeleteFacts: (fact_ids: string[]) =>
    requestJson<{ deleted: number }>("/api/v1/facts/batch-delete", {
      method: "POST",
      body: JSON.stringify({ fact_ids }),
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
    const res = await authFetch("/api/v1/assets/photo", { method: "POST", body: form });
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
  uploadInlineImage: async (
    file: File
  ): Promise<{ asset_id: string; url: string; width: number; height: number }> => {
    const form = new FormData();
    form.append("file", file);
    const res = await authFetch("/api/v1/assets/inline-image", { method: "POST", body: form });
    if (!res.ok) {
      let msg = `上传图片失败 (${res.status})`;
      try {
        const data = (await res.json()) as { detail?: string };
        if (data.detail) msg = data.detail;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return (await res.json()) as { asset_id: string; url: string; width: number; height: number };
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
  testConnection: (
    section: "llm_text" | "llm_vision" | "git_github" | "git_gitee",
    overrides: {
      base_url?: string;
      model?: string;
      api_key?: string;
      token?: string;
      use_gh_cli?: boolean;
    } = {}
  ) =>
    requestJson<ConnectionTestResponse>("/api/v1/settings/test-connection", {
      method: "POST",
      body: JSON.stringify({ section, ...overrides }),
    }),
  detectModels: (body: {
    section: "llm_text" | "llm_vision";
    base_url?: string;
    api_key?: string;
    model?: string;
  }) =>
    requestJson<ModelDetectResponse>("/api/v1/settings/detect-models", {
      method: "POST",
      body: JSON.stringify(body),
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
    const res = await authFetch("/api/v1/ingest/folder/upload", { method: "POST", body: form });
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
    const es = new EventSource(withAccessTokenUrl(`/api/v1/ingest/jobs/${jobId}/stream`));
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

  // 系统诊断、全库备份与清空演示数据
  getSystemDiagnostics: () =>
    requestJson<{
      db_size_bytes: number;
      wal_size_bytes: number;
      exports_count: number;
      scan_jobs_count: number;
      resume_count: number;
      fact_count: number;
      last_llm_error: {
        section: string;
        model: string;
        status_code: number | null;
        reason: string;
        timestamp: string;
      } | null;
      access_token_enabled: boolean;
      allowed_scan_roots_count: number;
    }>("/api/v1/system/diagnostics"),
  downloadSystemBackup: async (): Promise<{ blob: Blob; filename: string }> => {
    const res = await authFetch("/api/v1/system/backup");
    if (!res.ok) {
      throw new ApiError(res.status, `导出备份失败 (${res.status})`);
    }
    const cd = res.headers.get("Content-Disposition") || "";
    const match = cd.match(/filename="?([^";]+)"?/i);
    return {
      blob: await res.blob(),
      filename: match ? match[1] : "repocv_backup.zip",
    };
  },
  restoreSystemBackup: async (
    file: File
  ): Promise<{ restored: boolean; vault_files_count: number; resume_count: number }> => {
    const form = new FormData();
    form.append("file", file);
    const res = await authFetch("/api/v1/system/restore", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      let msg = `恢复备份失败 (${res.status})`;
      try {
        const data = (await res.json()) as { detail?: string };
        if (data.detail) msg = data.detail;
      } catch {
        // ignore
      }
      throw new ApiError(res.status, msg);
    }
    return (await res.json()) as { restored: boolean; vault_files_count: number; resume_count: number };
  },
  runSystemMaintenance: (body: { clean_exports?: boolean; checkpoint_wal?: boolean }) =>
    requestJson<{
      removed_exports_count: number;
      freed_bytes: number;
      diagnostics: {
        db_size_bytes: number;
        wal_size_bytes: number;
        exports_count: number;
        scan_jobs_count: number;
        resume_count: number;
        fact_count: number;
        last_llm_error: {
          section: string;
          model: string;
          status_code: number | null;
          reason: string;
          timestamp: string;
        } | null;
        access_token_enabled: boolean;
        allowed_scan_roots_count: number;
      };
    }>("/api/v1/system/maintenance", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  resetDemoData: () =>
    requestJson<{ reset: boolean; resume_id: string; title: string }>(
      "/api/v1/system/reset-demo",
      { method: "POST" }
    ),
};

export const api = {
  ...coreApi,
  ...careerApi,
  ...pilotApi,
};
