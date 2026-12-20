import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GitIngestModal } from "../components/ingest/GitIngestModal";
import { FolderIngestModal } from "../components/ingest/FolderIngestModal";

vi.mock("../api/client", () => ({
  api: {
    listGitRepos: vi.fn().mockResolvedValue([
      {
        id: "repo_1",
        provider: "local",
        full_name: "local/core-rag",
        local_path: "/tmp/core-rag",
        remote_url: "",
        is_private: false,
        is_fork: false,
        is_empty: false,
        default_branch: "main",
        last_commit_sha: "abc1234",
        languages_json: { Python: 80, TypeScript: 20 },
        loc_estimate: 2400,
        readme_excerpt: "RAG backend",
        tier: "S",
        tier_reason: "原创工程项目",
        selected_for_deep_read: true,
        deep_read_status: "idle",
        evidence_json: {},
        token_budget_used: 0,
        last_scanned_at: null,
      },
    ]),
    listIngestedAssets: vi.fn().mockResolvedValue([]),
    listFacts: vi.fn().mockResolvedValue([]),
    listConflicts: vi.fn().mockResolvedValue([]),
    inventoryGitRepos: vi.fn().mockResolvedValue([]),
    updateGitSelection: vi.fn().mockResolvedValue([]),
  },
}));

describe("Phase 2 取证与多模态导入界面", () => {
  it("渲染 Git 仓库三段式漏斗并显示 S 级核心分档", async () => {
    render(<GitIngestModal onClose={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText("local/core-rag")).toBeInTheDocument();
    });
    expect(screen.getByText("推荐项目")).toBeInTheDocument();
    expect(screen.getByText("已选择 1 个仓库")).toBeInTheDocument();
  });

  it("渲染多模态导入弹窗并支持切换本地路径直扫模式", async () => {
    render(<FolderIngestModal onClose={() => {}} />);
    expect(screen.getByText("导入本地资料")).toBeInTheDocument();
    fireEvent.click(screen.getByText("扫描本地文件夹"));
    expect(screen.getByPlaceholderText(/输入本地资料目录路径/)).toBeInTheDocument();
  });
});
