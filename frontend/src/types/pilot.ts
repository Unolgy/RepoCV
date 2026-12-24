export type AutomationLevel = "L1" | "L2" | "L3";
export type JobTier = "S" | "A" | "B" | "skip";
export type HrPersona = "hr" | "tech_lead" | "headhunter";
export type RiskLevel = "green" | "yellow" | "red";

export interface JobPreference {
  id: string;
  automation_level: AutomationLevel;
  auto_greet_min_score: number;
  yellow_auto_send_sec: number;
  target_roles_json: string[];
  target_cities_json: string[];
  salary_min_k: number;
  exclude_keywords_json: string[];
  exclude_companies_json: string[];
  min_hr_active_days: number;
  availability_text: string;
  salary_expectation_text: string;
  daily_greet_limit: number;
  hourly_greet_limit: number;
  active_hours_start: number;
  active_hours_end: number;
  default_resume_id: string | null;
  boss_attachment_map_json: Record<string, string>;
  updated_at?: string | null;
}

export interface PilotQuotaStatus {
  today_greeted: number;
  daily_limit: number;
  hour_greeted: number;
  hourly_limit: number;
  within_active_hours: boolean;
  can_auto_greet: boolean;
  block_reason: string;
}

export interface PilotStatusResponse {
  connected: boolean;
  platform: string;
  automation_level: AutomationLevel;
  quota: PilotQuotaStatus;
  resume_count: number;
  pitch_count: number;
  discovered_job_count: number;
  paused_conversation_count: number;
  llm_configured?: boolean;
  llm_model?: string;
}

export interface ProjectPitchCard {
  id: string;
  project_name: string;
  repo_full_name: string;
  role: string;
  tech_keywords_json: string[];
  metrics_json: string[];
  pitch_15s: string;
  pitch_60s: string;
  deep_dive: string;
  honest_boundary: string;
  source_fact_ids_json: string[];
  verified_by_user: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface DiscoveredJob {
  id: string;
  platform: string;
  source_channel: string;
  external_job_id: string;
  dedup_key: string;
  company: string;
  company_intro?: string;
  title: string;
  city: string;
  salary_raw: string;
  salary_min_k: number | null;
  salary_max_k: number | null;
  hr_name: string;
  hr_title: string;
  hr_active_text: string;
  job_url: string;
  jd_text: string;
  filter_status: "passed" | "filtered_out";
  filter_reason: string;
  tier: JobTier;
  match_score: number;
  recommended_resume_id: string | null;
  recommended_resume_title: string;
  match_summary_json: {
    stage?: string;
    matched_keywords?: string[];
    missing_keywords?: string[];
    highlights?: string[];
    risks?: string[];
  };
  opener_draft: string;
  application_id: string | null;
  status: "new" | "queued" | "greeted" | "ignored";
  created_at?: string | null;
  updated_at?: string | null;
}

export interface DiscoveredJobListResponse {
  total: number;
  counts_by_tier: Record<string, number>;
  items: DiscoveredJob[];
}

export interface GenerateOpenerResponse {
  opener_text: string;
  bubbles: string[];
  used_resume_id: string | null;
  used_resume_title: string;
  cited_sources: string[];
  slop_warnings: string[];
  should_auto_greet: boolean;
  auto_greet_block_reason: string;
  generation_mode?: "llm";
  cached: boolean;
}

export interface ReplyOption {
  label: string;
  content: string;
  bubbles: string[];
  style: "concise" | "project" | "polite" | "boundary";
}

export interface HrMessage {
  id: string;
  conversation_id: string;
  sender: "hr" | "me" | "ai_draft";
  content: string;
  intent: string;
  risk_level: RiskLevel;
  cited_sources_json: string[];
  delivery_status: "received" | "draft" | "auto_sent" | "manual_sent" | "blocked";
  created_at?: string | null;
}

export interface HrConversation {
  id: string;
  platform: string;
  source_channel: string;
  external_chat_id: string;
  discovered_job_id: string | null;
  company: string;
  company_intro?: string;
  job_title: string;
  jd_text?: string;
  hr_name: string;
  hr_title: string;
  hr_persona: HrPersona;
  state: string;
  risk_level: RiskLevel;
  risk_reason: string;
  paused_for_human: boolean;
  resume_id_sent: string | null;
  extracted_interview_json: {
    raw_time_hint?: string;
    meeting_tool?: string;
    summary?: string;
  };
  unread_count: number;
  last_message_at?: string | null;
}

export interface HrConversationDetail {
  conversation: HrConversation;
  messages: HrMessage[];
}

export interface IncomingHrMessageResponse {
  conversation: HrConversation;
  hr_message: HrMessage;
  persona: HrPersona;
  intent: string;
  risk_level: RiskLevel;
  risk_reason: string;
  auto_send_allowed: boolean;
  recommended_delay_sec: number;
  recommended_attachment_label: string;
  bubbles: string[];
  reply_options: ReplyOption[];
  cited_sources: string[];
  ungrounded_terms: string[];
  extracted_interview: {
    raw_time_hint?: string;
    meeting_tool?: string;
    summary?: string;
  };
  generation_mode?: "llm" | "unconfigured" | "failed";
  ai_error?: string;
}
