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
  ApplicationListResponse,
  BulletRewriteMode,
  BulletRewriteResponse,
  CopilotCitation,
  CopilotDocumentUpdate,
  CopilotEditOp,
  CopilotPatchProposal,
  HrOpenerResponse,
  InterviewPrepResponse,
  JdMatchReport,
  JobApplication,
  JobApplicationCreatePayload,
  JobApplicationUpdatePayload,
  L2TrimDiffResponse,
  MockInterviewSession,
  MockInterviewStartPayload,
  TailorResumeResponse,
} from "../types/career";
import type {
  ConnectionTestResponse,
  GitProvider,
  GitRepo,
  IngestedAsset,
  ScanJob,
  ScanJobEvent,
} from "../types/ingestion";
import type { MaskedSettingsResponse, ModelDetectResponse } from "../types/settings";
import { emitAuthRequired, getAccessToken, withAccessTokenUrl } from "./auth";
import type {
  CustomSavedTemplate,
  PdfExportResponse,
  TemplateMeta,
  TemplateRecognizeResponse,
} from "../types/template";
import type {
  DiscoveredJob,
  DiscoveredJobListResponse,
  GenerateOpenerResponse,
  HrConversation,
  HrConversationDetail,
  HrMessage,
  IncomingHrMessageResponse,
  JobPreference,
  PilotStatusResponse,
  ProjectPitchCard,
} from "../types/pilot";

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const token = getAccessToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("X-RepoCV-Access-Token") && !headers.has("Authorization")) {
    headers.set("X-RepoCV-Access-Token", token);
  }
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && url.startsWith("/api/v1/")) {
    emitAuthRequired();
  }
  return res;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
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
    opts?: { privacyMask?: boolean; maskIdentity?: boolean; downloadName?: string; includePreviews?: boolean }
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

  // 求职闭环：JD 匹配 / ATS 评分 / 定向派生 / 开场白 / 面试题库
  jdMatch: (resumeId: string, body: { jd_text: string; target_role?: string }) =>
    requestJson<JdMatchReport>(`/api/v1/career/resumes/${resumeId}/jd-match`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  tailorResume: (
    resumeId: string,
    body: {
      jd_text: string;
      target_role?: string;
      target_pages: number;
      title?: string;
      create_new_version?: boolean;
    }
  ) =>
    requestJson<TailorResumeResponse>(`/api/v1/career/resumes/${resumeId}/tailor`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  generateHrOpener: (
    resumeId: string,
    body: { jd_text?: string; company_style: "startup" | "bigtech"; channel: "boss" | "wechat" }
  ) =>
    requestJson<HrOpenerResponse>(`/api/v1/career/resumes/${resumeId}/hr-opener`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  generateInterviewPrep: (resumeId: string, body: { project_titles?: string[] } = {}) =>
    requestJson<InterviewPrepResponse>(`/api/v1/career/resumes/${resumeId}/interview-prep`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // 简历助手：行内要点改写 / L2 压行 Diff / POST SSE 流式对话
  rewriteBullet: (body: {
    text: string;
    mode: BulletRewriteMode;
    context_title?: string;
    jd_hint?: string;
  }) =>
    requestJson<BulletRewriteResponse>("/api/v1/copilot/rewrite-bullet", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getL2TrimDiffs: (resumeId: string) =>
    requestJson<L2TrimDiffResponse>(`/api/v1/copilot/resumes/${resumeId}/l2-trim-diffs`, {
      method: "POST",
    }),
  streamCopilotChat: async (
    body: {
      resume_id: string;
      message: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
    },
    handlers: {
      onCitations?: (citations: CopilotCitation[]) => void;
      onToken?: (delta: string) => void;
      onPatch?: (patch: CopilotPatchProposal) => void;
      onPatchBatch?: (ops: CopilotEditOp[]) => void;
      onDocumentUpdated?: (payload: CopilotDocumentUpdate & { document_json: ResumeDocument }) => void;
      onDone?: () => void;
    },
    opts?: { signal?: AbortSignal }
  ): Promise<void> => {
    const res = await authFetch("/api/v1/copilot/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: opts?.signal,
    });
    if (!res.ok || !res.body) {
      throw new ApiError(res.status, `AI 助手连接失败 (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const dispatchBlock = (block: string) => {
      let eventType = "message";
      let dataLine = "";
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) eventType = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
      }
      if (!dataLine) return;
      try {
        const payload = JSON.parse(dataLine) as Record<string, unknown>;
        if (eventType === "evidence_citation" && Array.isArray(payload.citations)) {
          handlers.onCitations?.(payload.citations as CopilotCitation[]);
        } else if (eventType === "token" && typeof payload.delta === "string") {
          handlers.onToken?.(payload.delta);
        } else if (eventType === "patch_proposal") {
          handlers.onPatch?.(payload as unknown as CopilotPatchProposal);
        } else if (eventType === "patch_batch" && Array.isArray(payload.ops)) {
          handlers.onPatchBatch?.(payload.ops as CopilotEditOp[]);
        } else if (eventType === "document_updated") {
          handlers.onDocumentUpdated?.(
            payload as unknown as CopilotDocumentUpdate & { document_json: ResumeDocument }
          );
        } else if (eventType === "done") {
          handlers.onDone?.();
        }
      } catch {
        // ignore malformed frame
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() || "";
      for (const block of parts) {
        dispatchBlock(block);
      }
    }
    if (buffer.trim()) {
      dispatchBlock(buffer);
    }
  },

  // 投递追踪看板
  listApplications: (params?: { status?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== "all") qs.set("status", params.status);
    if (params?.q?.trim()) qs.set("q", params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return requestJson<ApplicationListResponse>(`/api/v1/applications${suffix}`);
  },
  createApplication: (body: JobApplicationCreatePayload) =>
    requestJson<JobApplication>("/api/v1/applications", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateApplication: (id: string, body: JobApplicationUpdatePayload) =>
    requestJson<JobApplication>(`/api/v1/applications/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteApplication: (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/v1/applications/${id}`, {
      method: "DELETE",
    }),

  // AI 互动模拟面试官
  startMockInterview: (resumeId: string, body: MockInterviewStartPayload) =>
    requestJson<MockInterviewSession>(`/api/v1/career/resumes/${resumeId}/mock-interview/start`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listMockInterviews: (resumeId?: string) => {
    const suffix = resumeId ? `?resume_id=${encodeURIComponent(resumeId)}` : "";
    return requestJson<MockInterviewSession[]>(`/api/v1/career/mock-interview${suffix}`);
  },
  getMockInterview: (sessionId: string) =>
    requestJson<MockInterviewSession>(`/api/v1/career/mock-interview/${sessionId}`),
  answerMockInterview: (sessionId: string, answer: string) =>
    requestJson<MockInterviewSession>(`/api/v1/career/mock-interview/${sessionId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer }),
    }),
  finishMockInterview: (sessionId: string) =>
    requestJson<MockInterviewSession>(`/api/v1/career/mock-interview/${sessionId}/finish`, {
      method: "POST",
    }),
  deleteMockInterview: (sessionId: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/v1/career/mock-interview/${sessionId}`, {
      method: "DELETE",
    }),

  // Boss 直聘自动求职助手
  getPilotStatus: (platform = "boss") =>
    requestJson<PilotStatusResponse>(`/api/v1/pilot/status?platform=${encodeURIComponent(platform)}`),
  getPilotToken: () => requestJson<{ token: string }>("/api/v1/pilot/token"),
  rotatePilotToken: () =>
    requestJson<{ token: string }>("/api/v1/pilot/token/rotate", { method: "POST" }),
  getPilotPreferences: () => requestJson<JobPreference>("/api/v1/pilot/preferences"),
  updatePilotPreferences: (body: Partial<JobPreference>) =>
    requestJson<JobPreference>("/api/v1/pilot/preferences", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  listPilotPitches: () => requestJson<ProjectPitchCard[]>("/api/v1/pilot/pitches"),
  generatePilotPitches: (body: { resume_id?: string; use_llm?: boolean; force_refresh?: boolean } = {}) =>
    requestJson<ProjectPitchCard[]>("/api/v1/pilot/pitches/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updatePilotPitch: (id: string, body: Partial<ProjectPitchCard>) =>
    requestJson<ProjectPitchCard>(`/api/v1/pilot/pitches/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deletePilotPitch: (id: string) =>
    requestJson<void>(`/api/v1/pilot/pitches/${id}`, { method: "DELETE" }),
  listPilotJobs: (tier = "all") =>
    requestJson<DiscoveredJobListResponse>(`/api/v1/pilot/jobs?tier=${encodeURIComponent(tier)}`),
  analyzePilotJob: (body: {
    company: string;
    company_intro?: string;
    title: string;
    city?: string;
    salary_raw?: string;
    hr_name?: string;
    hr_title?: string;
    hr_active_text?: string;
    jd_text: string;
    job_url?: string;
    source_channel?: "web" | "android" | "manual";
  }) =>
    requestJson<DiscoveredJob>("/api/v1/pilot/jobs/analyze", {
      method: "POST",
      body: JSON.stringify({ platform: "boss", ...body }),
    }),
  generatePilotOpener: (
    jobId: string,
    body: { tone?: "pragmatic" | "bigtech"; ask_company_question?: boolean; use_llm?: boolean } = {}
  ) =>
    requestJson<GenerateOpenerResponse>(`/api/v1/pilot/jobs/${jobId}/opener`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  syncPilotJobApplication: (jobId: string, body: { opener_text?: string; action_type?: "greet_sent" | "greet_filled" | "greet_copied" } = {}) =>
    requestJson<{ application_id: string; job: DiscoveredJob }>(`/api/v1/pilot/jobs/${jobId}/sync-application`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listPilotConversations: () => requestJson<HrConversation[]>("/api/v1/pilot/conversations"),
  getPilotConversation: (convId: string) =>
    requestJson<HrConversationDetail>(`/api/v1/pilot/conversations/${convId}`),
  sendIncomingHrMessage: (body: {
    conversation_id?: string;
    company?: string;
    company_intro?: string;
    job_title?: string;
    hr_name?: string;
    hr_title?: string;
    jd_text?: string;
    message_text: string;
    use_llm?: boolean;
  }) =>
    requestJson<IncomingHrMessageResponse>("/api/v1/pilot/conversations/incoming", {
      method: "POST",
      body: JSON.stringify({ platform: "boss", source_channel: "manual", ...body }),
    }),
  replyPilotConversation: (convId: string, content: string, delivery_status: "manual_sent" | "auto_sent" = "manual_sent") =>
    requestJson<HrMessage>(`/api/v1/pilot/conversations/${convId}/reply`, {
      method: "POST",
      body: JSON.stringify({ content, delivery_status }),
    }),
  togglePilotConversationPause: (convId: string) =>
    requestJson<HrConversation>(`/api/v1/pilot/conversations/${convId}/toggle-pause`, {
      method: "POST",
    }),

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
