import { describe, expect, it, vi, beforeEach } from "vitest";
import { useResumeStore } from "../store/useResumeStore";
import { LOCAL_TEMPLATES } from "../engine/templateLoader";
import type { ResumeDocument } from "../types/resume";

vi.mock("../api/client", () => ({
  api: {
    updateResume: vi.fn().mockResolvedValue({
      id: "res_test",
      title: "测试简历",
      slug: "test",
      parent_version_id: null,
      target_role: "后端开发",
      target_pages: 1,
      is_master: false,
      template_id: "classic-blue",
      style_config_json: {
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
      },
      document_json: {},
      unconfirmed_count: 0,
      anti_slop_score: 100,
      created_at: "",
      updated_at: "",
    }),
    lintResume: vi.fn().mockResolvedValue({
      score: 100,
      unconfirmed_count: 0,
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
    }),
  },
}));

const sampleDoc: ResumeDocument = {
  schema_version: "1.0",
  basics: {
    name: "周屿安",
    target_role: "后端开发工程师",
    phone: "138-0000-0000",
    email: "test@example.com",
    location: "上海",
    status_line: "2026 届",
    links: [],
    photo_asset_id: null,
    fact_refs: [],
  },
  modules: [
    {
      id: "mod_a",
      type: "education",
      title: "教育背景",
      visible: true,
      order: 0,
      content: "",
      fact_refs: [],
      items: [],
    },
    {
      id: "mod_b",
      type: "skills",
      title: "专业技能",
      visible: true,
      order: 1,
      content: "",
      fact_refs: [],
      items: [],
    },
  ],
  style: { ...LOCAL_TEMPLATES[0].default_style },
};

describe("useResumeStore Undo/Redo 与模板契约", () => {
  beforeEach(() => {
    useResumeStore.setState({
      document: JSON.parse(JSON.stringify(sampleDoc)),
      past: [],
      future: [],
      activeVersion: null,
    });
  });

  it("支持多步 Undo / Redo 且正确维护模块排序", () => {
    const store = useResumeStore.getState();
    store.updateDocument((draft) => {
      draft.basics.name = "张明远";
    });
    expect(useResumeStore.getState().document?.basics.name).toBe("张明远");
    expect(useResumeStore.getState().past).toHaveLength(1);

    useResumeStore.getState().reorderModules("mod_b", "mod_a");
    const orders = useResumeStore.getState().document!.modules.map((m) => m.id);
    expect(orders).toEqual(["mod_b", "mod_a"]);

    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document!.modules.map((m) => m.id)).toEqual(["mod_a", "mod_b"]);

    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document?.basics.name).toBe("周屿安");

    useResumeStore.getState().redo();
    expect(useResumeStore.getState().document?.basics.name).toBe("张明远");
  });

  it("内置 10 套模板且默认字号均严守 >= 8.2pt 底线", () => {
    expect(LOCAL_TEMPLATES).toHaveLength(10);
    for (const tpl of LOCAL_TEMPLATES) {
      expect(tpl.default_style.font_size_pt).toBeGreaterThanOrEqual(8.2);
      expect(tpl.default_accent).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it("支持上下左右快捷压缩与三档密度预设（可撤销）", () => {
    const initStyle = { ...useResumeStore.getState().document!.style };
    useResumeStore.getState().compressVertical(-1);
    expect(useResumeStore.getState().document!.style.margin_top_mm).toBeLessThan(
      initStyle.margin_top_mm
    );
    expect(useResumeStore.getState().document!.style.line_height).toBeLessThan(
      initStyle.line_height
    );

    useResumeStore.getState().compressHorizontal(-1);
    expect(useResumeStore.getState().document!.style.margin_x_mm).toBeLessThan(
      initStyle.margin_x_mm
    );

    useResumeStore.getState().applyDensityPreset("compact");
    expect(useResumeStore.getState().document!.style.margin_top_mm).toBe(8.5);
    useResumeStore.getState().applyDensityPreset("relaxed");
    expect(useResumeStore.getState().document!.style.margin_top_mm).toBe(14.0);
  });

  it("支持更新与重置正文内联图片宽度且可撤销", () => {
    const imgSrc = "/api/v1/assets/img01/file";
    useResumeStore.getState().updateDocument((draft) => {
      draft.modules[0].content = `示例 ![架构图](${imgSrc})`;
    });

    useResumeStore.getState().resizeInlineImage(imgSrc, 280);
    expect(useResumeStore.getState().document!.modules[0].content).toBe(
      `示例 ![架构图|w=280](${imgSrc})`
    );

    useResumeStore.getState().resizeInlineImage(imgSrc, 999);
    expect(useResumeStore.getState().document!.modules[0].content).toBe(
      `示例 ![架构图|w=620](${imgSrc})`
    );

    useResumeStore.getState().resizeInlineImage(imgSrc, null);
    expect(useResumeStore.getState().document!.modules[0].content).toBe(
      `示例 ![架构图](${imgSrc})`
    );

    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document!.modules[0].content).toBe(
      `示例 ![架构图|w=620](${imgSrc})`
    );
  });

  it("支持顶部个人信息拖拽排序、撤销与恢复默认顺序", () => {
    useResumeStore.getState().reorderBasicsMeta("location", "phone");
    const ordered = useResumeStore.getState().document!.basics.meta_order || [];
    expect(ordered[0]).toBe("location");
    expect(ordered[1]).toBe("phone");

    useResumeStore.getState().resetBasicsMetaOrder();
    expect(useResumeStore.getState().document!.basics.meta_order).toEqual([]);

    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document!.basics.meta_order?.[0]).toBe("location");
  });
});
