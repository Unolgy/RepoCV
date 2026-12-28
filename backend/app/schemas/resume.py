"""Layer 2 多版本简历文档、样式配置、体检与智能一页 Pydantic 契约。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

TemplateId = Literal[
    "classic-blue",
    "minimal-ats",
    "academic-latex",
    "modern-sidebar",
    "fresh-teal",
    "coral-timeline",
    "sky-banner",
    "slate-icon-bar",
    "emerald-line",
    "navy-classic-photo",
]

ModuleType = Literal[
    "job_intent",
    "summary",
    "education",
    "skills",
    "experience",
    "work",
    "projects",
    "campus",
    "awards",
    "certifications",
    "hobbies",
    "exam_info",
    "custom",
]

TextAlign = Literal["left", "center", "right", "justify"]
BulletsStyle = Literal["disc", "decimal", "none"]
FontFamilyStyle = Literal["sans", "serif", "kaiti", "mono_accent"]
HeaderStyle = Literal["template", "bar", "left_bar", "underline", "pill"]
PhotoShape = Literal["rect", "rounded", "circle"]
HeaderLayout = Literal["grid3", "grid2", "inline", "custom"]
HeaderAlign = Literal["auto", "left", "center", "right"]
PhotoPosition = Literal["right", "left"]
LayoutMode = Literal["template", "single", "sidebar", "banner_two_col", "timeline_split"]
ModuleColumn = Literal["auto", "left", "right"]
ModuleDisplayMode = Literal["default", "pills", "grid2"]
BulletMarker = Literal[
    "auto",
    "template",
    "disc",
    "circle",
    "square",
    "diamond",
    "arrow",
    "dash",
    "number",
    "paren_num",
    "circled_num",
    "alpha",
    "none",
]


class ResumeLink(BaseModel):
    """顶部联系方式中的外链项。"""

    label: str = "链接"
    display: str
    url: str


class ResumeBasics(BaseModel):
    """简历顶部基础信息与求职定位。"""

    name: str = ""
    target_role: str = ""
    phone: str = ""
    email: str = ""
    location: str = ""
    status_line: str = ""
    gender: str = ""
    age: str = ""
    political_status: str = ""
    tagline: str = ""
    extra_fields: list[ResumeLink] = Field(default_factory=list)
    links: list[ResumeLink] = Field(default_factory=list)
    meta_order: list[str] = Field(default_factory=list)
    meta_widths: dict[str, int] = Field(default_factory=dict)
    photo_asset_id: str | None = None
    fact_refs: list[str] = Field(default_factory=list)


class BulletItem(BaseModel):
    """单条经历/项目要点，独立挂载证据引用与诊断标记。"""

    id: str
    text: str
    fact_refs: list[str] = Field(default_factory=list)
    has_unconfirmed: bool = False
    slop_warnings: list[str] = Field(default_factory=list)
    indent: int = Field(default=0, ge=0, le=2)
    marker: BulletMarker = "auto"


class ResumeEntryItem(BaseModel):
    """统一条目结构，兼容教育、技能、实习、项目、荣誉与自定义模块。"""

    id: str
    # 通用标题与时间
    title: str = ""
    subtitle: str = ""
    role: str = ""
    date_range: str = ""
    # 教育字段
    school: str = ""
    tags: list[str] = Field(default_factory=list)
    major: str = ""
    degree: str = ""
    detail: str = ""
    # 技能字段
    category: str = ""
    skills_text: str = ""
    # 经历与项目字段
    link_display: str = ""
    link_url: str = ""
    summary: str = ""
    tech_tags: list[str] = Field(default_factory=list)
    bullets: list[BulletItem] = Field(default_factory=list)
    # 显隐与排版控制
    hidden: bool = False
    page_break_before: bool = False
    bullets_style: BulletsStyle = "disc"
    text_align: TextAlign = "left"
    # 证据绑定
    fact_refs: list[str] = Field(default_factory=list)


class ResumeModule(BaseModel):
    """可拖拽排序与控制显隐的简历模块。"""

    id: str
    type: ModuleType
    title: str
    visible: bool = True
    order: int = 0
    content: str = ""
    text_align: TextAlign = "left"
    column: ModuleColumn = "auto"
    display_mode: ModuleDisplayMode = "default"
    page_break_before: bool = False
    fact_refs: list[str] = Field(default_factory=list)
    items: list[ResumeEntryItem] = Field(default_factory=list)


class StyleConfig(BaseModel):
    """与内容彻底解耦的 A4 视觉排版参数（严守字号 >= 8.2pt 底线）。"""

    template_id: TemplateId = "classic-blue"
    accent_color: str = Field(default="#0f6eb4", pattern=r"^#[0-9a-fA-F]{6}$")
    font_size_pt: float = Field(default=9.4, ge=8.2, le=12.0)
    line_height: float = Field(default=1.42, ge=1.18, le=1.8)
    margin_top_mm: float = Field(default=11.5, ge=7.5, le=24.0)
    margin_bottom_mm: float = Field(default=10.5, ge=7.5, le=24.0)
    margin_x_mm: float = Field(default=13.5, ge=9.0, le=24.0)
    section_gap_px: float = Field(default=9.0, ge=4.0, le=24.0)
    entry_gap_px: float = Field(default=7.0, ge=3.0, le=20.0)
    show_photo: bool = False
    font_family: FontFamilyStyle = "sans"
    header_style: HeaderStyle = "template"
    photo_shape: PhotoShape = "rect"
    photo_scale: float = Field(default=1.0, ge=0.6, le=1.6)
    header_layout: HeaderLayout = "grid3"
    header_align: HeaderAlign = "auto"
    photo_position: PhotoPosition = "right"
    layout_mode: LayoutMode = "template"
    sidebar_width_pct: int = Field(default=32, ge=24, le=42)
    bullet_level_markers: list[str] = Field(
        default_factory=lambda: ["template", "circle", "paren_num"]
    )
    show_page_numbers: bool = False


class ResumeDocument(BaseModel):
    """标准 Resume JSON Schema（v1.0）。"""

    schema_version: str = "1.0"
    basics: ResumeBasics = Field(default_factory=ResumeBasics)
    modules: list[ResumeModule] = Field(default_factory=list)
    style: StyleConfig = Field(default_factory=StyleConfig)


class ResumeVersionSummary(BaseModel):
    """多版本列表轻量摘要。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    slug: str
    parent_version_id: str | None = None
    target_role: str
    target_pages: int
    is_master: bool
    template_id: str
    unconfirmed_count: int
    anti_slop_score: int
    created_at: datetime
    updated_at: datetime


