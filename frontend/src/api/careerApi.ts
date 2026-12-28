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
import type { ResumeDocument } from "../types/resume";
import { ApiError, authFetch, requestJson } from "./http";

export const careerApi = {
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
};
