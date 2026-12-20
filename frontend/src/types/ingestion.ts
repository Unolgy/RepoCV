export type GitProvider = "github" | "gitee" | "local";
export type GitRepoTier = "S" | "A" | "skip";

export interface GitRepo {
  id: string;
  provider: GitProvider;
  full_name: string;
  local_path: string | null;
  remote_url: string;
  is_private: boolean;
  is_fork: boolean;
  is_empty: boolean;
  default_branch: string;
  last_commit_sha: string;
  languages_json: Record<string, number>;
  loc_estimate: number;
  readme_excerpt: string;
  tier: GitRepoTier;
  tier_reason: string;
  selected_for_deep_read: boolean;
  deep_read_status: string;
  evidence_json: Record<string, unknown>;
  token_budget_used: number;
  last_scanned_at: string | null;
}

export type AssetCategory =
  | "pdf_text"
  | "pdf_scanned"
  | "docx"
  | "markdown"
  | "id_photo"
  | "certificate"
  | "transcript"
  | "project_screenshot"
  | "other";

export interface IngestedAsset {
  id: string;
  file_path: string;
  file_name: string;
  sha256: string;
  mime_type: string;
  file_size: number;
  asset_category: AssetCategory;
  parse_status: string;
  extracted_text: string;
  vlm_json: Record<string, unknown>;
  linked_project_fact_id: string | null;
  preview_url: string;
  cropped_url: string | null;
  scanned_at: string;
}

export interface ScanJobEvent {
  event: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface ScanJob {
  id: string;
  job_type: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  progress_current: number;
  progress_total: number;
  events: ScanJobEvent[];
  created_at: string;
  finished_at: string | null;
}

export interface ConnectionTestResponse {
  section: string;
  ok: boolean;
  message: string;
  latency_ms: number;
}
