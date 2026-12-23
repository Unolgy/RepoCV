import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ChatMarkdown } from "../components/common/ChatMarkdown";

describe("ChatMarkdown", () => {
  it("renders bold, inline code, and bullets cleanly without raw markdown markers", () => {
    const sample = [
      "当前内容检查得分 **100 分**，已检测到核心栈 `FastAPI`。",
      "",
      "- **第一条**：缩短冗长描述",
      "1. 使用量化结果收尾",
    ].join("\n");

    const { container } = render(<ChatMarkdown text={sample} />);
    const strongs = container.querySelectorAll("strong");
    const codes = container.querySelectorAll("code");

    expect(strongs.length).toBeGreaterThanOrEqual(2);
    expect(strongs[0].textContent).toBe("100 分");
    expect(codes.length).toBe(1);
    expect(codes[0].textContent).toBe("FastAPI");

    // 页面可见文本中不得残留裸 ** 或 ` 符号
    expect(container.textContent).not.toContain("**");
    expect(container.textContent).not.toContain("`");
  });

  it("renders fenced code blocks and headings safely", () => {
    const sample = "### 排查步骤\n```bash\nuvicorn app.main:app\n```";
    const { container } = render(<ChatMarkdown text={sample} />);
    expect(container.querySelector("pre code")?.textContent).toBe("uvicorn app.main:app");
    expect(container.textContent).not.toContain("```");
    expect(container.textContent).not.toContain("###");
  });
});
