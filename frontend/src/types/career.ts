export interface AtsDimensionScore {
  keyword_coverage: number;
  quantification_ratio: number;
  layout_norm: number;
  role_relevance: number;
  overall: number;
}

export interface RecommendedProjectRank {
  fact_id: string;
  title: string;
  relevance_score: number;
  matched_keywords: string[];
  reason: string;
  source_ref: string;
}

export interface JdMatchReport {
  overall_score: number;
  dimensions: AtsDimensionScore;
  matched_keywords: string[];
  missing_keywords: string[];
  top_projects: RecommendedProjectRank[];
  suggestions: string[];
  artifact_id: string;
}

export interface TailorResumeResponse {
  resume_id: string;
  title: string;
  target_pages: number;
  jd_match: JdMatchReport;
  reordered_projects: string[];
  summary_note: string;
}

export interface HrOpenerResponse {
  opener_text: string;
  char_count: number;
  company_style: string;
  channel: string;
  self_intro_backup: string;
  artifact_id: string;
}

export interface InterviewQuestion {
  question: string;
  category: string;
  why_asked: string;
  answer_framework: string;
  repo_evidence_ref: string;
}

export interface ProjectInterviewGroup {
  project_title: string;
  repo_source_ref: string;
  questions: InterviewQuestion[];
}

export interface InterviewPrepResponse {
  groups: ProjectInterviewGroup[];
  artifact_id: string;
}

export type BulletRewriteMode = "polish" | "compress" | "stronger_verb" | "star";

export interface BulletRewriteResponse {
  original_text: string;
  rewritten_text: string;
  mode: BulletRewriteMode;
  slop_fixed_count: number;
  slop_notes: string[];
  has_unconfirmed: boolean;
}

export interface L2TrimDiffItem {
  module_id: string;
  entry_id: string;
  bullet_id: string;
  original_text: string;
  suggested_text: string;
  chars_saved: number;
  reason: string;
}

export interface L2TrimDiffResponse {
  diffs: L2TrimDiffItem[];
}

export interface CopilotCitation {
  fact_id: string;
  title: string;
  source_type: string;
  source_ref: string;
}

export interface CopilotPatchProposal {
  id: string;
  module_id: string;
  entry_id: string;
  bullet_id: string;
  original_text: string;
  suggested_text: string;
  reason: string;
}

export interface CopilotDocumentUpdate {
  added_title: string;
  bullet_count: number;
  repo_name: string;
  synthesis_mode: string;
  action: "inserted" | "updated";
}

export interface CopilotEditOp {
  id: string;
  op:
    | "update_bullet"
    | "add_bullet"
    | "update_basics"
    | "update_module_content"
    | "update_entry_summary";
  field?: "target_role" | "status_line" | "tagline";
  module_id?: string;
  entry_id?: string;
  bullet_id?: string;
  label: string;
  original_text: string;
  suggested_text: string;
  reason: string;
}

export interface CopilotChatMessage {
  role: "user" | "assistant";
  content: string;
  citations?: CopilotCitation[];
  patch?: CopilotPatchProposal;
  patchBatch?: CopilotEditOp[];
  documentUpdate?: CopilotDocumentUpdate;
}

export type ApplicationStatus =
  | "wishlist"
  | "applied"
  | "oa"
  | "interview_1"
  | "interview_2"
  | "hr"
  | "offer"
  | "rejected";

export interface JobApplication {
  id: string;
  company: string;
  role: string;
  city: string;
  salary_range: string;
  job_url: string;
  jd_text: string;
  resume_id: string | null;
  resume_title_snapshot: string;
  match_score: number | null;
  status: ApplicationStatus;
  next_interview_at: string;
  notes: string;
  applied_at: string;
  created_at: string;
  updated_at: string;
}

export interface JobApplicationCreatePayload {
  company: string;
  role: string;
  city?: string;
  salary_range?: string;
  job_url?: string;
  jd_text?: string;
  resume_id?: string | null;
  status?: ApplicationStatus;
  next_interview_at?: string;
  notes?: string;
}

export interface JobApplicationUpdatePayload {
  company?: string;
  role?: string;
  city?: string;
  salary_range?: string;
  job_url?: string;
  jd_text?: string;
  resume_id?: string | null;
  status?: ApplicationStatus;
  next_interview_at?: string;
  notes?: string;
  match_score?: number | null;
}

export interface ApplicationStats {
  total: number;
  by_status: Record<string, number>;
  interview_rate: number;
  offer_count: number;
  avg_match_score: number | null;
}

export interface ApplicationListResponse {
  items: JobApplication[];
  stats: ApplicationStats;
}

export interface MockAnswerEvaluation {
  tech_depth: number;
  structure: number;
  evidence_match: number;
  overall: number;
  strengths: string[];
  gaps: string[];
  improved_answer: string;
  follow_up_hint: string;
}

export interface MockInterviewMessage {
  id: string;
  role: "interviewer" | "candidate";
  round: number;
  question_type: string;
  content: string;
  evaluation: MockAnswerEvaluation | null;
  created_at: string;
}

export interface MockInterviewReport {
  overall_score: number;
  avg_tech_depth: number;
  avg_structure: number;
  avg_evidence_match: number;
  answered_rounds: number;
  verdict: string;
  top_strengths: string[];
  priority_fixes: string[];
  recommended_drills: string[];
}

export interface MockInterviewSession {
  id: string;
  resume_id: string;
  company: string;
  target_role: string;
  jd_text: string;
  difficulty: "normal" | "hard";
  status: "in_progress" | "completed";
  current_round: number;
  max_rounds: number;
  messages: MockInterviewMessage[];
  report: MockInterviewReport | null;
  created_at: string;
  updated_at: string;
}

export interface MockInterviewStartPayload {
  company?: string;
  target_role?: string;
  jd_text?: string;
  difficulty?: "normal" | "hard";
  max_rounds?: number;
}
