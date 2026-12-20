import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ResumeRenderer } from "../engine/ResumeRenderer";
import { A4_HEIGHT_PX, calculatePageMetrics } from "../engine/PageMetricsOverlay";
import { LOCAL_TEMPLATES } from "../engine/templateLoader";
import type { ResumeDocument } from "../types/resume";

const mockDoc: ResumeDocument = {
  schema_version: "1.0",
  basics: {
    name: "周屿安",
    target_role: "AI 应用工程师",
    phone: "138-0000-0000",
    email: "dev@example.com",
    location: "上海",
    status_line: "2026 届",
    links: [{ label: "GitHub", display: "github.com/demo", url: "https://github.com/demo" }],
    photo_asset_id: null,
    fact_refs: [],
  },
  modules: [
    {
      id: "mod_edu",
      type: "education",
      title: "教育背景",
      visible: true,
      order: 0,
      content: "",
      fact_refs: [],
      items: [
        {
          id: "edu_1",
          title: "",
          subtitle: "",
          role: "",
          date_range: "2022.09 - 2026.06",
          school: "杭州电子科技大学",
          tags: ["211"],
          major: "计算机科学与技术",
          degree: "本科",
          detail: "GPA 3.78/4.0",
          category: "",
          skills_text: "",
          link_display: "",
          link_url: "",
          summary: "",
          bullets: [],
          fact_refs: [],
        },
      ],
    },
    {
      id: "mod_proj",
      type: "projects",
      title: "核心项目经历",
      visible: true,
      order: 1,
      content: "",
      fact_refs: [],
      items: [
        {
          id: "p1",
          title: "混合检索平台",
          subtitle: "",
          role: "后端开发",
          date_range: "2025.03 - 2025.06",
          school: "",
          tags: [],
          major: "",
          degree: "",
          detail: "",
          category: "",
          skills_text: "",
          link_display: "github.com/demo/rag",
          link_url: "https://github.com/demo/rag",
          summary: "",
          bullets: [
            {
              id: "b1",
              text: "将 Top-5 召回率提升至 **89%**，延迟【待确认】ms。",
              fact_refs: [],
              has_unconfirmed: true,
              slop_warnings: [],
            },
          ],
          fact_refs: [],
        },
      ],
    },
  ],
  style: { ...LOCAL_TEMPLATES[0].default_style },
};

describe("SSOT ResumeRenderer 与分页测算", () => {
  it("渲染单栏经典蓝与双栏侧边栏 Semantic DOM 结构", () => {
    const { container, rerender } = render(<ResumeRenderer doc={mockDoc} />);
    expect(container.querySelector('.repocv-doc[data-template="classic-blue"]')).toBeTruthy();
    expect(container.querySelector("strong")?.textContent).toBe("89%");
    expect(container.querySelector(".rc-unconfirmed")?.textContent).toBe("【待确认】");

    const sidebarStyle = LOCAL_TEMPLATES.find((t) => t.id === "modern-sidebar")!.default_style;
    rerender(<ResumeRenderer doc={mockDoc} style={sidebarStyle} />);
    expect(container.querySelector(".rc-sidebar")).toBeTruthy();
    expect(container.querySelector(".rc-main")).toBeTruthy();
  });

  it("精确计算单页饱满度与跨页溢出毫米数", () => {
    const exactOnePage = calculatePageMetrics(A4_HEIGHT_PX, 1);
    expect(exactOnePage.pageCount).toBe(1);
    expect(exactOnePage.fillPercent).toBe(100);
    expect(exactOnePage.overflowMm).toBe(0);

    const overflow = calculatePageMetrics(A4_HEIGHT_PX + 100, 1);
    expect(overflow.pageCount).toBe(2);
    expect(overflow.overflowMm).toBeGreaterThan(25);
  });
});
