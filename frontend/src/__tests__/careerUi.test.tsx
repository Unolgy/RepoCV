import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CareerToolboxModal } from "../components/career/CareerToolboxModal";
import { useResumeStore } from "../store/useResumeStore";
import { LOCAL_TEMPLATES } from "../engine/templateLoader";

vi.mock("../api/client", () => ({
  api: {
    jdMatch: vi.fn().mockResolvedValue({
      overall_score: 84,
      dimensions: {
        keyword_coverage: 80,
        quantification_ratio: 90,
        layout_norm: 92,
        role_relevance: 76,
        overall: 84,
      },
      matched_keywords: ["Python", "FastAPI", "RAG"],
      missing_keywords: ["Kubernetes"],
      top_projects: [
        {
          fact_id: "fact_1",
          title: "企业研发文档 RAG 平台",
          relevance_score: 92,
          matched_keywords: ["RAG", "FastAPI"],
          reason: "命中 2 项 JD 关键词",
          source_ref: "github.com/demo/rag",
        },
      ],
      suggestions: ["建议补充 Kubernetes 部署经验"],
      artifact_id: "art_1",
    }),
    generateHrOpener: vi.fn().mockResolvedValue({
      opener_text: "您好，我对贵司 AI 应用工程师岗位很感兴趣。",
      char_count: 22,
      company_style: "bigtech",
      channel: "boss",
      self_intro_backup: "面试官您好，我是一名后端开发工程师。",
      artifact_id: "art_2",
    }),
    generateInterviewPrep: vi.fn().mockResolvedValue({
      groups: [
        {
          project_title: "RAG 平台",
          repo_source_ref: "github.com/demo/rag",
          questions: [
            {
              question: "为什么用 BM25 + 向量双路召回？",
              category: "检索架构",
              why_asked: "考察理解深度",
              answer_framework: "分析精确匹配与语义泛化互补",
              repo_evidence_ref: "github.com/demo/rag",
            },
          ],
        },
      ],
      artifact_id: "art_3",
    }),
  },
}));

describe("Phase 3 求职工具箱界面", () => {
  beforeEach(() => {
    useResumeStore.setState({
      activeVersion: {
        id: "res_1",
        title: "一页精简版",
        slug: "one-page",
        parent_version_id: null,
        target_role: "AI 应用工程师",
        target_pages: 1,
        is_master: false,
        template_id: "classic-blue",
        style_config_json: LOCAL_TEMPLATES[0].default_style,
        document_json: {
          schema_version: "1.0",
          basics: {
            name: "陈知行",
            target_role: "AI 应用工程师",
            phone: "",
            email: "",
            location: "",
            status_line: "",
            links: [],
            photo_asset_id: null,
            fact_refs: [],
          },
          modules: [],
          style: LOCAL_TEMPLATES[0].default_style,
        },
        unconfirmed_count: 0,
        anti_slop_score: 100,
        created_at: "",
        updated_at: "",
      },
    });
  });

  it("支持 JD 四维评分图表、HR 开场白与面试题库标签切换", async () => {
    render(<CareerToolboxModal onClose={() => {}} />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴目标岗位职责与任职要求/), {
      target: { value: "负责企业级 RAG 后端研发，熟悉 Python、FastAPI、Kubernetes。" },
    });
    fireEvent.click(screen.getByText("开始诊断评分"));

    await waitFor(() => {
      expect(screen.getByText("84")).toBeInTheDocument();
    });
    expect(screen.getByText("关键词覆盖")).toBeInTheDocument();
    expect(screen.getByText("Kubernetes")).toBeInTheDocument();
    expect(screen.getByText(/企业研发文档 RAG 平台/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("HR 开场白"));
    fireEvent.click(screen.getByText("生成破冰开场白"));
    await waitFor(() => {
      expect(screen.getByText(/我对贵司 AI 应用工程师岗位很感兴趣/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("面试防坑题库"));
    fireEvent.click(screen.getByText("生成防坑题库"));
    await waitFor(() => {
      expect(screen.getByText("为什么用 BM25 + 向量双路召回？")).toBeInTheDocument();
    });
  });
});
