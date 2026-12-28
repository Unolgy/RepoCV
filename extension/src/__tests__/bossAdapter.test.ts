// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bossAdapter, extractJobIdFromUrl } from "../adapters/bossAdapter";
import { setBossSelectorOverrides } from "../adapters/bossSelectors";

describe("bossAdapter", () => {
  it("detects page modes accurately", () => {
    expect(bossAdapter.detectPageMode("https://www.zhipin.com/web/geek/job?query=AI")).toBe("job_list");
    expect(bossAdapter.detectPageMode("https://www.zhipin.com/job_detail/abc123.html")).toBe("job_detail");
    expect(bossAdapter.detectPageMode("https://www.zhipin.com/web/geek/chat")).toBe("chat");
    expect(bossAdapter.detectPageMode("https://www.zhipin.com/")).toBe("other");
    expect(extractJobIdFromUrl("https://www.zhipin.com/job_detail/xyz_99.html?ka=1")).toBe("xyz_99");
  });

  it("triggers circuit breaker on security/CAPTCHA gates", () => {
    const doc = document.implementation.createHTMLDocument("verify");
    expect(
      bossAdapter.detectSecurityGate(doc, "https://www.zhipin.com/web/user/safe/verify-slider").blocked
    ).toBe(true);

    const panel = doc.createElement("div");
    panel.className = "geetest_panel";
    doc.body.appendChild(panel);
    expect(bossAdapter.detectSecurityGate(doc, "https://www.zhipin.com/web/geek/job").blocked).toBe(true);

    doc.body.innerHTML = "<p>请完成安全验证后继续访问</p>";
    expect(bossAdapter.detectSecurityGate(doc, "https://www.zhipin.com/web/geek/job").blocked).toBe(true);
  });

  it("extracts job cards and detail JD cleanly", () => {
    document.body.innerHTML = `
      <ul>
        <li class="job-card-box" data-jid="j001">
          <a class="job-card-left" href="/job_detail/j001.html">
            <span class="job-name">AI 应用工程师</span>
            <span class="job-salary">22-35K</span>
            <span class="company-location">杭州</span>
          </a>
          <span class="boss-name">星云科技</span>
          <span class="boss-online-tag">刚刚活跃</span>
          <ul class="tag-list"><li>Python</li><li>LangGraph</li></ul>
        </li>
      </ul>
      <div class="job-detail-box">
        <div class="job-name">AI 应用工程师</div>
        <div class="job-salary">22-35K</div>
        <div class="boss-info-attr">星云科技·技术部</div>
        <div class="job-area">杭州</div>
        <div class="job-detail-body"><div class="desc">负责 Python FastAPI 与 LangGraph 智能体研发。</div></div>
        <div class="job-boss-info"><span class="name">林女士 · HR</span><span class="boss-active-time">刚刚活跃</span></div>
      </div>
      <div class="sider-company">
        <div class="company-info">专注企业级研发效能平台与可观测性产品，服务千余家科技企业。</div>
      </div>
    `;
    const cards = bossAdapter.extractJobCards(document);
    expect(cards.length).toBe(1);
    expect(cards[0].card.external_job_id).toBe("j001");
    expect(cards[0].card.title).toBe("AI 应用工程师");
    expect(cards[0].card.tags).toEqual(["Python", "LangGraph"]);

    const detail = bossAdapter.extractJobDetail(document, "https://www.zhipin.com/job_detail/j001.html");
    expect(detail?.company).toBe("星云科技");
    expect(detail?.jd_text).toContain("FastAPI");
    expect(detail?.company_intro).toContain("企业级研发效能平台");
  });

  it("extracts latest incoming HR message and fills chat inputs", () => {
    document.body.innerHTML = `
      <div class="chat-conversation">
        <div class="base-info">
          <span class="name">张工</span>
          <span class="base-title">云端科技 · 技术总监</span>
        </div>
        <div class="position-content"><span class="position-name">Go 后端开发</span></div>
        <ul>
          <li class="message-item item-friend"><div class="text">你好，能介绍下链路追踪项目吗？</div></li>
          <li class="message-item item-myself"><div class="text">好的，我整理一下发您。</div></li>
        </ul>
      </div>
      <div id="chat-input" contenteditable="true"></div>
    `;
    const snap = bossAdapter.extractActiveChat(document);
    expect(snap).not.toBeNull();
    expect(snap?.hr_name).toBe("张工");
    expect(snap?.latest_hr_message).toBe("你好，能介绍下链路追踪项目吗？");

    const ok = bossAdapter.fillChatInput(document, "这是纯文本回复");
    expect(ok).toBe(true);
    expect(document.getElementById("chat-input")?.textContent).toBe("这是纯文本回复");
  });

  it("runs DOM selector self-check for chat and job_detail pages", () => {
    document.body.innerHTML = `
      <div class="chat-conversation">
        <div class="base-info"><span class="name">李女士</span></div>
        <ul><li class="message-item item-friend"><div class="text">你好</div></li></ul>
      </div>
      <div id="chat-input" contenteditable="true"></div>
      <button class="btn-send">发送</button>
    `;
    const chatCheck = bossAdapter.runSelectorSelfCheck(
      document,
      "https://www.zhipin.com/web/geek/chat"
    );
    expect(chatCheck.pageMode).toBe("chat");
    expect(chatCheck.items.every((item) => item.ok && item.matchedCount > 0)).toBe(true);

    document.body.innerHTML = `
      <div class="job-detail-box">
        <div class="job-name">后端工程师</div>
        <div class="job-detail-body"><div class="desc">负责服务端研发</div></div>
      </div>
      <div class="sider-company"><div class="company-info">公司简介</div></div>
      <a class="btn-startchat">立即沟通</a>
    `;
    const detailCheck = bossAdapter.runSelectorSelfCheck(
      document,
      "https://www.zhipin.com/job_detail/abc.html"
    );
    expect(detailCheck.pageMode).toBe("job_detail");
    expect(detailCheck.items.every((item) => item.ok)).toBe(true);
  });

  it("applies and resets hot selector overrides without rebuild", () => {
    document.body.innerHTML = `
      <ul>
        <li class="custom-boss-card">
          <span class="custom-title">热覆写测试岗位</span>
          <span class="boss-name">新星科技</span>
        </li>
      </ul>
    `;
    try {
      expect(bossAdapter.extractJobCards(document).length).toBe(0);
      setBossSelectorOverrides({
        jobCard: [".custom-boss-card"],
        cardTitle: [".custom-title"],
      });
      const cards = bossAdapter.extractJobCards(document);
      expect(cards.length).toBe(1);
      expect(cards[0].card.title).toBe("热覆写测试岗位");

      const check = bossAdapter.runSelectorSelfCheck(
        document,
        "https://www.zhipin.com/web/geek/job"
      );
      const cardItem = check.items.find((it) => it.key === "jobCard");
      expect(cardItem?.ok).toBe(true);
      expect(cardItem?.matchedCount).toBe(1);
    } finally {
      setBossSelectorOverrides({});
    }
    expect(bossAdapter.extractJobCards(document).length).toBe(0);
  });

  it("validates built dist/manifest.json assets exist", () => {
    const distDir = resolve(__dirname, "../../dist");
    const manifestPath = resolve(distDir, "manifest.json");
    if (!existsSync(manifestPath)) return;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
      icons: Record<string, string>;
      background: { service_worker: string };
      action: { default_popup: string };
      content_scripts: Array<{ js: string[] }>;
    };
    for (const p of Object.values(manifest.icons)) {
      expect(existsSync(resolve(distDir, p))).toBe(true);
    }
    expect(existsSync(resolve(distDir, manifest.background.service_worker))).toBe(true);
    expect(existsSync(resolve(distDir, manifest.action.default_popup))).toBe(true);
    for (const cs of manifest.content_scripts) {
      for (const f of cs.js) {
        expect(existsSync(resolve(distDir, f))).toBe(true);
      }
    }
  });
});
