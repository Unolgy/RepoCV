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
import { requestJson } from "./http";

export const pilotApi = {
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
  syncPilotJobApplication: (
    jobId: string,
    body: { opener_text?: string; action_type?: "greet_sent" | "greet_filled" | "greet_copied" } = {}
  ) =>
    requestJson<{ application_id: string; job: DiscoveredJob }>(
      `/api/v1/pilot/jobs/${jobId}/sync-application`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    ),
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
  replyPilotConversation: (
    convId: string,
    content: string,
    delivery_status: "manual_sent" | "auto_sent" = "manual_sent"
  ) =>
    requestJson<HrMessage>(`/api/v1/pilot/conversations/${convId}/reply`, {
      method: "POST",
      body: JSON.stringify({ content, delivery_status }),
    }),
  togglePilotConversationPause: (convId: string) =>
    requestJson<HrConversation>(`/api/v1/pilot/conversations/${convId}/toggle-pause`, {
      method: "POST",
    }),
};
