export type FactType =
  | "profile"
  | "education"
  | "experience"
  | "project"
  | "skill"
  | "award"
  | "certification"
  | "metric"
  | "id_photo";

export type SourceType =
  | "git_repo"
  | "pdf_resume"
  | "docx_resume"
  | "cert_image"
  | "transcript_image"
  | "project_screenshot"
  | "id_photo"
  | "manual";

export type VerificationStatus = "verified" | "pending" | "ignored";

export interface FactItem {
  id: string;
  fact_type: FactType;
  canonical_key: string;
  title: string;
  content_json: Record<string, unknown>;
  source_type: SourceType;
  source_ref: string;
  source_excerpt: string;
  confidence: number;
  verification_status: VerificationStatus;
  has_unconfirmed_metrics: boolean;
  conflict_group_id: string | null;
  asset_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface FactItemCreate {
  fact_type: FactType;
  canonical_key?: string;
  title: string;
  content_json?: Record<string, unknown>;
  source_type?: SourceType;
  source_ref?: string;
  source_excerpt?: string;
  confidence?: number;
  verification_status?: VerificationStatus;
  has_unconfirmed_metrics?: boolean;
}

export interface ConflictCandidateView {
  fact_id: string;
  title: string;
  value: string;
  source_type: SourceType;
  source_ref: string;
  source_excerpt: string;
  confidence: number;
  verification_status: VerificationStatus;
}

export interface FactConflict {
  id: string;
  canonical_key: string;
  field_name: string;
  candidate_fact_ids_json: string[];
  diff_summary_json: Array<Record<string, unknown>>;
  status: "open" | "resolved";
  resolved_fact_id: string | null;
  created_at: string;
  resolved_at: string | null;
  candidates: ConflictCandidateView[];
}

export interface PhotoUploadResponse {
  asset_id: string;
  fact_id: string;
  original_url: string;
  cropped_url: string;
  width: number;
  height: number;
}
