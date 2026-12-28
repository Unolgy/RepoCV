import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearAccessToken, onAuthRequired, setAccessToken, withAccessTokenUrl } from "../api/auth";
import { api } from "../api/client";
import { ResumeImportModal } from "../components/modals/ResumeImportModal";
import { useResumeStore } from "../store/useResumeStore";
import type { ResumeDocument, ResumeVersion } from "../types/resume";

function makeSampleDoc(name = "原始姓名"): ResumeDocument {
  return {
    schema_version: "1.0",
    basics: {
      name,
      target_role: "后端开发",
      phone: "138-0000-0000",
      email: "dev@example.com",
      location: "杭州",
      status_line: "",
      links: [],
      photo_asset_id: null,
      fact_refs: [],
    },
    modules: [],
    style: {
      template_id: "classic-blue",
      accent_color: "#0f6eb4",
      font_family: "sans",
      photo_shape: "rect",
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
}

describe("Wave 1 & 2 增强能力验证", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAccessToken();
    vi.restoreAllMocks();
  });

  it("ResumeImportModal 支持直接粘贴 Markdown 解析预览", async () => {
    const spy = vi.spyOn(api, "importResumeDocument").mockResolvedValue({
      document: makeSampleDoc("林测试"),
      parse_mode: "heuristic",
      summary: {
        name: "林测试",
        target_role: "后端开发",
        module_count: 1,
        entry_count: 1,
        bullet_count: 1,
      },
      warnings: [],
    });

    render(<ResumeImportModal onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("import-mode-paste"));
    fireEvent.change(screen.getByTestId("import-paste-textarea"), {
      target: { value: "# 林测试\n## 技能\n- Python" },
    });
    fireEvent.click(screen.getByTestId("import-paste-parse-btn"));

    await waitFor(() => {
      expect(screen.getByText(/解析预览：林测试/)).toBeInTheDocument();
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].name).toBe("粘贴简历.md");
  });

  it("authFetch 自动附带口令并在 401 时触发解锁通知", async () => {
    setAccessToken("tok_abc");
    expect(withAccessTokenUrl("/api/v1/assets/a1/file?variant=cropped")).toBe(
      "/api/v1/assets/a1/file?variant=cropped&access_token=tok_abc"
    );
    expect(withAccessTokenUrl("https://example.com/a.png")).toBe("https://example.com/a.png");

    let authPrompted = false;
    const unsub = onAuthRequired(() => {
      authPrompted = true;
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "unauthorized" }), { status: 401 })
    );
    try {
      await expect(api.getSystemDiagnostics()).rejects.toThrow();
      const headers = fetchSpy.mock.calls[0][1]?.headers as Headers;
      expect(headers.get("X-RepoCV-Access-Token")).toBe("tok_abc");
      expect(authPrompted).toBe(true);
    } finally {
      unsub();
    }
  });

  it("useResumeStore 在 selectVersion 时检测本地未保存草稿并支持恢复或忽略", async () => {
    const serverDoc = makeSampleDoc("云端版本");
    const draftDoc = makeSampleDoc("本地草稿");
    const ver: ResumeVersion = {
      id: "res_draft_test",
      title: "测试简历",
      slug: "res-draft-test",
      parent_version_id: null,
      target_role: "后端开发",
      target_pages: 1,
      is_master: false,
      template_id: "classic-blue",
      style_config_json: serverDoc.style,
      document_json: serverDoc,
      unconfirmed_count: 0,
      anti_slop_score: 100,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    window.localStorage.setItem(
      "repocv_unsaved_draft_res_draft_test",
      JSON.stringify({ updatedAt: Date.now(), savedAt: "2026-12-28 11:00", document: draftDoc })
    );

    vi.spyOn(api, "getResume").mockResolvedValue(ver);
    vi.spyOn(api, "lintResume").mockResolvedValue({
      score: 100,
      unconfirmed_count: 0,
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
    });
    vi.spyOn(api, "listSnapshots").mockResolvedValue([]);

    await useResumeStore.getState().selectVersion("res_draft_test");
    expect(useResumeStore.getState().pendingLocalDraft?.resumeId).toBe("res_draft_test");
    expect(useResumeStore.getState().document?.basics.name).toBe("云端版本");

    useResumeStore.getState().restoreLocalDraft();
    expect(useResumeStore.getState().document?.basics.name).toBe("本地草稿");
    expect(useResumeStore.getState().pendingLocalDraft).toBeNull();

    // 撤回可回到云端版本
    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document?.basics.name).toBe("云端版本");
  });
});
