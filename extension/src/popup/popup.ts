import type { PilotStatusPayload } from "../shared/messages";
import type { ExtensionConfig } from "../shared/storage";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function refreshStatus() {
  const resp = (await chrome.runtime.sendMessage({
    type: "API_REQUEST",
    method: "GET",
    path: "/api/v1/pilot/status?platform=boss",
  })) as { ok?: boolean; data?: PilotStatusPayload; error?: string };

  const badge = el("conn-badge");
  const text = el("conn-text");
  if (resp?.ok && resp.data) {
    badge.textContent = "已连接";
    badge.classList.add("ok");
    text.textContent = `模式：${resp.data.automation_level} · 正常运行`;
    el("today-stat").textContent = `${resp.data.quota.today_greeted}/${resp.data.quota.daily_limit}`;
    el("hour-stat").textContent = `${resp.data.quota.hour_greeted}/${resp.data.quota.hourly_limit}`;
    el("paused-stat").textContent = String(resp.data.paused_conversation_count);
  } else {
    badge.textContent = "未连接";
    badge.classList.remove("ok");
    text.textContent = resp?.error || "请先配对本地 RepoCV";
  }
}

async function init() {
  const cfgResp = (await chrome.runtime.sendMessage({ type: "GET_CONFIG" })) as {
    config: ExtensionConfig;
  };
  const cfg = cfgResp.config;
  const chkEnabled = el<HTMLInputElement>("chk-enabled");
  const chkGreet = el<HTMLInputElement>("chk-auto-greet");
  const chkChat = el<HTMLInputElement>("chk-auto-chat");
  const inpUrl = el<HTMLInputElement>("inp-url");
  const inpToken = el<HTMLInputElement>("inp-token");

  chkEnabled.checked = cfg.enabled;
  chkGreet.checked = cfg.autoGreetEnabled;
  chkChat.checked = cfg.autoChatEnabled;
  inpUrl.value = cfg.backendUrl;
  inpToken.value = cfg.pilotToken;

  const persistToggle = async () => {
    await chrome.runtime.sendMessage({
      type: "SET_CONFIG",
      patch: {
        enabled: chkEnabled.checked,
        autoGreetEnabled: chkGreet.checked,
        autoChatEnabled: chkChat.checked,
      },
    });
  };
  chkEnabled.addEventListener("change", () => void persistToggle());
  chkGreet.addEventListener("change", () => void persistToggle());
  chkChat.addEventListener("change", () => void persistToggle());

  el("open-boss").addEventListener("click", () => {
    void chrome.tabs.create({ url: "https://www.zhipin.com/web/geek/job" });
  });
  el("open-console").addEventListener("click", () => {
    const target = cfg.workbenchUrl || cfg.backendUrl || "http://127.0.0.1:8765/";
    void chrome.tabs.create({ url: target.endsWith("/") ? target : `${target}/` });
  });

  el("btn-save").addEventListener("click", async () => {
    const hint = el("save-hint");
    hint.textContent = "正在验证连接...";
    const res = (await chrome.runtime.sendMessage({
      type: "PAIR_EXTENSION",
      backendUrl: inpUrl.value.trim() || "http://127.0.0.1:8765",
      pilotToken: inpToken.value.trim(),
    })) as { ok?: boolean; error?: string };
    hint.textContent = res?.ok ? "配对成功 ✓" : `失败：${res?.error || "请检查后端或 Token"}`;
    await refreshStatus();
  });

  await refreshStatus();
}

void init();
