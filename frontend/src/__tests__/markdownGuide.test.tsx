import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MarkdownGuideModal } from "../components/modals/MarkdownGuideModal";

describe("MarkdownGuideModal 写作教程弹窗", () => {
  it("渲染编辑框语法、在线沙盒并支持切换至标准 .md 模板对照预览与常见避坑", () => {
    render(<MarkdownGuideModal onClose={() => {}} />);

    expect(screen.getByText("Markdown 简历写作教程")).toBeInTheDocument();
    expect(screen.getByText("加粗核心关键词与结果数字")).toBeInTheDocument();

    // 在线试写沙盒实时渲染
    const sandbox = screen.getByTestId("md-sandbox-input");
    fireEvent.change(sandbox, { target: { value: "引入 **Redis** 降低延迟" } });
    const preview = screen.getByTestId("md-sandbox-preview");
    expect(preview.querySelector("strong")?.textContent).toBe("Redis");

    // 标准模板左右对照预览与导入按钮
    fireEvent.click(screen.getByText("标准 .md 模板"));
    expect(screen.getByText("下载 个人简历模板.md")).toBeInTheDocument();
    expect(screen.getByTestId("md-template-preview")).toBeInTheDocument();
    expect(screen.getByTestId("md-guide-import-btn")).toBeInTheDocument();

    // 常见避坑
    fireEvent.click(screen.getByText("常见避坑"));
    expect(screen.getByText("星号内侧不要多打空格")).toBeInTheDocument();
    expect(screen.getByText("导出前清零待确认标记")).toBeInTheDocument();
  });
});
