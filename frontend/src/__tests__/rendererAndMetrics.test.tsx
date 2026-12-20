import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ResumeRenderer } from "../engine/ResumeRenderer";
import { renderRichInline, stripRichFormatting } from "../engine/richText";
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
          school: "哈佛大学",
          tags: [],
          major: "26 计算机科学技术",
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

    // 亚像素容差：超出 2px 仍算 1 页，不误报分页线
    const subpixel = calculatePageMetrics(A4_HEIGHT_PX + 2, 1);
    expect(subpixel.pageCount).toBe(1);

    // 真实内容占 70% 时，饱满度精确返回 70%
    const partial = calculatePageMetrics(A4_HEIGHT_PX * 0.7, 1);
    expect(partial.pageCount).toBe(1);
    expect(partial.fillPercent).toBe(70);
    expect(partial.overflowMm).toBe(0);
  });

  it("安全渲染富文本语法并支持清除格式与 XSS 防护", () => {
    const rich =
      '**加粗** *斜体* <u>下划线</u> <sup>2</sup> <sub>n</sub> <span style="color:#0f6eb4">蓝</span> [链接](https://example.com) <script>x</script>';
    const { container } = render(<div>{renderRichInline(rich)}</div>);
    expect(container.querySelector("strong")?.textContent).toBe("加粗");
    expect(container.querySelector("em")?.textContent).toBe("斜体");
    expect(container.querySelector("u")?.textContent).toBe("下划线");
    expect(container.querySelector("sup")?.textContent).toBe("2");
    expect(container.querySelector("sub")?.textContent).toBe("n");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://example.com");
    expect(container.querySelector("script")).toBeNull();
    expect(stripRichFormatting('**重点** <u>下划线</u> [主页](https://a.com)')).toBe(
      "重点 下划线 主页"
    );
  });

  it("支持新增模块类型、隐藏条目过滤与外观 data 属性", () => {
    const extended: ResumeDocument = {
      ...mockDoc,
      style: {
        ...mockDoc.style,
        font_family: "serif",
        header_style: "pill",
        photo_shape: "circle",
        show_photo: true,
      },
      modules: [
        {
          id: "mod_ji",
          type: "job_intent",
          title: "求职意向",
          visible: true,
          order: 0,
          content: "",
          fact_refs: [],
          items: [
            {
              ...mockDoc.modules[0].items[0],
              id: "ji1",
              title: "意向岗位",
              detail: "后端研发",
            },
          ],
        },
        {
          id: "mod_campus",
          type: "campus",
          title: "校园经历",
          visible: true,
          order: 1,
          content: "",
          fact_refs: [],
          items: [
            {
              ...mockDoc.modules[1].items[0],
              id: "c_show",
              title: "开源社团",
              bullets_style: "decimal",
            },
            {
              ...mockDoc.modules[1].items[0],
              id: "c_hide",
              title: "已隐藏社团",
              hidden: true,
            },
          ],
        },
      ],
    };
    const { container } = render(<ResumeRenderer doc={extended} />);
    const root = container.querySelector(".repocv-doc");
    expect(root?.getAttribute("data-font")).toBe("serif");
    expect(root?.getAttribute("data-header-style")).toBe("pill");
    expect(root?.getAttribute("data-photo-shape")).toBe("circle");
    expect(container.querySelector(".rc-kv-grid")).toBeTruthy();
    expect(container.querySelector(".rc-bullets-decimal")).toBeTruthy();
    expect(container.textContent).toContain("开源社团");
    expect(container.textContent).not.toContain("已隐藏社团");
  });

  it("支持个人照片缩放变量与内联配图宽度解析及拖拽手柄", () => {
    const withPhotoAndImg: ResumeDocument = {
      ...mockDoc,
      style: {
        ...mockDoc.style,
        show_photo: true,
        photo_scale: 1.25,
      },
      modules: [
        {
          ...mockDoc.modules[0],
          items: [
            {
              ...mockDoc.modules[0].items[0],
              detail: "GPA 3.69 ![架构图|w=260](/api/v1/assets/demo/file)",
            },
          ],
        },
      ],
    };
    const { container } = render(
      <ResumeRenderer
        doc={withPhotoAndImg}
        onResizePhotoScale={() => {}}
        onResizeInlineImage={() => {}}
      />
    );
    const root = container.querySelector(".repocv-doc") as HTMLElement | null;
    expect(root?.style.getPropertyValue("--rc-photo-scale")).toBe("1.25");
    expect(container.querySelector('[data-resize-role="photo"]')).toBeTruthy();

    const img = container.querySelector(".rc-inline-img") as HTMLImageElement | null;
    expect(img).toBeTruthy();
    expect(img?.getAttribute("alt")).toBe("架构图");
    expect(img?.style.width).toBe("260px");
    expect(container.querySelector('[data-resize-role="inline-image"]')).toBeTruthy();
    expect(stripRichFormatting("![架构图|w=260](/api/v1/assets/demo/file)")).toBe("架构图");
  });

  it("支持顶部个人信息网格对齐、方向与自定义顺序渲染", () => {
    const customHeader: ResumeDocument = {
      ...mockDoc,
      basics: {
        ...mockDoc.basics,
        gender: "男",
        meta_order: ["location", "gender", "phone", "email"],
      },
      style: {
        ...mockDoc.style,
        show_photo: true,
        header_layout: "grid2",
        header_align: "center",
        photo_position: "left",
      },
    };
    const { container } = render(
      <ResumeRenderer doc={customHeader} onReorderMeta={() => {}} />
    );
    const root = container.querySelector(".repocv-doc");
    expect(root?.getAttribute("data-header-layout")).toBe("grid2");
    expect(root?.getAttribute("data-header-align")).toBe("center");
    expect(root?.getAttribute("data-photo-position")).toBe("left");
    expect(container.querySelector(".rc-meta-grid-2")).toBeTruthy();
    const keys = Array.from(container.querySelectorAll("[data-meta-key]")).map((el) =>
      el.getAttribute("data-meta-key")
    );
    expect(keys.slice(0, 4)).toEqual(["location", "gender", "phone", "email"]);
  });
});
