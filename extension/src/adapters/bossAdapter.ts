import type { RawBossJobCard } from "../shared/messages";
import { getBossSelectors } from "./bossSelectors";
import type {
  ActiveChatSnapshot,
  JobCardRef,
  PageMode,
  PlatformAdapter,
  UnreadChatItem,
} from "./types";

function queryFirst(root: ParentNode, selectors: readonly string[]): HTMLElement | null {
  for (const sel of selectors) {
    try {
      const el = root.querySelector<HTMLElement>(sel);
      if (el) return el;
    } catch {
      // ignore invalid selector
    }
  }
  return null;
}

function queryAllFirst(root: ParentNode, selectors: readonly string[]): HTMLElement[] {
  for (const sel of selectors) {
    try {
      const list = Array.from(root.querySelectorAll<HTMLElement>(sel));
      if (list.length > 0) return list;
    } catch {
      // ignore
    }
  }
  return [];
}

function cleanText(el: Element | null | undefined): string {
  return (el?.textContent || "").replace(/\s+/g, " ").trim();
}

export function extractJobIdFromUrl(url: string): string {
  const m = (url || "").match(/\/job_detail\/([A-Za-z0-9_-]+)\.html/i);
  if (m) return m[1];
  const jid = (url || "").match(/[?&](?:jid|encryptJobId|jobId)=([A-Za-z0-9_-]+)/i);
  return jid ? jid[1] : "";
}

function simpleHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i += 1) {
    h = ((h << 5) + h) ^ input.charCodeAt(i);
  }
  return (h >>> 0).toString(36);
}

