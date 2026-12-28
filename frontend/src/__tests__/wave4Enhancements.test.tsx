import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../api/client";
import {
  buildInterviewPrepMarkdown,
  CareerToolboxModal,
} from "../components/career/CareerToolboxModal";
import { useResumeStore } from "../store/useResumeStore";
import type { InterviewPrepResponse } from "../types/career";
import type { ResumeVersion } from "../types/resume";

const mockVersion: ResumeVersion = {
  id: "res_w4",
  title: "后端一页版",
  slug: "res-w4",
  parent_version_id: null,
  target_role: "后端开发",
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
    show_photo: false,
  },
  document_json: {
    schema_version: "1.0",
    basics: {
      name: "示例人",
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
      font_size_pt: 9.4,
      line_height: 1.4,
      margin_top_mm: 11,
      margin_bottom_mm: 10,
      margin_x_mm: 13,
      section_gap_px: 8.5,
      entry_gap_px: 6.5,
      show_photo: false,
    },
  },
  unconfirmed_count: 0,
  anti_slop_score: 100,
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
};

describe("Wave 4 CareerToolbox 增强验证", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useResumeStore.setState({
      activeVersion: mockVersion,
      versions: [mockVersion],
      document: mockVersion.document_json,
    });
  });

  it("buildInterviewPrepMarkdown 输出完整项目追问题库", () => {
    const data: InterviewPrepResponse = {
      artifact_id: "art_prep_w4",
      groups: [
        {
          project_title: "日志检索系统",
          repo_source_ref: "github.com/demo/log-search",
          questions: [
            {
              category: "架构权衡",
              question: "为什么选 ClickHouse 而不是 Elasticsearch？",
              why_asked: "考察存储选型能力",
              answer_framework: "对比写入吞吐、压缩率与聚合延迟",
              repo_evidence_ref: "src/query/clickhouse.py",
            },
          ],
        },
      ],
    };
    const md = buildInterviewPrepMarkdown(data);
    expect(md).toContain("## 日志检索系统");
    expect(md).toContain("github.com/demo/log-search");
    expect(md).toContain("为什么选 ClickHouse 而不是 Elasticsearch？");
    expect(md).toContain("对比写入吞吐、压缩率与聚合延迟");
  });

  it("支持保存 JD 到投递看板以及一键复制备选自我介绍", async () => {
    const createSpy = vi.spyOn(api, "createApplication").mockResolvedValue({
      id: "app_w4",
      company: "云帆科技",
      role: "后端开发",
      city: "",
      salary_range: "",
      job_url: "",
      jd_text: "熟悉 Python FastAPI 与 Redis",
      resume_id: "res_w4",
      resume_title_snapshot: "后端一页版",
      status: "wishlist",
      match_score: 80,
      next_interview_at: "",
      notes: "",
      applied_at: "2026-12-28T00:00:00Z",
      created_at: "2026-12-28T00:00:00Z",
      updated_at: "2026-12-28T00:00:00Z",
    });
    vi.spyOn(api, "generateHrOpener").mockResolvedValue({
      artifact_id: "art_w4",
      opener_text: "您好，我对贵司后端岗位很感兴趣。",
      self_intro_backup: "我是 2026 届计算机本科生，专注后端与 AI 应用。",
      char_count: 16,
      channel: "boss",
      company_style: "bigtech",
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<CareerToolboxModal onClose={() => {}} />);

    fireEvent.change(screen.getByPlaceholderText(/目标公司（可选/), {
      target: { value: "云帆科技" },
    });
    fireEvent.change(screen.getByPlaceholderText(/粘贴目标岗位的职责与任职要求/), {
      target: { value: "熟悉 Python FastAPI 与 Redis" },
    });
    fireEvent.click(screen.getByTestId("career-save-to-tracker"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          company: "云帆科技",
          resume_id: "res_w4",
          status: "wishlist",
        })
      );
    });

    fireEvent.click(screen.getByText("打招呼话术"));
    fireEvent.click(screen.getByText("生成话术"));

    await waitFor(() => {
      expect(screen.getByTestId("career-copy-backup-intro")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("career-copy-backup-intro"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("我是 2026 届计算机本科生，专注后端与 AI 应用。");
    });
  });
});
