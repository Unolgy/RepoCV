import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ResumeRenderer } from "../engine/ResumeRenderer";
import type { ResumeDocument } from "../types/resume";

const buildSampleDoc = (layoutMode: ResumeDocument["style"]["layout_mode"]): ResumeDocument => ({
  schema_version: "1.0",
  basics: {
    name: "林测试",
    target_role: "全栈开发",
    phone: "13800001111",
    email: "lin@example.com",
    location: "上海",
    status_line: "2026 届",
    links: [],
    photo_asset_id: null,
    fact_refs: [],
  },
  modules: [
    {
      id: "m_skills",
      type: "skills",
      title: "专业技能",
      visible: true,
      order: 0,
      content: "",
      display_mode: "pills",
      fact_refs: [],
      items: [
        {
          id: "sk1",
          title: "",
          subtitle: "",
          role: "",
          date_range: "",
          school: "",
          tags: [],
          major: "",
          degree: "",
          detail: "",
          category: "后端",
          skills_text: "Python、FastAPI、Redis",
          link_display: "",
          link_url: "",
          summary: "",
          bullets: [],
          fact_refs: [],
        },
      ],
    },
    {
      id: "m_proj",
      type: "projects",
      title: "核心项目",
      visible: true,
      order: 1,
      content: "",
      column: "right",
      fact_refs: [],
      items: [
        {
          id: "p1",
          title: "链路追踪",
          subtitle: "",
          role: "主创",
          date_range: "2025.01 - 2025.05",
          school: "",
          tags: [],
          major: "",
          degree: "",
          detail: "",
          category: "",
          skills_text: "",
          link_display: "",
          link_url: "",
          summary: "",
          tech_tags: ["Go", "ClickHouse"],
          bullets: [
            { id: "b0", text: "一级要点", indent: 0, fact_refs: [], has_unconfirmed: false, slop_warnings: [] },
            { id: "b1", text: "二级子要点", indent: 1, fact_refs: [], has_unconfirmed: false, slop_warnings: [] },
            { id: "b2", text: "三级子要点", indent: 2, fact_refs: [], has_unconfirmed: false, slop_warnings: [] },
          ],
          fact_refs: [],
        },
      ],
    },
  ],
  style: {
    template_id: "classic-blue",
    accent_color: "#0f6eb4",
    font_size_pt: 9.4,
    line_height: 1.42,
    margin_top_mm: 11.5,
    margin_bottom_mm: 10.5,
    margin_x_mm: 13.5,
    section_gap_px: 9,
    entry_gap_px: 7,
    show_photo: false,
    layout_mode: layoutMode,
    sidebar_width_pct: 32,
  },
});

describe("Structure layouts and multi-level bullets", () => {
  it("renders banner_two_col, timeline_split, pills, tech tags, and indented bullets", () => {
    const { container, rerender } = render(<ResumeRenderer doc={buildSampleDoc("banner_two_col")} />);
    expect(container.querySelector(".repocv-doc")?.getAttribute("data-layout")).toBe("banner_two_col");
    expect(container.querySelector(".rc-banner-grid")).not.toBeNull();
    expect(container.querySelectorAll(".rc-skill-pill").length).toBe(3);
    expect(container.querySelectorAll(".rc-tech-tag").length).toBe(2);
    expect(container.querySelector("li.rc-bullet-l1")?.textContent).toBe("二级子要点");
    expect(container.querySelector("li.rc-bullet-l2")?.textContent).toBe("三级子要点");

    rerender(<ResumeRenderer doc={buildSampleDoc("timeline_split")} />);
    expect(container.querySelector(".repocv-doc")?.getAttribute("data-layout")).toBe("timeline_split");
  });

  it("renders break spacers for both module and entry page_break_before", () => {
    const doc = buildSampleDoc("single");
    doc.modules[0].page_break_before = true;
    doc.modules[1].items[0].page_break_before = true;
    const { container } = render(
      <ResumeRenderer
        doc={doc}
        breakSpacers={{ "mod:m_skills": 420, "entry:p1": 310 }}
      />
    );
    const modSpacer = container.querySelector('[data-break-spacer-for="mod:m_skills"]') as HTMLElement | null;
    const entrySpacer = container.querySelector('[data-break-spacer-for="entry:p1"]') as HTMLElement | null;
    expect(modSpacer).not.toBeNull();
    expect(modSpacer?.style.height).toBe("420px");
    expect(entrySpacer).not.toBeNull();
    expect(entrySpacer?.style.height).toBe("310px");
    expect(container.querySelector(".rc-entry.rc-page-break-before")).not.toBeNull();
    expect(container.querySelector(".rc-section.rc-page-break-before")).not.toBeNull();
  });
});
