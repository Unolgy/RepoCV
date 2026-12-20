import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MarkdownGuideModal } from "../components/modals/MarkdownGuideModal";

describe("MarkdownGuideModal 写作教程弹窗", () => {
  it("渲染编辑框语法并支持切换至标准 .md 模板与常见避坑", () => {
    render(<MarkdownGuideModal onClose={() => {}} />);

    expect(screen.getByText("Markdown 简历写作教程")).toBeInTheDocument();
    expect(screen.getByText("加粗核心关键词与结果数字")).toBeInTheDocument();

    fireEvent.click(screen.getByText("标准 .md 模板"));
    expect(screen.getByText("下载 个人简历模板.md")).toBeInTheDocument();

    fireEvent.click(screen.getByText("常见避坑"));
    expect(screen.getByText("星号内侧不要多打空格")).toBeInTheDocument();
    expect(screen.getByText("导出前清零待确认标记")).toBeInTheDocument();
  });
});
