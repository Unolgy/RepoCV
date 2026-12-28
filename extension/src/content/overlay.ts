import type {
  DiscoveredJobPayload,
  EvaluatedJobCard,
  IncomingReplyPayload,
  OpenerPayload,
  PilotStatusPayload,
} from "../shared/messages";

export interface OverlayCallbacks {
  onTogglePatrol: () => void;
  onToggleAutoChat: () => void;
  onRegenOpener: () => void;
  onFillText: (text: string) => void;
  onSendGreet: () => void;
  onSyncApp: () => void;
  onFallbackAnalyzeJd: (jdText: string) => void;
  onFallbackAnalyzeHr: (hrMsg: string) => void;
  onMarkReplied: (convId: string, content: string) => void;
  onSelfCheckSelectors: () => void;
  onSaveSelectorOverrides: (rawJson: string) => void;
  onResetSelectorOverrides: () => void;
}

const OVERLAY_CSS = `
  :host { all: initial; font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif; }
  * { box-sizing: border-box; }
  .pill {
    position: fixed; right: 18px; bottom: 22px; z-index: 2147483640;
    background: #0f6eb4; color: #fff; border: none; border-radius: 999px;
    padding: 9px 14px; font-size: 12px; font-weight: 600; cursor: pointer;
    box-shadow: 0 6px 20px rgba(15, 110, 180, 0.35); display: flex; align-items: center; gap: 6px;
  }
  .pill.alert { background: #dc2626; box-shadow: 0 6px 20px rgba(220, 38, 38, 0.4); }
  .panel {
    position: fixed; right: 18px; bottom: 22px; z-index: 2147483640;
    width: 348px; max-height: 78vh; background: #fff; border: 1px solid #cbd5e1;
    border-radius: 14px; box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18);
    display: flex; flex-direction: column; overflow: hidden; color: #0f172a; font-size: 12px;
  }
  .hdr {
    display: flex; align-items: center; justify-content: space-between;
    padding: 9px 12px; border-bottom: 1px solid #e2e8f0; background: #f8fafc;
  }
  .hdr-title { font-weight: 700; font-size: 12.5px; color: #0f172a; display: flex; align-items: center; gap: 6px; }
  .dot { width: 8px; height: 8px; border-radius: 99px; background: #10b981; }
  .dot.run { background: #0f6eb4; }
  .dot.err { background: #dc2626; }
  .min-btn { border: none; background: transparent; cursor: pointer; color: #64748b; font-size: 14px; padding: 2px 6px; }
  .meta-bar { padding: 5px 12px; font-size: 11px; color: #475569; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; }
  .captcha { background: #fef2f2; border-bottom: 1px solid #fecaca; color: #b91c1c; padding: 8px 12px; font-size: 11.5px; font-weight: 600; }
  .tabs { display: flex; border-bottom: 1px solid #e2e8f0; background: #fff; }
  .tab { flex: 1; border: none; background: transparent; padding: 8px 4px; font-size: 11.5px; color: #64748b; cursor: pointer; border-bottom: 2px solid transparent; }
  .tab.active { color: #0f6eb4; font-weight: 600; border-bottom-color: #0f6eb4; }
  .body { padding: 10px 12px; overflow-y: auto; max-height: 52vh; display: flex; flex-direction: column; gap: 8px; }
  .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 9px 10px; background: #fff; }
  .card.red { border-color: #fca5a5; background: #fef2f2; }
  .card.yellow { border-color: #fcd34d; background: #fffbeb; }
  .card.green { border-color: #86efac; background: #f0fdf4; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 5px; font-size: 10.5px; font-weight: 600; }
  .badge.S { background: #dcfce7; color: #166534; }
  .badge.A { background: #e0f2fe; color: #0369a1; }
  .badge.B { background: #f1f5f9; color: #475569; }
  .badge.skip { background: #fee2e2; color: #b91c1c; }
  .badge.llm { background: #dcfce7; color: #166534; }
  .badge.fallback { background: #e2e8f0; color: #475569; }
  .row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 6px; }
  .btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 7px; padding: 5px 9px; font-size: 11px; cursor: pointer; font-weight: 500; }
  .btn:hover { background: #f1f5f9; }
  .btn.pri { background: #0f6eb4; color: #fff; border-color: #0f6eb4; }
  .btn.pri:hover { background: #0c5a94; }
  .btn.dark { background: #0f172a; color: #fff; border-color: #0f172a; }
  .btn.danger { background: #dc2626; color: #fff; border-color: #dc2626; }
  .btn.full { width: 100%; justify-content: center; text-align: center; }
  .draft { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 8px; font-size: 11.5px; line-height: 1.5; color: #1e293b; white-space: pre-wrap; margin-top: 5px; }
  .logs { font-size: 10.5px; color: #64748b; line-height: 1.5; max-height: 110px; overflow-y: auto; }
  textarea { width: 100%; min-height: 68px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px 8px; font-size: 11.5px; font-family: inherit; resize: vertical; }
  .muted { font-size: 10.5px; color: #64748b; }
`;

