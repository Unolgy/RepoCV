export type TemplateId =
  | "classic-blue"
  | "minimal-ats"
  | "academic-latex"
  | "modern-sidebar"
  | "fresh-teal"
  | "coral-timeline"
  | "sky-banner"
  | "slate-icon-bar"
  | "emerald-line"
  | "navy-classic-photo";

export type ModuleType =
  | "job_intent"
  | "summary"
  | "education"
  | "skills"
  | "experience"
  | "work"
  | "projects"
  | "campus"
  | "awards"
  | "certifications"
  | "hobbies"
  | "exam_info"
  | "custom";

export type TextAlign = "left" | "center" | "right" | "justify";
export type BulletsStyle = "disc" | "decimal" | "none";
export type FontFamilyStyle = "sans" | "serif" | "kaiti" | "mono_accent";
export type HeaderStyle = "template" | "bar" | "left_bar" | "underline" | "pill";
export type PhotoShape = "rect" | "rounded" | "circle";
export type HeaderLayout = "grid3" | "grid2" | "inline" | "custom";
export type HeaderAlign = "auto" | "left" | "center" | "right";
export type PhotoPosition = "right" | "left";
export type LayoutMode = "template" | "single" | "sidebar" | "banner_two_col" | "timeline_split";
export type ModuleColumn = "auto" | "left" | "right";
export type ModuleDisplayMode = "default" | "pills" | "grid2";
export type BulletMarker =
  | "auto"
  | "template"
  | "disc"
  | "circle"
  | "square"
  | "diamond"
  | "arrow"
  | "dash"
  | "number"
  | "paren_num"
  | "circled_num"
  | "alpha"
  | "none";

export interface ResumeLink {
  label: string;
  display: string;
  url: string;
}

export interface ResumeBasics {
  name: string;
  target_role: string;
  phone: string;
  email: string;
  location: string;
  status_line: string;
  gender?: string;
  age?: string;
  political_status?: string;
  tagline?: string;
  extra_fields?: ResumeLink[];
  links: ResumeLink[];
  meta_order?: string[];
  meta_widths?: Record<string, number>;
  photo_asset_id: string | null;
  fact_refs: string[];
}

export interface BulletItem {
  id: string;
  text: string;
  fact_refs: string[];
  has_unconfirmed: boolean;
  slop_warnings: string[];
  indent?: 0 | 1 | 2;
  marker?: BulletMarker;
}

export interface ResumeEntryItem {
  id: string;
  title: string;
  subtitle: string;
  role: string;
  date_range: string;
  school: string;
  tags: string[];
  major: string;
  degree: string;
  detail: string;
  category: string;
  skills_text: string;
  link_display: string;
  link_url: string;
  summary: string;
  tech_tags?: string[];
  bullets: BulletItem[];
  hidden?: boolean;
  page_break_before?: boolean;
  bullets_style?: BulletsStyle;
  text_align?: TextAlign;
  fact_refs: string[];
}

export interface ResumeModule {
  id: string;
  type: ModuleType;
  title: string;
  visible: boolean;
  order: number;
  content: string;
  text_align?: TextAlign;
  column?: ModuleColumn;
  display_mode?: ModuleDisplayMode;
  page_break_before?: boolean;
  fact_refs: string[];
  items: ResumeEntryItem[];
}

export interface StyleConfig {
  template_id: TemplateId;
  accent_color: string;
  font_size_pt: number;
  line_height: number;
  margin_top_mm: number;
  margin_bottom_mm: number;
  margin_x_mm: number;
  section_gap_px: number;
  entry_gap_px: number;
  show_photo: boolean;
  font_family?: FontFamilyStyle;
  header_style?: HeaderStyle;
  photo_shape?: PhotoShape;
  photo_scale?: number;
  header_layout?: HeaderLayout;
  header_align?: HeaderAlign;
  photo_position?: PhotoPosition;
  layout_mode?: LayoutMode;
  sidebar_width_pct?: number;
  bullet_level_markers?: BulletMarker[];
  show_page_numbers?: boolean;
}

export interface ResumeDocument {
  schema_version: string;
  basics: ResumeBasics;
  modules: ResumeModule[];
  style: StyleConfig;
}

export interface ResumeVersionSummary {
  id: string;
  title: string;
  slug: string;
  parent_version_id: string | null;
  target_role: string;
  target_pages: number;
  is_master: boolean;
  template_id: TemplateId;
  unconfirmed_count: number;
  anti_slop_score: number;
  created_at: string;
  updated_at: string;
}

export interface ResumeVersion {
  id: string;
  title: string;
  slug: string;
  parent_version_id: string | null;
  target_role: string;
  target_pages: number;
  is_master: boolean;
  template_id: TemplateId;
  style_config_json: StyleConfig;
  document_json: ResumeDocument;
  unconfirmed_count: number;
  anti_slop_score: number;
  created_at: string;
  updated_at: string;
}

export interface ResumeSnapshot {
  id: string;
  resume_id: string;
  label: string;
  template_id: TemplateId;
  created_at: string;
}

export interface ResumeImportPayload {
  title: string;
  target_role: string;
  target_pages: number;
  document: ResumeDocument;
  style?: StyleConfig;
}

export type LintCategory =
  | "unconfirmed"
  | "code_leak"
  | "inflated_metric"
  | "ai_buzzword"
  | "orphan_line"
  | "format_issue";

export type LintSeverity = "error" | "warning" | "info";

export interface LintIssue {
  category: LintCategory;
  severity: LintSeverity;
  module_id: string;
  entry_id: string;
  bullet_id: string;
  matched_text: string;
  message: string;
  suggestion: string;
}

export interface LintReport {
  score: number;
  unconfirmed_count: number;
  error_count: number;
  warning_count: number;
  info_count: number;
  issues: LintIssue[];
}

export interface L2TrimCandidate {
  module_id: string;
  entry_id: string;
  bullet_id: string;
  current_text: string;
  reason: string;
  char_count: number;
}

export interface SmartOnePagePlan {
  current_height_mm: number;
  target_height_mm: number;
  overflow_mm: number;
  fits_target: boolean;
  estimated_saved_mm: number;
  projected_height_mm: number;
  projected_fits: boolean;
  recommended_style: StyleConfig;
  adjustments: string[];
  l2_candidates: L2TrimCandidate[];
}
