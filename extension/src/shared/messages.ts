import type { ExtensionConfig } from "./storage";

export type ExtMessage =
  | { type: "GET_CONFIG" }
  | { type: "SET_CONFIG"; patch: Partial<ExtensionConfig> }
  | { type: "PAIR_EXTENSION"; backendUrl: string; workbenchUrl?: string; pilotToken: string }
  | {
      type: "API_REQUEST";
      method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
      path: string;
      body?: unknown;
    }
  | {
      type: "NOTIFY_ALERT";
      title: string;
      message: string;
      priority?: "normal" | "high";
      badgeText?: string;
      badgeColor?: string;
    };

export interface ApiProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export interface RawBossJobCard {
  external_job_id: string;
  company: string;
  company_intro?: string;
  title: string;
  city: string;
  salary_raw: string;
  hr_name: string;
  hr_title: string;
  hr_active_text: string;
  tags: string[];
  job_url: string;
  jd_text: string;
}

export interface EvaluatedJobCard {
  job_id: string;
  dedup_key: string;
  company: string;
  title: string;
  filter_status: "passed" | "filtered_out";
  filter_reason: string;
  tier: "S" | "A" | "B" | "skip";
  match_score: number;
  recommended_resume_id: string | null;
  recommended_resume_title: string;
  already_applied: boolean;
  should_inspect_detail: boolean;
}

export interface DiscoveredJobPayload {
  id: string;
  company: string;
  title: string;
  city: string;
  salary_raw: string;
  filter_status: "passed" | "filtered_out";
  filter_reason: string;
  tier: "S" | "A" | "B" | "skip";
  match_score: number;
  recommended_resume_id: string | null;
  recommended_resume_title: string;
  match_summary_json: {
    matched_keywords?: string[];
    missing_keywords?: string[];
    highlights?: string[];
    risks?: string[];
  };
  opener_draft: string;
  status: string;
}

export interface OpenerPayload {
  opener_text: string;
  bubbles: string[];
  used_resume_title: string;
  cited_sources: string[];
  should_auto_greet: boolean;
  auto_greet_block_reason: string;
  generation_mode?: "llm";
}

export interface IncomingReplyPayload {
  conversation: {
    id: string;
    company: string;
    job_title: string;
    hr_name: string;
    risk_level: "green" | "yellow" | "red";
    paused_for_human: boolean;
  };
  persona: "hr" | "tech_lead" | "headhunter";
  intent: string;
  risk_level: "green" | "yellow" | "red";
  risk_reason: string;
  auto_send_allowed: boolean;
  recommended_delay_sec: number;
  recommended_attachment_label: string;
  bubbles: string[];
  reply_options: Array<{ label: string; content: string; bubbles: string[] }>;
  cited_sources: string[];
  extracted_interview: { raw_time_hint?: string; meeting_tool?: string };
  generation_mode?: "llm" | "unconfigured" | "failed";
  ai_error?: string;
}

export interface PilotStatusPayload {
  connected: boolean;
  automation_level: "L1" | "L2" | "L3";
  llm_configured?: boolean;
  quota: {
    today_greeted: number;
    daily_limit: number;
    hour_greeted: number;
    hourly_limit: number;
    can_auto_greet: boolean;
    block_reason: string;
  };
  paused_conversation_count: number;
}