function esc(s: string): string {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class BossOverlay {
  private host: HTMLElement;
  private shadow: ShadowRoot;
  private cb: OverlayCallbacks;
  private minimized = false;
  private tab: "job" | "chat" | "fallback" = "job";
  private patrolling = false;
  private autoChat = false;
  private statusText = "就绪";
  private captchaReason = "";
  private pilotStatus: PilotStatusPayload | null = null;
  private currentJob: DiscoveredJobPayload | null = null;
  private currentOpener: OpenerPayload | null = null;
  private currentChat: IncomingReplyPayload | null = null;
  private selfCheckLines: string[] = [];
  private selectorOverridesText = "";
  private logs: string[] = [];

  constructor(cb: OverlayCallbacks) {
    this.cb = cb;
    const existing = document.getElementById("repocv-boss-root");
    if (existing) existing.remove();
    this.host = document.createElement("div");
    this.host.id = "repocv-boss-root";
    document.body.appendChild(this.host);
    this.shadow = this.host.attachShadow({ mode: "open" });
    this.render();
  }

  setTab(tab: "job" | "chat" | "fallback") {
    this.tab = tab;
    this.render();
  }

  setPatrolling(v: boolean) {
    this.patrolling = v;
    this.statusText = v ? "自动看岗中" : "已暂停";
    this.render();
  }

  setAutoChat(v: boolean) {
    this.autoChat = v;
    this.render();
  }

  setCaptcha(reason: string) {
    this.captchaReason = reason;
    if (reason) {
      this.patrolling = false;
      this.autoChat = false;
      this.statusText = "风控暂停";
    }
    this.render();
  }

  setPilotStatus(st: PilotStatusPayload | null) {
    this.pilotStatus = st;
    this.render();
  }

  setCurrentJob(job: DiscoveredJobPayload | null, opener: OpenerPayload | null = null) {
    this.currentJob = job;
    this.currentOpener = opener;
    this.render();
  }

  setCurrentChat(chat: IncomingReplyPayload | null) {
    this.currentChat = chat;
    if (chat) this.tab = "chat";
    this.render();
  }

  setSelfCheckResults(lines: string[]) {
    this.selfCheckLines = lines;
    this.render();
  }

  setSelectorOverridesDraft(rawJson: string) {
    this.selectorOverridesText = rawJson;
    this.render();
  }

  addLog(line: string) {
    const time = new Date().toTimeString().slice(0, 5);
    this.logs.unshift(`[${time}] ${line}`);
    if (this.logs.length > 10) this.logs.length = 10;
    this.render();
  }

  private render() {
    if (this.minimized) {
      this.shadow.innerHTML = `<style>${OVERLAY_CSS}</style>
        <button class="pill${this.captchaReason ? " alert" : ""}" id="open-btn">
          RC Boss助手${this.captchaReason ? " · 需验证" : this.patrolling ? " · 自动看岗中" : ""}
        </button>`;
      this.shadow.getElementById("open-btn")?.addEventListener("click", () => {
        this.minimized = false;
        this.render();
      });
      return;
    }

    const q = this.pilotStatus?.quota;
    const quotaText = q
      ? `今日 ${q.today_greeted}/${q.daily_limit} · 本小时 ${q.hour_greeted}/${q.hourly_limit}`
      : "未连接后端";
    const dotCls = this.captchaReason ? "err" : this.patrolling ? "run" : "";

    let bodyHtml = "";
    if (this.tab === "job") {
      const j = this.currentJob;
      const op = this.currentOpener;
      bodyHtml = `
        <button class="btn ${this.patrolling ? "danger" : "pri"} full" id="toggle-patrol">
          ${this.patrolling ? "暂停自动看岗" : "开始自动看岗（打分并准备开场白）"}
        </button>
        ${
          j
            ? `<div class="card">
                <div><span class="badge ${j.tier}">${j.tier === "skip" ? "过滤" : `${j.tier} 级`} · ${j.match_score}分</span>
                  <strong style="margin-left:4px">${esc(j.title)}</strong></div>
                <div class="muted" style="margin-top:3px">${esc(j.company)} ${esc(j.salary_raw)} ${esc(j.city)}</div>
                ${j.recommended_resume_title ? `<div class="muted">推荐简历：${esc(j.recommended_resume_title)}</div>` : ""}
                ${j.filter_reason ? `<div style="color:#b91c1c;font-size:11px;margin-top:3px">${esc(j.filter_reason)}</div>` : ""}
                ${
                  op?.opener_text || j.opener_draft
                    ? `${op?.generation_mode === "llm" ? `<div style="margin-top:5px;"><span class="badge llm">AI生成</span></div>` : ""}<div class="draft">${esc(op?.opener_text || j.opener_draft)}</div>`
                    : ""
                }
                <div class="row">
                  <button class="btn" id="regen-opener">生成开场白</button>
                  <button class="btn dark" id="send-greet">沟通并填入</button>
                  <button class="btn" id="sync-app">入投递看板</button>
                </div>
              </div>`
            : `<div class="card muted">点任意 Boss 岗位卡片即可查看匹配分和开场白，也可以点上方自动看岗。</div>`
        }
        <div class="card">
          <div style="font-weight:600;margin-bottom:3px;font-size:11px;">运行记录</div>
          <div class="logs">${this.logs.length ? this.logs.map((l) => `<div>${esc(l)}</div>`).join("") : "<div>暂无记录</div>"}</div>
        </div>
      `;
    } else if (this.tab === "chat") {
      const c = this.currentChat;
      const riskTitle =
        c?.risk_level === "red"
          ? "已暂停：等你手动回复"
          : c?.risk_level === "yellow"
          ? "建议确认后再发"
          : "常规消息：可直接发送";
      bodyHtml = `
        <button class="btn ${this.autoChat ? "danger" : "pri"} full" id="toggle-autochat">
          ${this.autoChat ? "暂停未读消息监听" : "开启未读消息监听（仅 L3 自动回常规消息）"}
        </button>
        ${
          c
            ? `<div class="card ${c.risk_level}">
                <div style="font-weight:700;">${riskTitle} · ${esc(c.conversation.hr_name)}${c.generation_mode === "llm" ? ` <span class="badge llm" style="margin-left:4px;">AI生成</span>` : ""}</div>
                <div class="muted" style="margin-top:2px;">${esc(c.risk_reason)}</div>
                ${
                  c.recommended_attachment_label
                    ? `<div style="margin-top:4px;font-size:11px;color:#0f6eb4;">建议发送附件：${esc(c.recommended_attachment_label)}</div>`
                    : ""
                }
                ${
                  c.extracted_interview?.raw_time_hint
                    ? `<div style="margin-top:4px;font-size:11px;color:#b91c1c;">约面时间：${esc(c.extracted_interview.raw_time_hint)} ${esc(c.extracted_interview.meeting_tool || "")}</div>`
                    : ""
                }
                ${c.cited_sources.length ? `<div class="muted" style="margin-top:3px;">证据：${esc(c.cited_sources.join(" · "))}</div>` : ""}
              </div>
              ${
                c.reply_options.length === 0
                  ? `<div class="card yellow">${esc(c.ai_error || "请先在RepoCV工作台设置中配置文本大模型。")}</div>`
                  : c.reply_options
                      .map(
                        (opt, idx) => `<div class="card">
                    <div style="font-weight:600;font-size:11px;">${esc(opt.label)}</div>
                    <div class="draft">${esc(opt.content)}</div>
                    <div class="row">
                      <button class="btn pri" data-fill-idx="${idx}">填入输入框</button>
                      <button class="btn" data-copy-idx="${idx}">复制</button>
                      <button class="btn dark" data-mark-idx="${idx}">标记已回</button>
                    </div>
                  </div>`
                      )
                      .join("")
              }`
            : `<div class="card muted">打开任意 Boss 聊天窗口，助手会自动识别 HR/技术主管意图并生成无 Markdown 回复草稿。</div>`
        }
      `;
    } else {
      bodyHtml = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <strong style="font-size:11.5px;">页面选择器自检</strong>
            <button class="btn" id="self-check-btn">自检当前页面</button>
          </div>
          <div class="logs">${this.selfCheckLines.length ? this.selfCheckLines.map((l) => `<div>${esc(l)}</div>`).join("") : "<div>如遇抓不到岗位或输入框，点此自检当前页面匹配情况。</div>"}</div>
        </div>
        <div class="card">
          <div style="font-weight:600;margin-bottom:4px;font-size:11.5px;">选择器热覆写 (JSON)</div>
          <textarea id="selector-overrides" placeholder='{"jobCard":[".new-card"],"chatInput":["#new-input"]}'>${esc(this.selectorOverridesText)}</textarea>
          <div class="row">
            <button class="btn pri" id="save-overrides-btn">保存并重检</button>
            <button class="btn" id="reset-overrides-btn">恢复默认</button>
          </div>
        </div>
        <div class="card">
          <div style="font-weight:600;margin-bottom:4px;">兜底：粘贴岗位 JD 快速评估</div>
          <textarea id="fb-jd" placeholder="如 Boss 页面改版，直接把 JD 粘贴到这里评估并生成开场白..."></textarea>
          <div class="row"><button class="btn pri" id="fb-jd-btn">评估 JD</button></div>
        </div>
        <div class="card">
          <div style="font-weight:600;margin-bottom:4px;">兜底：粘贴 HR 消息分析回复</div>
          <textarea id="fb-hr" placeholder="直接粘贴对方刚发的消息，立刻分析风险并生成回复..."></textarea>
          <div class="row"><button class="btn dark" id="fb-hr-btn">分析回复</button></div>
        </div>
      `;
    }

    this.shadow.innerHTML = `<style>${OVERLAY_CSS}</style>
      <div class="panel">
        <div class="hdr">
          <div class="hdr-title"><span class="dot ${dotCls}"></span>RepoCV Boss 助手 · ${esc(this.statusText)}</div>
          <button class="min-btn" id="min-btn" title="收起">−</button>
        </div>
        <div class="meta-bar">
          <span>${esc(quotaText)}</span>
          <span>${esc(this.pilotStatus?.automation_level || "L2")}</span>
        </div>
        ${this.captchaReason ? `<div class="captcha">检测到安全验证：${esc(this.captchaReason)}。已暂停全部自动操作，请手动完成验证。</div>` : ""}
        <div class="tabs">
          <button class="tab${this.tab === "job" ? " active" : ""}" data-tab="job">岗位匹配</button>
          <button class="tab${this.tab === "chat" ? " active" : ""}" data-tab="chat">HR 对话</button>
          <button class="tab${this.tab === "fallback" ? " active" : ""}" data-tab="fallback">兜底与自检</button>
        </div>
        <div class="body">${bodyHtml}</div>
      </div>`;

    this.shadow.getElementById("min-btn")?.addEventListener("click", () => {
      this.minimized = true;
      this.render();
    });
    this.shadow.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.tab as "job" | "chat" | "fallback";
        this.tab = next;
        this.render();
      });
    });
    this.shadow.getElementById("toggle-patrol")?.addEventListener("click", this.cb.onTogglePatrol);
    this.shadow.getElementById("toggle-autochat")?.addEventListener("click", this.cb.onToggleAutoChat);
    this.shadow.getElementById("regen-opener")?.addEventListener("click", this.cb.onRegenOpener);
    this.shadow.getElementById("send-greet")?.addEventListener("click", this.cb.onSendGreet);
    this.shadow.getElementById("sync-app")?.addEventListener("click", this.cb.onSyncApp);

    if (this.currentChat) {
      const chat = this.currentChat;
      this.shadow.querySelectorAll<HTMLButtonElement>("[data-fill-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const opt = chat.reply_options[Number(btn.dataset.fillIdx)];
          if (opt) this.cb.onFillText(opt.content);
        });
      });
      this.shadow.querySelectorAll<HTMLButtonElement>("[data-copy-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const opt = chat.reply_options[Number(btn.dataset.copyIdx)];
          if (opt) void navigator.clipboard?.writeText(opt.content);
        });
      });
      this.shadow.querySelectorAll<HTMLButtonElement>("[data-mark-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const opt = chat.reply_options[Number(btn.dataset.markIdx)];
          if (opt) this.cb.onMarkReplied(chat.conversation.id, opt.content);
        });
      });
    }

    this.shadow.getElementById("fb-jd-btn")?.addEventListener("click", () => {
      const val = (this.shadow.getElementById("fb-jd") as HTMLTextAreaElement | null)?.value.trim();
      if (val) this.cb.onFallbackAnalyzeJd(val);
    });
    this.shadow.getElementById("fb-hr-btn")?.addEventListener("click", () => {
      const val = (this.shadow.getElementById("fb-hr") as HTMLTextAreaElement | null)?.value.trim();
      if (val) this.cb.onFallbackAnalyzeHr(val);
    });
    this.shadow.getElementById("self-check-btn")?.addEventListener("click", this.cb.onSelfCheckSelectors);
    this.shadow.getElementById("save-overrides-btn")?.addEventListener("click", () => {
      const val = (this.shadow.getElementById("selector-overrides") as HTMLTextAreaElement | null)?.value.trim() || "{}";
      this.cb.onSaveSelectorOverrides(val);
    });
    this.shadow.getElementById("reset-overrides-btn")?.addEventListener("click", this.cb.onResetSelectorOverrides);
  }
}

export function renderCardBadge(cardEl: HTMLElement, item: EvaluatedJobCard) {
  let badge = cardEl.querySelector<HTMLElement>(".repocv-inline-badge");
  if (!badge) {
    badge = document.createElement("div");
    badge.className = "repocv-inline-badge";
    badge.style.cssText =
      "display:inline-flex;align-items:center;gap:6px;margin-top:4px;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:600;line-height:1.4;border:1px solid transparent;";
    cardEl.appendChild(badge);
  }
  if (item.filter_status !== "passed") {
    badge.style.background = "#fef2f2";
    badge.style.color = "#b91c1c";
    badge.style.borderColor = "#fecaca";
    badge.textContent = `RepoCV 已过滤 · ${item.filter_reason || "不符策略"}`;
    cardEl.style.opacity = "0.55";
  } else if (item.tier === "S") {
    badge.style.background = "#f0fdf4";
    badge.style.color = "#166534";
    badge.style.borderColor = "#86efac";
    badge.textContent = `RepoCV S级 · ${item.match_score}分${item.recommended_resume_title ? ` · 推荐：${item.recommended_resume_title}` : ""}`;
    cardEl.style.opacity = "1";
  } else {
    badge.style.background = item.tier === "A" ? "#e0f2fe" : "#f1f5f9";
    badge.style.color = item.tier === "A" ? "#0369a1" : "#475569";
    badge.style.borderColor = item.tier === "A" ? "#bae6fd" : "#cbd5e1";
    badge.textContent = `RepoCV ${item.tier}级 · ${item.match_score}分${item.already_applied ? " · 已投递" : ""}`;
    cardEl.style.opacity = "1";
  }
}
