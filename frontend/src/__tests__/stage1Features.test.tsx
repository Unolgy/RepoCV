import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { maskResumeDocument } from "../engine/privacyMask";
import { diffResumeDocuments } from "../engine/versionDiff";
import { ResumeRenderer } from "../engine/ResumeRenderer";
import { LOCAL_TEMPLATES } from "../engine/templateLoader";
import type { ResumeDocument } from "../types/resume";

const baseDoc: ResumeDocument = {
  schema_version: "1.0",
  basics: {
    name: "周屿安",
    target_role: "后端开发工程师",
    phone: "139-0000-4612",
    email: "zhouyuan.dev@example.com",
    location: "杭州",
    status_line: "2026 届本科",
    links: [{ label: "GitHub", display: "github.com/zhouyuan-lab", url: "https://github.com/zhouyuan-lab" }],
    extra_fields: [{ label: "微信", display: "zhouyuan_wx", url: "" }],
    photo_asset_id: "photo_123",
    fact_refs: [],
  },
  modules: [
    {
      id: "mod_edu",
      type: "education",
      title: "教育背景",
      visible: true,
      order: 0,
      content: "",
      fact_refs: [],
      items: [
        {
          id: "edu_1",
          title: "",
          subtitle: "",
          role: "",
          date_range: "2022.09 - 2026.06",
          school: "哈佛大学",
          tags: [],
          major: "26 计算机科学技术",
          degree: "本科",
          detail: "GPA 3.69 / 4.0",
          category: "",
          skills_text: "",
          link_display: "",
          link_url: "",
          summary: "",
          bullets: [],
          fact_refs: [],
        },
      ],
    },
    {
      id: "mod_exp",
      type: "experience",
      title: "实习经历",
      visible: true,
      order: 1,
      content: "",
      fact_refs: [],
      items: [
        {
          id: "exp_1",
          title: "明澜数据科技",
          subtitle: "",
          role: "研发实习生",
          date_range: "2025.06 - 2025.09",
          school: "",
          tags: [],
          major: "",
          degree: "",
          detail: "",
          category: "",
          skills_text: "",
          link_display: "",
          link_url: "",
          summary: "",
          bullets: [
            {
              id: "b1",
              text: "将查询 P95 从 3.4s 降至 **280ms**",
              fact_refs: [],
              has_unconfirmed: false,
              slop_warnings: [],
            },
          ],
          fact_refs: [],
        },
      ],
    },
  ],
  style: { ...LOCAL_TEMPLATES[0].default_style },
};

describe("Stage 1 新能力测试（隐私脱敏、版本对比、画布双击直编）", () => {
  it("maskResumeDocument 默认脱敏联系方式，开启身份脱敏后隐去姓名学校公司且不改原对象", () => {
    const basicMasked = maskResumeDocument(baseDoc, false);
    expect(basicMasked.basics.phone).toBe("139-****-4612");
    expect(basicMasked.basics.email).toBe("z***@example.com");
    expect(basicMasked.basics.links[0].display).toBe("***");
    expect(basicMasked.basics.links[0].url).toBe("");
    expect(basicMasked.basics.extra_fields?.[0].display).toBe("***");
    expect(basicMasked.basics.name).toBe("周屿安");
    expect(basicMasked.modules[0].items[0].school).toBe("哈佛大学");

    const fullMasked = maskResumeDocument(baseDoc, true);
    expect(fullMasked.basics.name).toBe("周某");
    expect(fullMasked.basics.photo_asset_id).toBeNull();
    expect(fullMasked.modules[0].items[0].school).toBe("某知名高校");
    expect(fullMasked.modules[1].items[0].title).toBe("某科技公司 A");

    // 原始对象保持完好
    expect(baseDoc.basics.phone).toBe("139-0000-4612");
    expect(baseDoc.basics.name).toBe("周屿安");
    expect(baseDoc.basics.photo_asset_id).toBe("photo_123");
  });

  it("diffResumeDocuments 准确识别字段修改、新增模块与条目差异", () => {
    const targetDoc: ResumeDocument = JSON.parse(JSON.stringify(baseDoc));
    targetDoc.basics.target_role = "AI Agent 工程师";
    targetDoc.modules[1].items[0].bullets[0].text = "重构检索链路至 **180ms**";
    targetDoc.modules.push({
      id: "mod_summary",
      type: "summary",
      title: "个人简介",
      visible: true,
      order: 2,
      content: "专注 AI 应用工程化",
      fact_refs: [],
      items: [],
    });

    const diff = diffResumeDocuments(baseDoc, targetDoc);
    expect(diff.changedCount).toBe(2);
    expect(diff.onlyTargetCount).toBe(1);
    const roleDiff = diff.basicsDiffs.find((d) => d.key === "target_role");
    expect(roleDiff?.status).toBe("modified");
    const summaryDiff = diff.moduleDiffs.find((m) => m.key === "mod_summary");
    expect(summaryDiff?.status).toBe("only_in_target");
  });

  it("ResumeRenderer 支持双击项目要点原地修改并提交回调", () => {
    const onInlineEdit = vi.fn();
    const { container } = render(
      <ResumeRenderer doc={baseDoc} onInlineEdit={onInlineEdit} />
    );

    const bulletSpan = container.querySelector(".rc-bullets li .rc-inline-editable");
    expect(bulletSpan).toBeTruthy();
    fireEvent.doubleClick(bulletSpan!);

    const textarea = container.querySelector(".rc-inline-edit-textarea") as HTMLTextAreaElement | null;
    expect(textarea).toBeTruthy();
    expect(textarea?.value).toBe("将查询 P95 从 3.4s 降至 **280ms**");

    fireEvent.change(textarea!, { target: { value: "将查询 P95 从 3.4s 降至 **210ms**" } });
    fireEvent.keyDown(textarea!, { key: "Enter", ctrlKey: true });

    expect(onInlineEdit).toHaveBeenCalledTimes(1);
    expect(onInlineEdit).toHaveBeenCalledWith(
      { kind: "bullet", moduleId: "mod_exp", entryId: "exp_1", bulletId: "b1" },
      "将查询 P95 从 3.4s 降至 **210ms**"
    );
  });
});
