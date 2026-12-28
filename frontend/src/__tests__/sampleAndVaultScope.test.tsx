import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../api/client";
import { FactVaultPane } from "../components/editor/FactVaultPane";
import { LeftSidebar } from "../components/editor/LeftSidebar";
import { MyResumesModal } from "../components/modals/MyResumesModal";
import { CanvasStage } from "../components/preview/CanvasStage";
import { useResumeStore } from "../store/useResumeStore";
import { useVaultStore } from "../store/useVaultStore";
import { useWorkbenchStore } from "../store/useWorkbenchStore";
import type { FactItem } from "../types/fact";
import type { ResumeDocument, ResumeVersion } from "../types/resume";

const blankDoc: ResumeDocument = {
  schema_version: "1.0",
  basics: {
    name: "",
    target_role: "",
    phone: "",
    email: "",
    location: "",
    status_line: "",
    links: [],
    photo_asset_id: null,
    fact_refs: [],
  },
  modules: [],
  style: {
    template_id: "fresh-teal",
    accent_color: "#0d7a72",
    font_size_pt: 9.4,
    line_height: 1.4,
    margin_top_mm: 11,
    margin_bottom_mm: 10,
    margin_x_mm: 13,
    section_gap_px: 8.5,
    entry_gap_px: 6.5,
    show_photo: false,
  },
};

