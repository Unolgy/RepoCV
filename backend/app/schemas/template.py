"""模板清单与矢量 PDF 验页报告 Pydantic 契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.resume import StyleConfig, TemplateId


class TemplateMeta(BaseModel):
    """单个 A4 模板元信息。"""

    id: TemplateId
    name: str
    tagline: str
    ats_friendly: bool
    supports_photo: bool
    layout: Literal["single", "sidebar"]
    default_accent: str
    palette: list[str] = Field(default_factory=list)
    default_style: StyleConfig


class PdfVerifyPageDetail(BaseModel):
    """单页 PyMuPDF 验页明细。"""

    page: int
    width_mm: float
    height_mm: float
    text_chars: int
    link_count: int = 0


class PdfVerifyReport(BaseModel):
    """矢量 PDF 自动质量验收报告。"""

    ok: bool
    engine: str
    file_name: str
    file_size_bytes: int
    pages: int
    total_text_chars: int
    total_links: int
    page_details: list[PdfVerifyPageDetail] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class PdfExportResponse(BaseModel):
    """PDF 导出并附带验页结果响应。"""

    download_url: str
    preview_urls: list[str] = Field(default_factory=list)
    verify: PdfVerifyReport
    unconfirmed_override: bool = False


class TemplateRecognizeResponse(BaseModel):
    """上传 PDF/图片自动识别模板样式结果。"""

    matched_template_id: TemplateId
    matched_template_name: str
    extracted_accent_color: str
    style_config: StyleConfig
    detected_features: list[str] = Field(default_factory=list)
    used_vlm: bool = False
    cached: bool = False
    preview_summary: str = ""


class CustomTemplateCreate(BaseModel):
    """保存自定义识别模板请求。"""

    name: str = Field(min_length=1, max_length=160)
    style_config: StyleConfig


class CustomTemplateRead(BaseModel):
    """自定义模板返回对象。"""

    id: str
    name: str
    style_config: StyleConfig
    created_at: datetime
