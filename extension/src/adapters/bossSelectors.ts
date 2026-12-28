/**
 * Boss 直聘 DOM 选择器集中配置（含多级降级链与免重打包热覆写）。
 * 若站点前端改版，可在浮层「兜底与自检」填写覆写 JSON，无需重新构建扩展。
 */
export const BOSS_SELECTORS = {
  // 安全验证 / 滑块验证检测
  securityGate: [
    ".geetest_panel",
    ".geetest_widget",
    ".verify-slider-wrap",
    ".wrap-verify-slider",
    "#captchaBox",
    ".dialog-account-safe",
  ],
  securityUrlHints: ["verify-slider", "safe/verify", "/captcha", "security-check"],
  securityTextHints: ["请完成安全验证", "拖动滑块完成验证", "异常访问行为", "点击进行人机验证"],

  // 岗位列表卡片
  jobCard: [
    "li.job-card-box",
    "li.job-card-wrapper",
    ".job-list-box li",
    ".search-job-result li.job-card-wrapper",
  ],
  cardTitle: [".job-name", "a.job-title", ".title-box a"],
  cardSalary: [".job-salary", ".salary", ".red"],
  cardCompany: [".boss-name", ".company-name a", ".company-name"],
  cardCity: [".company-location", ".job-area", ".job-info span"],
  cardTags: [".tag-list li", ".job-card-footer .tag-list li"],
  cardLink: ["a.job-card-left", "a.job-name", "a[href*='/job_detail/']"],
  cardHrName: [".info-public", ".boss-info .name", ".boss-name"],
  cardHrActive: [".boss-online-tag", ".boss-active-time", ".active-time"],

  // 岗位详情（侧边或独立详情页）
  detailContainer: [".job-detail-box", ".job-detail-container", ".job-detail-body", "#main .job-sec-text"],
  detailTitle: [".job-detail-box .job-name", ".info-primary .name h1", ".job-name"],
  detailSalary: [".job-detail-box .job-salary", ".info-primary .salary", ".salary"],
  detailCompany: [".job-detail-box .boss-info-attr", ".company-info a[title]", ".job-detail-company a"],
  detailCity: [".job-detail-box .job-area", ".text-city", ".job-area"],
  detailJd: [".job-detail-body .desc", ".job-sec-text", ".job-detail-section .desc"],
  detailCompanyIntro: [
    ".sider-company .company-info",
    ".job-sec-text.fold-text",
    ".company-info-box",
    ".sider-company p",
    ".company-desc",
  ],
  detailHrName: [".job-boss-info .name", ".boss-info-wrap .name", ".boss-name"],
  detailHrActive: [".boss-active-time", ".boss-online-tag"],
  startChatBtn: ["a.op-btn-chat", "a.btn-startchat", "button.btn-startchat", "a[ka*='chat']"],

  // 聊天页面
  chatListItem: [".geek-item", ".user-list-content li", ".friend-list li"],
  chatUnreadBadge: [".notice-badge", ".unread-num", ".badge"],
  chatConversation: [".chat-conversation", ".chat-record", ".message-content"],
  chatHeaderName: [".chat-conversation .base-info .name", ".top-info .name", ".boss-name"],
  chatHeaderCompany: [".chat-conversation .base-info .base-title", ".top-info .base-title", ".company-name"],
  chatHeaderJob: [".position-content .position-name", ".job-title", ".chat-position-name"],
  chatMessageItem: [".message-item", "li.item-friend", "li.item-myself"],
  chatFriendMarker: [".item-friend", ".message-item.item-friend", ".friend"],
  chatSelfMarker: [".item-myself", ".myself"],
  chatMessageText: [".text span", ".text", ".msg-content", "p"],
  chatInput: ["#chat-input", ".chat-input", "[contenteditable='true']", "textarea.input-area"],
  chatSendBtn: ["button.btn-send", ".btn-send", "button[type='submit']"],
} as const;

export type BossSelectorKey = keyof typeof BOSS_SELECTORS;
export type BossSelectorOverrides = Partial<Record<BossSelectorKey, string[]>>;

let activeOverrides: BossSelectorOverrides = {};

export function setBossSelectorOverrides(next: Record<string, string[]> | null | undefined): void {
  const cleaned: BossSelectorOverrides = {};
  if (next && typeof next === "object") {
    for (const [key, val] of Object.entries(next)) {
      if (!(key in BOSS_SELECTORS) || !Array.isArray(val)) continue;
      const list = val.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean);
      if (list.length > 0) {
        cleaned[key as BossSelectorKey] = list;
      }
    }
  }
  activeOverrides = cleaned;
}

export function getBossSelectorOverrides(): BossSelectorOverrides {
  return { ...activeOverrides };
}

export function getBossSelectors(key: BossSelectorKey): readonly string[] {
  const defaults = BOSS_SELECTORS[key];
  const custom = activeOverrides[key];
  if (!custom || custom.length === 0) return defaults;
  return Array.from(new Set([...custom, ...defaults]));
}
