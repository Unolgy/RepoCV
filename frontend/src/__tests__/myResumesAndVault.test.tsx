import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MyResumesModal } from "../components/modals/MyResumesModal";
import { useResumeStore } from "../store/useResumeStore";
import { api } from "../api/client";

describe("MyResumesModal", () => {
  it("renders saved resumes, duplicates, copies markdown, opens paste panel, and confirms delete", async () => {
    const mockVersions = [
      {
        id: "res_1",
        title: "后端一页版",
        slug: "backend-1p",
        parent_version_id: null,
        target_role: "后端开发",
        target_pages: 1,
        is_master: false,
        template_id: "classic-blue" as const,
        unconfirmed_count: 0,
        anti_slop_score: 96,
        created_at: "2026-12-23T00:00:00Z",
        updated_at: "2026-12-23T01:00:00Z",
      },
      {
        id: "res_2",
        title: "完整母版",
        slug: "master",
        parent_version_id: null,
        target_role: "全栈开发",
        target_pages: 2,
        is_master: true,
        template_id: "minimal-ats" as const,
        unconfirmed_count: 0,
        anti_slop_score: 92,
        created_at: "2026-12-23T00:00:00Z",
        updated_at: "2026-12-23T01:00:00Z",
      },
    ];

    const dupSpy = vi.fn().mockResolvedValue({});
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.spyOn(api, "exportMarkdown").mockResolvedValue("# 测试简历\n");

    useResumeStore.setState({
      versions: mockVersions,
      duplicateVersion: dupSpy,
    });

    const onClose = vi.fn();
    render(<MyResumesModal onClose={onClose} />);

    expect(screen.getByTestId("my-resumes-grid")).toBeTruthy();
    expect(screen.getByText("后端一页版")).toBeTruthy();
    expect(screen.getByText("完整母版")).toBeTruthy();

    // 复制副本
    fireEvent.click(screen.getByTestId("duplicate-resume-res_1"));
    await waitFor(() => expect(dupSpy).toHaveBeenCalledWith("res_1"));

    // 复制全文 Markdown
    fireEvent.click(screen.getByTestId("copy-resume-md-res_1"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("# 测试简历\n"));

    // 粘贴新建面板
    fireEvent.click(screen.getByTestId("my-resumes-paste-btn"));
    expect(screen.getByTestId("my-resumes-paste-panel")).toBeTruthy();

    // 二次确认删除
    fireEvent.click(screen.getByTestId("delete-resume-res_2"));
    expect(screen.getByTestId("confirm-delete-resume-res_2")).toBeTruthy();
  });
});
