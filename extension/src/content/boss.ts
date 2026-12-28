import { bossAdapter } from "../adapters/bossAdapter";
import { setBossSelectorOverrides } from "../adapters/bossSelectors";
import type {
  ApiProxyResponse,
  DiscoveredJobPayload,
  EvaluatedJobCard,
  IncomingReplyPayload,
  OpenerPayload,
  PilotStatusPayload,
} from "../shared/messages";
import {
  CONFIG_STORAGE_KEY,
  clearPendingOpener,
  consumePendingOpener,
  type ExtensionConfig,
  saveConfig,
  savePendingOpener,
} from "../shared/storage";
import { BossOverlay, renderCardBadge } from "./overlay";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function randRange(minMs: number, maxMs: number): number {
  return minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs));
}

async function bgApi<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown
): Promise<ApiProxyResponse<T>> {
  return (await chrome.runtime.sendMessage({
    type: "API_REQUEST",
    method,
    path,
    body,
  })) as ApiProxyResponse<T>;
}

async function notify(title: string, message: string, priority: "normal" | "high" = "high", badgeText = "!") {
  await chrome.runtime.sendMessage({
    type: "NOTIFY_ALERT",
    title,
    message,
    priority,
    badgeText,
  });
}

(async () => {
  const cfgResp = (await chrome.runtime.sendMessage({ type: "GET_CONFIG" })) as {
    config?: ExtensionConfig;
  };
  let config: ExtensionConfig = cfgResp?.config || {
    backendUrl: "http://127.0.0.1:8765",
    workbenchUrl: "",
    pilotToken: "",
    enabled: true,
    autoGreetEnabled: false,
    autoChatEnabled: false,
  };
  if (!config.enabled) return;
  setBossSelectorOverrides(config.selectorOverrides || {});

  // 实时监听弹窗修改开关与选择器热覆写，避免必须手动刷新 Boss 标签页
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes[CONFIG_STORAGE_KEY]) return;
    const next = changes[CONFIG_STORAGE_KEY].newValue as Partial<ExtensionConfig> | undefined;
    if (next && typeof next === "object") {
      config = { ...config, ...next };
      if ("selectorOverrides" in next) {
        setBossSelectorOverrides(config.selectorOverrides || {});
      }
      overlay.addLog(
        `配置已实时更新：自动打招呼=${config.autoGreetEnabled ? "开" : "关"}，自动回复=${config.autoChatEnabled ? "开" : "关"}`
      );
    }
  });

  let patrolling = false;
  let autoChatRunning = false;
  let currentJob: DiscoveredJobPayload | null = null;
  let currentOpener: OpenerPayload | null = null;
  let lastChatMsgKey = "";
  const seenCardKeys = new Set<string>();
  const visitedJobIds = new Set<string>();

  const guardCaptcha = async (): Promise<boolean> => {
    const gate = bossAdapter.detectSecurityGate(document, window.location.href);
    if (!gate.blocked) return false;
    patrolling = false;
    autoChatRunning = false;
    overlay.setCaptcha(gate.reason);
    overlay.addLog(`触发安全验证已暂停：${gate.reason}`);
    await bgApi("POST", "/api/v1/pilot/events/captcha", {
      platform: "boss",
      source_channel: "web",
      page_url: window.location.href,
      note: gate.reason,
    });
    await notify("Boss 安全验证暂停", `${gate.reason}，请手动完成验证后再继续。`, "high", "验");
    return true;
  };

  const refreshStatus = async () => {
    const res = await bgApi<PilotStatusPayload>("GET", "/api/v1/pilot/status?platform=boss");
    if (res.ok && res.data) {
      overlay.setPilotStatus(res.data);
    }
    return res.data || null;
  };

  const scanAndBadgeCards = async () => {
    if (await guardCaptcha()) return;
    if (bossAdapter.detectPageMode(window.location.href) !== "job_list") return;
    const refs = bossAdapter.extractJobCards(document);
    const unseen = refs.filter((r) => {
      const k = r.card.external_job_id || `${r.card.company}|${r.card.title}`;
      return !seenCardKeys.has(k);
    });
    if (unseen.length === 0) return;

    const batch = unseen.slice(0, 30);
    for (const r of batch) {
      seenCardKeys.add(r.card.external_job_id || `${r.card.company}|${r.card.title}`);
    }
    const resp = await bgApi<{ items: EvaluatedJobCard[] }>("POST", "/api/v1/pilot/jobs/evaluate-batch", {
      platform: "boss",
      source_channel: "web",
      items: batch.map((b) => b.card),
    });
    if (!resp.ok || !resp.data) return;

    const items = resp.data.items;
    const BATCH = 20;
    for (let i = 0; i < batch.length; i += BATCH) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          for (let j = i; j < Math.min(batch.length, i + BATCH); j += 1) {
            const ev = items[j];
            if (ev) renderCardBadge(batch[j].element, ev);
          }
          resolve();
        })
      );
    }
  };

  const analyzeCurrentDetail = async (): Promise<DiscoveredJobPayload | null> => {
    const raw = bossAdapter.extractJobDetail(document, window.location.href);
    if (!raw || !raw.jd_text) return null;
    const res = await bgApi<DiscoveredJobPayload>("POST", "/api/v1/pilot/jobs/analyze", {
      platform: "boss",
      source_channel: "web",
      ...raw,
    });
    if (res.ok && res.data) {
      currentJob = res.data;
      currentOpener = null;
      overlay.setCurrentJob(currentJob, null);
      return res.data;
    }
    return null;
  };

  const generateOpenerForCurrent = async (): Promise<OpenerPayload | null> => {
    if (!currentJob) {
      await analyzeCurrentDetail();
    }
    if (!currentJob) return null;
    const res = await bgApi<OpenerPayload>("POST", `/api/v1/pilot/jobs/${currentJob.id}/opener`, {
      tone: "pragmatic",
      use_llm: true,
    });
    if (res.ok && res.data) {
      currentOpener = res.data;
      overlay.setCurrentJob(currentJob, currentOpener);
      overlay.addLog(`已生成开场白：${currentJob.company} · ${currentJob.title}`);
      return res.data;
    }
    overlay.addLog(res.error || "请先在RepoCV工作台设置中配置文本大模型");
    return null;
  };

  const runJobPatrolLoop = async () => {
    while (patrolling) {
      if (await guardCaptcha()) break;
      const st = await refreshStatus();
      if (st && !st.quota.can_auto_greet) {
        patrolling = false;
        overlay.setPatrolling(false);
        overlay.addLog(`已停止自动看岗：${st.quota.block_reason}`);
        break;
      }

      const refs = bossAdapter.extractJobCards(document);
      const next = refs.find((r) => {
        const k = r.card.external_job_id || `${r.card.company}|${r.card.title}`;
        return !visitedJobIds.has(k);
      });
      if (!next) {
        patrolling = false;
        overlay.setPatrolling(false);
        overlay.addLog("当前列表已巡检完毕，可手动翻页后继续");
        break;
      }
      const key = next.card.external_job_id || `${next.card.company}|${next.card.title}`;
      visitedJobIds.add(key);

      next.element.scrollIntoView({ behavior: "smooth", block: "center" });
      next.element.click();
      await sleep(randRange(3200, 5800));
      if (!patrolling || (await guardCaptcha())) break;

      const job = await analyzeCurrentDetail();
      if (!job) continue;

      if (job.filter_status !== "passed") {
        overlay.addLog(`跳过 ${job.company}（${job.filter_reason}）`);
        await sleep(randRange(1200, 2400));
        continue;
      }

      overlay.addLog(`${job.tier}级 ${job.match_score}分 · ${job.company}`);
      const opener = await generateOpenerForCurrent();

      if (config.autoGreetEnabled && opener && opener.should_auto_greet) {
        await savePendingOpener({
          jobId: job.id,
          company: job.company,
          title: job.title,
          openerText: opener.opener_text,
        });
        const clicked = bossAdapter.clickStartChatButton(document);
        if (clicked) {
          let filled = false;
          for (let attempt = 0; attempt < 5; attempt += 1) {
            await sleep(500);
            if (bossAdapter.fillChatInput(document, opener.opener_text)) {
              filled = true;
              break;
            }
          }
          if (filled) {
            await clearPendingOpener();
            await sleep(randRange(800, 1500));
            bossAdapter.clickSendButton(document);
            await bgApi("POST", `/api/v1/pilot/jobs/${job.id}/sync-application`, {
              opener_text: opener.opener_text,
              action_type: "greet_sent",
            });
            overlay.addLog(`已自动打招呼：${job.company}`);
            await refreshStatus();
          } else {
            overlay.addLog(`已缓存开场白，跳转聊天页后将自动填入：${job.company}`);
          }
        }
      }
      await sleep(randRange(5000, 9500));
    }
  };

  const inspectActiveChat = async (allowAutoSend = false) => {
    if (await guardCaptcha()) return;
    if (bossAdapter.detectPageMode(window.location.href) !== "chat") return;
    const snap = bossAdapter.extractActiveChat(document);
    if (!snap || snap.latest_hr_message_key === lastChatMsgKey) return;
    lastChatMsgKey = snap.latest_hr_message_key;

    const resp = await bgApi<IncomingReplyPayload>("POST", "/api/v1/pilot/conversations/incoming", {
      platform: "boss",
      source_channel: "web",
      external_chat_id: snap.external_chat_id,
      company: snap.company,
      job_title: snap.job_title,
      hr_name: snap.hr_name,
      hr_title: snap.hr_title,
      message_text: snap.latest_hr_message,
    });
    if (!resp.ok || !resp.data) return;
    const decision = resp.data;
    overlay.setCurrentChat(decision);
    overlay.addLog(`新消息 ${decision.conversation.hr_name} · ${decision.risk_level.toUpperCase()}`);

    if (decision.risk_level === "red") {
      await notify(
        `Boss 需本人接管：${decision.conversation.company}`,
        decision.risk_reason,
        "high",
        "停"
      );
      return;
    }

    if (allowAutoSend && config.autoChatEnabled && decision.auto_send_allowed && decision.bubbles.length > 0) {
      const waitSec = Math.max(8, Math.min(45, decision.recommended_delay_sec || 15));
      overlay.addLog(`常规消息将在 ${waitSec}s 后自动回复`);
      await sleep(waitSec * 1000);
      if (!autoChatRunning || (await guardCaptcha())) return;

      for (let i = 0; i < decision.bubbles.length; i += 1) {
        const bub = decision.bubbles[i];
        if (bossAdapter.fillChatInput(document, bub)) {
          await sleep(800);
          bossAdapter.clickSendButton(document);
        }
        if (i < decision.bubbles.length - 1) await sleep(3200);
      }
      await bgApi("POST", `/api/v1/pilot/conversations/${decision.conversation.id}/reply`, {
        content: decision.bubbles.join(" "),
        delivery_status: "auto_sent",
      });
      overlay.addLog(`已自动回复常规消息：${decision.conversation.hr_name}`);
    }
  };

  const runChatPatrolLoop = async () => {
    while (autoChatRunning) {
      if (await guardCaptcha()) break;
      const unread = bossAdapter.extractUnreadChatItems(document);
      if (unread.length > 0) {
        unread[0].element.click();
        await sleep(randRange(1800, 3000));
        await inspectActiveChat(true);
      } else {
        await inspectActiveChat(true);
      }
      await sleep(randRange(45000, 85000));
    }
  };

  const overlay = new BossOverlay({
    onTogglePatrol: () => {
      patrolling = !patrolling;
      overlay.setPatrolling(patrolling);
      if (patrolling) {
        void runJobPatrolLoop();
      }
    },
    onToggleAutoChat: () => {
      autoChatRunning = !autoChatRunning;
      overlay.setAutoChat(autoChatRunning);
      if (autoChatRunning) {
        void runChatPatrolLoop();
      }
    },
    onRegenOpener: () => {
      void generateOpenerForCurrent();
    },
    onFillText: (text) => {
      const ok = bossAdapter.fillChatInput(document, text);
      overlay.addLog(ok ? "已填入输入框，请确认后发送" : "未找到输入框，请先点开聊天框");
    },
    onSendGreet: () => {
      void (async () => {
        const op = currentOpener || (await generateOpenerForCurrent());
        if (!op) return;
        if (currentJob) {
          await savePendingOpener({
            jobId: currentJob.id,
            company: currentJob.company,
            title: currentJob.title,
            openerText: op.opener_text,
          });
        }
        bossAdapter.clickStartChatButton(document);
        let ok = false;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          await sleep(500);
          if (bossAdapter.fillChatInput(document, op.opener_text)) {
            ok = true;
            break;
          }
        }
        if (ok) {
          await clearPendingOpener();
          overlay.addLog("已填入开场白，请核对后点击发送");
        } else {
          overlay.addLog("已暂存开场白，跳转到聊天页后会自动填入");
        }
      })();
    },
    onSyncApp: () => {
      if (!currentJob) return;
      void bgApi("POST", `/api/v1/pilot/jobs/${currentJob.id}/sync-application`, {
        opener_text: currentOpener?.opener_text || currentJob.opener_draft,
        action_type: "greet_sent",
      }).then(async () => {
        overlay.addLog(`已同步投递看板：${currentJob?.company}`);
        await refreshStatus();
      });
    },
    onFallbackAnalyzeJd: (jdText) => {
      void bgApi<DiscoveredJobPayload>("POST", "/api/v1/pilot/jobs/analyze", {
        platform: "boss",
        source_channel: "web",
        company: "粘贴评估岗位",
        title: "目标岗位",
        jd_text: jdText,
      }).then((res) => {
        if (res.ok && res.data) {
          currentJob = res.data;
          overlay.setTab("job");
          overlay.setCurrentJob(currentJob, null);
          void generateOpenerForCurrent();
        }
      });
    },
    onFallbackAnalyzeHr: (hrMsg) => {
      void bgApi<IncomingReplyPayload>("POST", "/api/v1/pilot/conversations/incoming", {
        platform: "boss",
        source_channel: "web",
        company: "粘贴会话",
        job_title: "目标岗位",
        hr_name: "HR",
        message_text: hrMsg,
      }).then((res) => {
        if (res.ok && res.data) {
          overlay.setCurrentChat(res.data);
        }
      });
    },
    onMarkReplied: (convId, content) => {
      void bgApi("POST", `/api/v1/pilot/conversations/${convId}/reply`, {
        content,
        delivery_status: "manual_sent",
      }).then(() => overlay.addLog("已标记为人工已回复"));
    },
    onSelfCheckSelectors: () => {
      const report = bossAdapter.runSelectorSelfCheck(document, window.location.href);
      const lines = [
        `页面类型：${report.pageMode}`,
        ...report.items.map((it) => `${it.ok ? "✓" : "✗"} ${it.label}：命中 ${it.matchedCount} 个`),
      ];
      overlay.setSelfCheckResults(lines);
    },
    onSaveSelectorOverrides: (rawJson) => {
      void (async () => {
        try {
          const parsed = JSON.parse(rawJson) as Record<string, string[]>;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            overlay.setSelfCheckResults(["JSON 格式须为对象，例如 {\"jobCard\": [\".new-card\"]}" ]);
            return;
          }
          setBossSelectorOverrides(parsed);
          config = await saveConfig({ selectorOverrides: parsed });
          overlay.setSelectorOverridesDraft(rawJson);
          const report = bossAdapter.runSelectorSelfCheck(document, window.location.href);
          overlay.setSelfCheckResults([
            "已保存热覆写并重检：",
            `页面类型：${report.pageMode}`,
            ...report.items.map((it) => `${it.ok ? "✓" : "✗"} ${it.label}：命中 ${it.matchedCount} 个`),
          ]);
        } catch {
          overlay.setSelfCheckResults(["JSON 解析失败，请检查引号与逗号格式"]);
        }
      })();
    },
    onResetSelectorOverrides: () => {
      void (async () => {
        setBossSelectorOverrides({});
        config = await saveConfig({ selectorOverrides: {} });
        overlay.setSelectorOverridesDraft("");
        const report = bossAdapter.runSelectorSelfCheck(document, window.location.href);
        overlay.setSelfCheckResults([
          "已恢复默认选择器并重检：",
          `页面类型：${report.pageMode}`,
          ...report.items.map((it) => `${it.ok ? "✓" : "✗"} ${it.label}：命中 ${it.matchedCount} 个`),
        ]);
      })();
    },
  });

  if (config.selectorOverrides && Object.keys(config.selectorOverrides).length > 0) {
    overlay.setSelectorOverridesDraft(JSON.stringify(config.selectorOverrides, null, 2));
  }

  const tryApplyPendingOpener = async () => {
    if (bossAdapter.detectPageMode(window.location.href) !== "chat") return;
    const snap = bossAdapter.extractActiveChat(document);
    const pending = await consumePendingOpener(snap?.company || undefined);
    if (!pending) return;
    await sleep(400);
    if (bossAdapter.fillChatInput(document, pending.openerText)) {
      overlay.addLog(`已自动填入跨页开场白：${pending.company}`);
    }
  };

  // 初始化与 DOM 节流监听
  const mode = bossAdapter.detectPageMode(window.location.href);
  overlay.setTab(mode === "chat" ? "chat" : "job");
  await refreshStatus();
  if (mode === "job_list") {
    void scanAndBadgeCards();
  } else if (mode === "job_detail") {
    void analyzeCurrentDetail();
  } else if (mode === "chat") {
    void tryApplyPendingOpener();
    void inspectActiveChat(false);
  }

  let timer: number | undefined;
  const observer = new MutationObserver(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const m = bossAdapter.detectPageMode(window.location.href);
      if (m === "job_list") void scanAndBadgeCards();
      else if (m === "chat" && !autoChatRunning) void inspectActiveChat(false);
    }, 650);
  });
  observer.observe(document.body, { childList: true, subtree: true });
})();
