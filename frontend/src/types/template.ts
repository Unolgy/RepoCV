import type { StyleConfig, TemplateId } from "./resume";

export interface TemplateMeta {
  id: TemplateId;
  name: string;
  tagline: string;
  ats_friendly: boolean;
  supports_photo: boolean;
  layout: "single" | "sidebar";
  default_accent: string;
  palette: string[];
  default_style: StyleConfig;
}

export interface PdfVerifyPageDetail {
  page: number;
  width_mm: number;
  height_mm: number;
  text_chars: number;
  link_count: number;
}

export interface PdfVerifyReport {
  ok: boolean;
  engine: string;
  file_name: string;
  file_size_bytes: number;
  pages: number;
  total_text_chars: number;
  total_links: number;
  page_details: PdfVerifyPageDetail[];
  warnings: string[];
}

export interface PdfExportResponse {
  download_url: string;
  preview_urls?: string[];
  verify: PdfVerifyReport;
  unconfirmed_override: boolean;
}

export interface TemplateRecognizeResponse {
  matched_template_id: TemplateId;
  matched_template_name: string;
  extracted_accent_color: string;
  style_config: StyleConfig;
  detected_features: string[];
  used_vlm: boolean;
  cached?: boolean;
  preview_summary: string;
}

export interface CustomSavedTemplate {
  id: string;
  name: string;
  style_config: StyleConfig;
  created_at: string;
}
