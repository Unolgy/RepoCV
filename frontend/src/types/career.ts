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

export interface CopilotChatMessage {
  role: "user" | "assistant";
  content: string;
  citations?: CopilotCitation[];
  patch?: CopilotPatchProposal;
  documentUpdate?: CopilotDocumentUpdate;
}
