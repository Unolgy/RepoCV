import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearAccessToken, setAccessToken } from "../api/auth";
import { api } from "../api/client";
import { ApplicationTrackerModal } from "../components/career/ApplicationTrackerModal";
import { buildInterviewMarkdown } from "../components/career/MockInterviewModal";
import { FolderIngestModal } from "../components/ingest/FolderIngestModal";
import { VersionDiffModal } from "../components/modals/VersionDiffModal";
import { useResumeStore } from "../store/useResumeStore";
import { useVaultStore } from "../store/useVaultStore";
import type { JobApplication, MockInterviewSession } from "../types/career";
import type { ResumeDocument, ResumeVersion } from "../types/resume";

function makeDoc(name: string, role: string, skillText: string): ResumeDocument {
  return {
    schema_version: "1.0",
    basics: {
      name,
      target_role: role,
      phone: "138-0000-0000",
      email: "dev@example.com",
      location: "杭州",
      status_line: "",
      links: [],
      photo_asset_id: null,
      fact_refs: [],
    },
    modules: [
      {
        id: "mod_skills",
        type: "skills",
        title: "专业技能",
        visible: true,
        order: 0,
        content: skillText,
        fact_refs: [],
        items: [],
      },
    ],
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

function makeVersion(id: string, title: string, doc: ResumeDocument): ResumeVersion {
  return {
    id,
    title,
    slug: id,
    parent_version_id: null,
    target_role: doc.basics.target_role,
    target_pages: 1,
    is_master: id === "res_cur",
    template_id: "classic-blue",
    style_config_json: doc.style,
    document_json: doc,
    unconfirmed_count: 0,
    anti_slop_score: 100,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

describe("Wave 3 增强能力验证", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAccessToken();
    vi.restoreAllMocks();
  });

  it("ApplicationTrackerModal 支持行内删除确认、外链与 CSV 导出", async () => {
    const sampleApp: JobApplication = {
      id: "app_1",
      company: "示例科技",
      role: "后端开发",
      city: "杭州",
      salary_range: "20-30K",
      job_url: "https://example.com/job/123",
      jd_text: "Python FastAPI",
      resume_id: null,
      resume_title_snapshot: "",
      status: "applied",
      match_score: 88,
      next_interview_at: "",
      notes: "重点跟进",
      applied_at: "2026-12-28T00:00:00Z",
      created_at: "2026-12-28T00:00:00Z",
      updated_at: "2026-12-28T00:00:00Z",
    };

    vi.spyOn(api, "listApplications").mockResolvedValue({
      items: [sampleApp],
      stats: {
        total: 1,
        by_status: { applied: 1 },
        interview_rate: 0,
        offer_count: 0,
        avg_match_score: 88,
      },
    });
    const delSpy = vi.spyOn(api, "deleteApplication").mockResolvedValue({ deleted: true, id: "app_1" });

    render(<ApplicationTrackerModal onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByTestId("application-card-示例科技")).toBeInTheDocument();
    });

    expect(screen.getByTestId("job-link-示例科技")).toHaveAttribute("href", "https://example.com/job/123");
    expect(screen.getByTestId("export-applications-csv")).toBeEnabled();

    // 点击删除不会立刻调用 API，需点确认
    fireEvent.click(screen.getByTestId("delete-app-app_1"));
    expect(delSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("confirm-delete-app-app_1"));
    await waitFor(() => {
      expect(delSpy).toHaveBeenCalledWith("app_1");
    });
  });

  it("buildInterviewMarkdown 导出完整问答、三维度评分与复盘结论", () => {
    const session: MockInterviewSession = {
      id: "mi_1",
      resume_id: "res_1",
      company: "星云科技",
      target_role: "AI 应用工程师",
      jd_text: "",
      difficulty: "hard",
      max_rounds: 3,
      current_round: 1,
      status: "completed",
      messages: [
        {
          id: "m1",
          role: "interviewer",
          content: "请介绍你的检索性能优化思路",
          round: 1,
          question_type: "项目深挖",
          evaluation: null,
          created_at: "2026-12-28T00:00:00Z",
        },
        {
          id: "m2",
          role: "candidate",
          content: "引入了 ClickHouse 物化视图",
          round: 1,
          question_type: "",
          evaluation: {
            tech_depth: 85,
            structure: 80,
            evidence_match: 90,
            overall: 85,
            strengths: ["数据清晰"],
            gaps: ["缺少故障回滚说明"],
            improved_answer: "补充双写与灰度回滚方案",
            follow_up_hint: "追问物化视图刷新延迟",
          },
          created_at: "2026-12-28T00:01:00Z",
        },
      ],
      report: {
        overall_score: 85,
        answered_rounds: 1,
        avg_tech_depth: 85,
        avg_structure: 80,
        avg_evidence_match: 90,
        verdict: "建议进入下一轮",
        top_strengths: ["量化指标扎实"],
        priority_fixes: ["补充容灾设计"],
        recommended_drills: ["压测瓶颈分析"],
      },
      created_at: "2026-12-28T00:00:00Z",
      updated_at: "2026-12-28T00:01:00Z",
    };

    const md = buildInterviewMarkdown(session);
    expect(md).toContain("星云科技 · AI 应用工程师");
    expect(md).toContain("请介绍你的检索性能优化思路");
    expect(md).toContain("综合 **85**");
    expect(md).toContain("建议进入下一轮");
  });

  it("VersionDiffModal 一键同步全部差异可由单次 undo 撤回", async () => {
    const curDoc = makeDoc("当前名", "前端开发", "React");
    const tgtDoc = makeDoc("目标名", "全栈开发", "Python 与 FastAPI");
    const curVer = makeVersion("res_cur", "当前版", curDoc);
    const tgtVer = makeVersion("res_tgt", "目标版", tgtDoc);

    useResumeStore.setState({
      versions: [curVer, tgtVer],
      activeVersion: curVer,
      document: JSON.parse(JSON.stringify(curDoc)) as ResumeDocument,
      past: [],
      future: [],
      snapshots: [],
    });

    vi.spyOn(api, "getResume").mockResolvedValue(tgtVer);
    vi.spyOn(api, "updateResume").mockResolvedValue(curVer);

    render(<VersionDiffModal onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByTestId("version-diff-sync-all")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("version-diff-sync-all"));
    expect(useResumeStore.getState().document?.basics.name).toBe("目标名");
    expect(useResumeStore.getState().document?.modules[0].content).toBe("Python 与 FastAPI");

    // 一次撤销恢复全部字段与模块
    useResumeStore.getState().undo();
    expect(useResumeStore.getState().document?.basics.name).toBe("当前名");
    expect(useResumeStore.getState().document?.modules[0].content).toBe("React");
  });

  it("FolderIngestModal 支持选择文件夹、鉴权图片 URL 与删除资产确认", async () => {
    setAccessToken("folder_tok");
    vi.spyOn(api, "listIngestedAssets").mockResolvedValue([
      {
        id: "asset_1",
        file_path: "",
        file_name: "cert.png",
        sha256: "abc",
        mime_type: "image/png",
        file_size: 1024,
        asset_category: "certificate",
        parse_status: "done",
        extracted_text: "竞赛证书",
        vlm_json: {},
        linked_project_fact_id: null,
        preview_url: "/api/v1/assets/asset_1/file?variant=original",
        cropped_url: null,
        scanned_at: "2026-12-28T00:00:00Z",
      },
    ]);
    const delSpy = vi.spyOn(api, "deleteAsset").mockResolvedValue(undefined);
    vi.spyOn(useVaultStore.getState(), "loadVault").mockResolvedValue(undefined);

    render(<FolderIngestModal onClose={() => {}} />);

    expect(screen.getByTestId("folder-pick-dir-btn")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByAltText("cert.png")).toBeInTheDocument();
    });
    expect(screen.getByAltText("cert.png").getAttribute("src")).toContain("access_token=folder_tok");

    fireEvent.click(screen.getByTestId("delete-asset-btn"));
    expect(delSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("confirm-delete-asset-asset_1"));
    await waitFor(() => {
      expect(delSpy).toHaveBeenCalledWith("asset_1");
    });
  });
});