const sampleDoc: ResumeDocument = {
  ...structuredClone(blankDoc),
  basics: {
    name: "周屿安",
    target_role: "后端与全栈开发 / AI 应用工程师",
    phone: "139-0000-4612",
    email: "zhouyuan.dev@example.com",
    location: "杭州",
    status_line: "2026 届本科",
    links: [],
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
          detail: "GPA 3.69 / 4.0",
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
};

const blankVersion: ResumeVersion = {
  id: "res_blank",
  title: "空白测试版",
  slug: "blank-test",
  parent_version_id: null,
  target_role: "",
  target_pages: 1,
  is_master: false,
  template_id: "fresh-teal",
  style_config_json: structuredClone(blankDoc.style),
  document_json: structuredClone(blankDoc),
  unconfirmed_count: 0,
  anti_slop_score: 100,
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
};

const mockFacts: FactItem[] = [
  {
    id: "fact_profile_01",
    fact_type: "profile",
    canonical_key: "profile.basics",
    title: "个人基本信息与求职意向",
    content_json: { name: "周屿安", target_role: "后端工程师", location: "杭州" },
    source_type: "manual",
    source_ref: "手动录入",
    source_excerpt: "姓名周屿安，杭州",
    confidence: 1,
    verification_status: "verified",
    has_unconfirmed_metrics: false,
    conflict_group_id: null,
    asset_id: null,
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
  },
  {
    id: "fact_proj_01",
    fact_type: "project",
    canonical_key: "proj.demo",
    title: "PulseTrace 链路追踪",
    content_json: { name: "PulseTrace 链路追踪", role: "核心开发" },
    source_type: "git_repo",
    source_ref: "github.com/demo/pulsetrace",
    source_excerpt: "高吞吐尾部采样",
    confidence: 0.95,
    verification_status: "verified",
    has_unconfirmed_metrics: false,
    conflict_group_id: null,
    asset_id: null,
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
  },
];

describe("示例内容一键填入与资料库跟随简历内容", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    useResumeStore.setState({
      activeVersion: blankVersion,
      versions: [blankVersion],
      document: structuredClone(blankDoc),
      past: [],
      future: [],
    });
    useVaultStore.setState({
      facts: mockFacts,
      factsById: Object.fromEntries(mockFacts.map((f) => [f.id, f])),
      conflicts: [],
      filterType: "all",
      searchQuery: "",
    });
    useWorkbenchStore.setState({
      leftTab: "editor",
      vaultScope: "resume",
      privacyMode: false,
    });
  });

  it("空白简历在画布展示引导条，一键填入示例保留当前模板并支持撤销", async () => {
    vi.spyOn(api, "getSampleDocument").mockResolvedValue(structuredClone(sampleDoc));
    render(<CanvasStage />);

    expect(screen.getByTestId("empty-resume-sample-banner")).toBeTruthy();
    fireEvent.click(screen.getByTestId("canvas-fill-sample-btn"));

    await waitFor(() => {
      expect(useResumeStore.getState().document?.basics.name).toBe("周屿安");
    });
    expect(useResumeStore.getState().document?.style.template_id).toBe("fresh-teal");
    expect(useResumeStore.getState().document?.style.accent_color).toBe("#0d7a72");

    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document?.basics.name).toBe("");
  });

  it("FactVaultPane 默认只显示当前简历资料，切到全部可应用 profile 基本信息", () => {
    render(<FactVaultPane />);

    expect(screen.getByTestId("vault-resume-empty")).toBeTruthy();
    expect(screen.queryByText("PulseTrace 链路追踪")).toBeNull();

    fireEvent.click(screen.getByTestId("vault-scope-all"));
    expect(screen.getByText("个人基本信息与求职意向")).toBeTruthy();
    fireEvent.click(screen.getByTestId("insert-fact-fact_profile_01"));

    expect(useResumeStore.getState().document?.basics.name).toBe("周屿安");
    expect(useResumeStore.getState().document?.basics.fact_refs).toContain("fact_profile_01");
  });

  it("LeftSidebar 非空简历点击填入示例弹出二次行内确认", () => {
    useResumeStore.setState({
      document: structuredClone(sampleDoc),
    });
    render(<LeftSidebar />);

    fireEvent.click(screen.getByTestId("left-fill-sample-btn"));
    expect(screen.getByTestId("left-fill-sample-confirm")).toBeTruthy();
  });

  it("MyResumesModal 支持 3 选 1 初始内容来源（示例与自选资料库）", async () => {
    const createSpy = vi.spyOn(api, "createResume").mockResolvedValue(blankVersion);
    vi.spyOn(api, "listResumes").mockResolvedValue([blankVersion]);
    vi.spyOn(api, "getResume").mockResolvedValue(blankVersion);
    vi.spyOn(api, "lintResume").mockResolvedValue({
      score: 100,
      unconfirmed_count: 0,
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
    });
    vi.spyOn(api, "listSnapshots").mockResolvedValue([]);
    vi.spyOn(useResumeStore.getState(), "flushSave").mockResolvedValue(undefined);

    render(<MyResumesModal onClose={() => {}} />);

    fireEvent.click(screen.getByTestId("my-resumes-create-btn"));
    fireEvent.click(screen.getByTestId("create-mode-sample"));
    fireEvent.click(screen.getByText("创建并打开"));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ use_sample: true })
      )
    );

    fireEvent.click(screen.getByTestId("my-resumes-create-btn"));
    fireEvent.click(screen.getByTestId("create-mode-vault"));
    expect(screen.getByTestId("create-vault-picker")).toBeTruthy();
    fireEvent.click(screen.getByTestId("create-pick-fact-fact_proj_01"));
    fireEvent.click(screen.getByText("创建并打开"));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          use_sample: false,
          fact_ids: ["fact_proj_01"],
        })
      )
    );
  });

  it("CanvasStage 缩放时外层占位盒精确匹配视觉宽度并严格居中", () => {
    useWorkbenchStore.setState({ canvasZoom: 0.75 });
    render(<CanvasStage />);

    const wrapper = screen.getByTestId("canvas-scaled-wrapper");
    const inner = screen.getByTestId("canvas-scaled-inner");
    expect(wrapper.className).toContain("mx-auto");
    expect(wrapper.style.width).toBe(`${Math.round(793.7 * 0.75)}px`);
    expect(inner.className).toContain("origin-top-left");
    expect(inner.style.transform).toBe("scale(0.75)");
  });
});