class ResumeVersionCreate(BaseModel):
    """新建简历版本请求。"""

    title: str = Field(min_length=1, max_length=160)
    target_role: str = ""
    target_pages: int = Field(default=1, ge=1, le=3)
    is_master: bool = False
    template_id: TemplateId = "classic-blue"
    style_config_json: StyleConfig | None = None
    document_json: ResumeDocument | None = None
    use_sample: bool = False
    fact_ids: list[str] = Field(default_factory=list)


class ResumeVersionUpdate(BaseModel):
    """保存简历版本内容与样式请求。"""

    title: str | None = Field(default=None, min_length=1, max_length=160)
    target_role: str | None = None
    target_pages: int | None = Field(default=None, ge=1, le=3)
    is_master: bool | None = None
    template_id: TemplateId | None = None
    style_config_json: StyleConfig | None = None
    document_json: ResumeDocument | None = None


class ResumeVersionRead(BaseModel):
    """简历版本完整详情响应。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    slug: str
    parent_version_id: str | None = None
    target_role: str
    target_pages: int
    is_master: bool
    template_id: str
    style_config_json: StyleConfig
    document_json: ResumeDocument
    unconfirmed_count: int
    anti_slop_score: int
    created_at: datetime
    updated_at: datetime


class ResumeForkRequest(BaseModel):
    """基于现有版本派生定制版请求。"""

    title: str = Field(min_length=1, max_length=160)
    target_role: str | None = None
    target_pages: int | None = Field(default=None, ge=1, le=3)
    template_id: TemplateId | None = None


class ResumeSnapshotCreate(BaseModel):
    """创建持久化历史快照请求。"""

    label: str = Field(default="手动快照", min_length=1, max_length=120)


class ResumeSnapshotRead(BaseModel):
    """持久化历史快照响应。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    resume_id: str
    label: str
    template_id: str
    created_at: datetime


class ResumeImportPayload(BaseModel):
    """JSON 备份导入格式。"""

    title: str = Field(min_length=1, max_length=160)
    target_role: str = ""
    target_pages: int = Field(default=1, ge=1, le=3)
    document: ResumeDocument
    style: StyleConfig | None = None


LintCategory = Literal[
    "unconfirmed",
    "code_leak",
    "inflated_metric",
    "ai_buzzword",
    "orphan_line",
    "format_issue",
]
LintSeverity = Literal["error", "warning", "info"]


class LintIssue(BaseModel):
    """单条防幻觉或去 AI 味检查问题。"""

    category: LintCategory
    severity: LintSeverity
    module_id: str = ""
    entry_id: str = ""
    bullet_id: str = ""
    matched_text: str
    message: str
    suggestion: str = ""


class LintReport(BaseModel):
    """整份简历的防幻觉与去 AI 味诊断报告。"""

    score: int = Field(ge=0, le=100)
    unconfirmed_count: int
    error_count: int
    warning_count: int
    info_count: int
    issues: list[LintIssue] = Field(default_factory=list)


class SmartOnePageRequest(BaseModel):
    """请求 L1 无损收敛与 L2 压行建议。"""

    content_height_mm: float = Field(gt=0)
    target_pages: int = Field(default=1, ge=1, le=2)
    style: StyleConfig | None = None


class L2TrimCandidate(BaseModel):
    """L2 智能压行候选条目提示。"""

    module_id: str
    entry_id: str
    bullet_id: str
    current_text: str
    reason: str
    char_count: int


class SmartOnePagePlan(BaseModel):
    """两级智能一页建议方案。"""

    current_height_mm: float
    target_height_mm: float
    overflow_mm: float
    fits_target: bool
    estimated_saved_mm: float
    projected_height_mm: float
    projected_fits: bool
    recommended_style: StyleConfig
    adjustments: list[str] = Field(default_factory=list)
    l2_candidates: list[L2TrimCandidate] = Field(default_factory=list)