export const bossAdapter: PlatformAdapter = {
  platform: "boss",

  detectPageMode(url: string): PageMode {
    const u = (url || "").toLowerCase();
    if (u.includes("/web/geek/chat") || u.includes("/web/boss/chat")) return "chat";
    if (u.includes("/job_detail/")) return "job_detail";
    if (u.includes("/web/geek/job") || u.includes("/web/geek/jobs")) return "job_list";
    return "other";
  },

  detectSecurityGate(doc: Document, url: string): { blocked: boolean; reason: string } {
    const lowUrl = (url || "").toLowerCase();
    for (const hint of getBossSelectors("securityUrlHints")) {
      if (lowUrl.includes(hint)) {
        return { blocked: true, reason: `检测到安全验证页面（${hint}）` };
      }
    }
    for (const sel of getBossSelectors("securityGate")) {
      const el = doc.querySelector<HTMLElement>(sel);
      if (el) {
        return { blocked: true, reason: "检测到滑块或人机验证弹窗" };
      }
    }
    const bodyText = (doc.body?.innerText || doc.body?.textContent || "").slice(0, 1200);
    for (const phrase of getBossSelectors("securityTextHints")) {
      if (bodyText.includes(phrase)) {
        return { blocked: true, reason: `页面提示：${phrase}` };
      }
    }
    return { blocked: false, reason: "" };
  },

  extractJobCards(doc: Document): JobCardRef[] {
    const els = queryAllFirst(doc, getBossSelectors("jobCard"));
    const refs: JobCardRef[] = [];
    for (const el of els) {
      const title = cleanText(queryFirst(el, getBossSelectors("cardTitle")));
      if (!title) continue;
      const salary_raw = cleanText(queryFirst(el, getBossSelectors("cardSalary")));
      const company = cleanText(queryFirst(el, getBossSelectors("cardCompany")));
      const city = cleanText(queryFirst(el, getBossSelectors("cardCity")));
      const linkEl = queryFirst(el, getBossSelectors("cardLink")) as HTMLAnchorElement | null;
      const href = linkEl?.getAttribute("href") || "";
      const job_url = href.startsWith("http")
        ? href
        : href
        ? `https://www.zhipin.com${href}`
        : "";
      const extId =
        el.dataset.jid ||
        el.getAttribute("data-job-id") ||
        extractJobIdFromUrl(job_url) ||
        "";
      const tagEls = queryAllFirst(el, getBossSelectors("cardTags"));
      const tags = tagEls.map((t) => cleanText(t)).filter(Boolean).slice(0, 10);
      const hr_active_text = cleanText(queryFirst(el, getBossSelectors("cardHrActive")));
      const hrRaw = cleanText(queryFirst(el, getBossSelectors("cardHrName")));

      refs.push({
        element: el,
        card: {
          external_job_id: extId,
          company: company || "未识别公司",
          title,
          city,
          salary_raw,
          hr_name: hrRaw && hrRaw !== company ? hrRaw.split("·")[0].trim() : "",
          hr_title: "",
          hr_active_text,
          tags,
          job_url,
          jd_text: "",
        },
      });
    }
    return refs;
  },

  extractJobDetail(doc: Document, url: string): RawBossJobCard | null {
    const container = queryFirst(doc, getBossSelectors("detailContainer")) || doc.body;
    if (!container) return null;
    const title = cleanText(queryFirst(container, getBossSelectors("detailTitle"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailTitle")));
    const jd_text = cleanText(queryFirst(container, getBossSelectors("detailJd"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailJd")));
    if (!title && !jd_text) return null;

    const salary_raw = cleanText(queryFirst(container, getBossSelectors("detailSalary"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailSalary")));
    const companyRaw = cleanText(queryFirst(container, getBossSelectors("detailCompany"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailCompany")));
    const company_intro = (
      cleanText(queryFirst(container, getBossSelectors("detailCompanyIntro"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailCompanyIntro")))
    ).slice(0, 600);
    const city = cleanText(queryFirst(container, getBossSelectors("detailCity"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailCity")));
    const hrRaw = cleanText(queryFirst(container, getBossSelectors("detailHrName"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailHrName")));
    const hr_active_text = cleanText(queryFirst(container, getBossSelectors("detailHrActive"))) ||
      cleanText(queryFirst(doc, getBossSelectors("detailHrActive")));

    const hrParts = hrRaw.split(/[·\s]+/).filter(Boolean);
    return {
      external_job_id: extractJobIdFromUrl(url),
      company: companyRaw.split("·")[0].trim() || "未识别公司",
      company_intro,
      title: title || "未识别岗位",
      city,
      salary_raw,
      hr_name: hrParts[0] || "",
      hr_title: hrParts.slice(1).join(" "),
      hr_active_text,
      tags: [],
      job_url: url,
      jd_text,
    };
  },

  extractActiveChat(doc: Document): ActiveChatSnapshot | null {
    const conv = queryFirst(doc, getBossSelectors("chatConversation"));
    if (!conv) return null;

    const hrRaw = cleanText(queryFirst(doc, getBossSelectors("chatHeaderName")));
    const compRaw = cleanText(queryFirst(doc, getBossSelectors("chatHeaderCompany")));
    const job_title = cleanText(queryFirst(doc, getBossSelectors("chatHeaderJob")));
    const items = queryAllFirst(conv, getBossSelectors("chatMessageItem"));

    let latestHrText = "";
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const it = items[i];
      const isSelf = getBossSelectors("chatSelfMarker").some((s) => it.matches(s) || Boolean(it.querySelector(s)));
      if (isSelf) continue;
      const isFriend = getBossSelectors("chatFriendMarker").some((s) => it.matches(s) || Boolean(it.querySelector(s)));
      if (!isFriend && items.length > 0 && it.className.includes("myself")) continue;
      const txt = cleanText(queryFirst(it, getBossSelectors("chatMessageText"))) || cleanText(it);
      if (txt) {
        latestHrText = txt;
        break;
      }
    }

    if (!latestHrText) return null;

    const compParts = compRaw.split(/[·|｜]/).map((s) => s.trim()).filter(Boolean);
    const company = compParts[0] || "";
    const hr_title = compParts.slice(1).join(" ");
    const external_chat_id = `chat_${simpleHash(`${company}|${hrRaw}|${job_title}`)}`;

    return {
      external_chat_id,
      company,
      job_title,
      hr_name: hrRaw,
      hr_title,
      latest_hr_message: latestHrText,
      latest_hr_message_key: `${external_chat_id}:${simpleHash(latestHrText)}`,
    };
  },

  extractUnreadChatItems(doc: Document): UnreadChatItem[] {
    const rows = queryAllFirst(doc, getBossSelectors("chatListItem"));
    const out: UnreadChatItem[] = [];
    for (const el of rows) {
      const badge = queryFirst(el, getBossSelectors("chatUnreadBadge"));
      const rawNum = cleanText(badge);
      const num = rawNum ? parseInt(rawNum, 10) : 0;
      if (num > 0 || (badge && rawNum === "")) {
        out.push({
          element: el,
          unreadCount: Math.max(1, Number.isFinite(num) ? num : 1),
          label: cleanText(el).slice(0, 40),
        });
      }
    }
    return out;
  },

  fillChatInput(doc: Document, text: string): boolean {
    const input = queryFirst(doc, getBossSelectors("chatInput"));
    if (!input) return false;
    input.focus();
    if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
      const setter = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value"
      )?.set;
      if (setter) setter.call(input, text);
      else input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (input.isContentEditable || input.getAttribute("contenteditable") === "true") {
      input.textContent = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    return false;
  },

  clickSendButton(doc: Document): boolean {
    const btn = queryFirst(doc, getBossSelectors("chatSendBtn"));
    if (!btn) return false;
    if (btn.classList.contains("disabled") || (btn as HTMLButtonElement).disabled) {
      return false;
    }
    btn.click();
    return true;
  },

  clickStartChatButton(doc: Document): boolean {
    const btn = queryFirst(doc, getBossSelectors("startChatBtn"));
    if (!btn) return false;
    const txt = cleanText(btn);
    if (txt.includes("继续沟通") || txt.includes("立即沟通") || txt.includes("沟通")) {
      btn.click();
      return true;
    }
    btn.click();
    return true;
  },

  runSelectorSelfCheck(doc: Document, url: string) {
    const pageMode = this.detectPageMode(url);
    const countAny = (selectors: readonly string[]) => {
      for (const sel of selectors) {
        try {
          const n = doc.querySelectorAll(sel).length;
          if (n > 0) return n;
        } catch {
          // ignore
        }
      }
      return 0;
    };

    const specs: Array<[string, string, readonly string[]]> =
      pageMode === "chat"
        ? [
            ["chatConversation", "聊天会话容器", getBossSelectors("chatConversation")],
            ["chatHeaderName", "对方姓名", getBossSelectors("chatHeaderName")],
            ["chatMessageItem", "消息气泡列表", getBossSelectors("chatMessageItem")],
            ["chatInput", "聊天输入框", getBossSelectors("chatInput")],
            ["chatSendBtn", "发送按钮", getBossSelectors("chatSendBtn")],
          ]
        : pageMode === "job_detail"
        ? [
            ["detailContainer", "详情容器", getBossSelectors("detailContainer")],
            ["detailTitle", "岗位标题", getBossSelectors("detailTitle")],
            ["detailJd", "JD 正文", getBossSelectors("detailJd")],
            ["detailCompanyIntro", "公司简介", getBossSelectors("detailCompanyIntro")],
            ["startChatBtn", "沟通按钮", getBossSelectors("startChatBtn")],
          ]
        : [
            ["jobCard", "岗位卡片", getBossSelectors("jobCard")],
            ["detailTitle", "详情标题", getBossSelectors("detailTitle")],
            ["detailJd", "JD 正文", getBossSelectors("detailJd")],
            ["detailCompanyIntro", "公司简介", getBossSelectors("detailCompanyIntro")],
            ["startChatBtn", "沟通按钮", getBossSelectors("startChatBtn")],
          ];

    return {
      pageMode,
      items: specs.map(([key, label, selectors]) => {
        const matchedCount = countAny(selectors);
        return { key, label, matchedCount, ok: matchedCount > 0 };
      }),
    };
  },
};
