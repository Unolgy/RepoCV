import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { setAccessToken } from "../api/auth";
import { api } from "../api/client";
import { BasicsEditorPane } from "../components/editor/BasicsEditorPane";
import { StylePopover } from "../components/layout/StylePopover";
import { CanvasStage } from "../components/preview/CanvasStage";
import { useResumeStore } from "../store/useResumeStore";
import type { ResumeVersion } from "../types/resume";

const sampleVersion: ResumeVersion = {
  id: "res_w5",
  title: "Wave5 测试版",
  slug: "wave5-test",
  parent_version_id: null,
  target_role: "后端开发工程师",
  target_pages: 1,
  is_master: true,
  template_id: "classic-blue",
  style_config_json: {
    template_id: "classic-blue",
    accent_color: "#0f6eb4",
    font_size_pt: 9.4,
    line_height: 1.4,
    margin_top_mm: 11,
    margin_bottom_mm: 10,
    margin_x_mm: 13,
    section_gap_px: 8.5,
    entry_gap_px: 6.5,
    show_photo: true,
    show_page_numbers: false,
  },
  document_json: {
    schema_version: "1.0",
    basics: {
      name: "林致远",
      target_role: "后端开发工程师",
      phone: "139-0000-0000",
      email: "lin@example.com",
      location: "上海",
      status_line: "2026 届本科",
      links: [],
      photo_asset_id: "asset_photo_w5",
      fact_refs: [],
    },
    modules: [
      {
        id: "m_edu",
        type: "education",
        title: "教育背景",
        visible: true,
        order: 0,
        content: "",
        fact_refs: [],
        items: [
          {
            id: "e1",
            title: "",
            subtitle: "",
            role: "",
            date_range: "2022.09 - 2026.06",
            school: "哈佛大学",
            tags: [],
            major: "计算机科学技术",
            degree: "本科",
            detail: "",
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
    ],
    style: {
      template_id: "classic-blue",
      accent_color: "#0f6eb4",
      font_size_pt: 9.4,
      line_height: 1.4,
      margin_top_mm: 11,
      margin_bottom_mm: 10,
      margin_x_mm: 13,
      section_gap_px: 8.5,
      entry_gap_px: 6.5,
      show_photo: true,
      show_page_numbers: false,
    },
  },
  unconfirmed_count: 0,
  anti_slop_score: 100,
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
};

describe("Wave 5 鉴权修复、页码渲染与 API 门面验证", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    setAccessToken("tok_wave5_secret");
    useResumeStore.setState({
      activeVersion: sampleVersion,
      versions: [sampleVersion],
      document: structuredClone(sampleVersion.document_json),
    });
  });

  afterEach(() => {
    setAccessToken("");
  });

  it("BasicsEditorPane 证件照预览图正确附带 access_token 参数", () => {
    const doc = useResumeStore.getState().document!;
    render(
      <BasicsEditorPane
        doc={doc}
        expanded
        onToggleExpand={() => {}}
        updateDocument={() => {}}
        updateStyle={() => {}}
        reorderBasicsMeta={() => {}}
        resetBasicsMetaOrder={() => {}}
        setBasicsMetaWidth={() => {}}
        resetBasicsMetaWidths={() => {}}
        loadVault={async () => {}}
      />
    );
    const img = screen.getByTestId("basics-photo-preview") as HTMLImageElement;
    expect(img.getAttribute("src")).toContain(
      "/api/v1/assets/asset_photo_w5/file?variant=cropped&access_token=tok_wave5_secret"
    );
  });

  it("StylePopover 切换页脚页码后更新 store 并于 CanvasStage 渲染页码层", () => {
    const { rerender } = render(<StylePopover onClose={() => {}} />);
    const toggle = screen.getByTestId("toggle-show-page-numbers") as HTMLInputElement;
    expect(toggle.checked).toBe(false);

    fireEvent.click(toggle);
    expect(useResumeStore.getState().document?.style.show_page_numbers).toBe(true);

    rerender(<CanvasStage />);
    const numOverlay = screen.getByTestId("canvas-page-number-1");
    expect(numOverlay.textContent).toContain("1 /");
  });

  it("拆分后的 api 门面保持跨模块方法可访问且可 spyOn", () => {
    expect(typeof api.listTemplates).toBe("function");
    expect(typeof api.jdMatch).toBe("function");
    expect(typeof api.getPilotStatus).toBe("function");
    expect(typeof api.createApplication).toBe("function");

    const spy = vi.spyOn(api, "getPilotStatus").mockResolvedValue({
      connected: true,
      platform: "boss",
      automation_level: "L2",
      quota: {
        today_greeted: 0,
        daily_limit: 35,
        hour_greeted: 0,
        hourly_limit: 10,
        within_active_hours: true,
        can_auto_greet: true,
        block_reason: "",
      },
      resume_count: 1,
      pitch_count: 0,
      discovered_job_count: 0,
      paused_conversation_count: 0,
      llm_configured: false,
      llm_model: "",
    });
    expect(spy).toBeDefined();
  });
});
