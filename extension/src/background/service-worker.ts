import type { ApiProxyResponse, ExtMessage } from "../shared/messages";
import { loadConfig, saveConfig } from "../shared/storage";

async function proxyFetch(
  method: string,
  path: string,
  body?: unknown,
  overrideUrl?: string,
  overrideToken?: string
): Promise<ApiProxyResponse> {
  const cfg = await loadConfig();
  const baseUrl = (overrideUrl ?? cfg.backendUrl).trim().replace(/\/+$/, "");
  const token = (overrideToken ?? cfg.pilotToken).trim();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers["X-RepoCV-Pilot-Token"] = token;
  }
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) {
      return { ok: true, status: 204 };
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const detail =
        data && typeof data === "object" && "detail" in data
          ? String((data as { detail: unknown }).detail)
          : `请求失败 (${res.status})`;
      return { ok: false, status: res.status, data, error: detail };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "无法连接本地 RepoCV 后端",
    };
  }
}

async function updateBadge(text: string, color: string): Promise<void> {
  try {
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color });
  } catch {
    // ignore
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const cfg = await loadConfig();
  if (cfg.pilotToken) {
    await updateBadge("ON", "#0f6eb4");
  }
});

chrome.runtime.onMessage.addListener((message: ExtMessage, _sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === "GET_CONFIG") {
        sendResponse({ ok: true, config: await loadConfig() });
        return;
      }

      if (message.type === "SET_CONFIG") {
        const next = await saveConfig(message.patch);
        await updateBadge(
          next.enabled && next.pilotToken ? "ON" : "",
          next.enabled ? "#0f6eb4" : "#64748b"
        );
        sendResponse({ ok: true, config: next });
        return;
      }

      if (message.type === "PAIR_EXTENSION") {
        const check = await proxyFetch(
          "GET",
          "/api/v1/pilot/status?platform=boss",
          undefined,
          message.backendUrl,
          message.pilotToken
        );
        if (!check.ok) {
          sendResponse({
            ok: false,
            error: check.error || "连接校验失败，请确认本地 RepoCV 后端已启动",
          });
          return;
        }
        const saved = await saveConfig({
          backendUrl: message.backendUrl,
          workbenchUrl: message.workbenchUrl || message.backendUrl,
          pilotToken: message.pilotToken,
          enabled: true,
        });
        await updateBadge("ON", "#0f6eb4");
        sendResponse({ ok: true, config: saved, status: check.data });
        return;
      }

      if (message.type === "API_REQUEST") {
        const resp = await proxyFetch(message.method, message.path, message.body);
        sendResponse(resp);
        return;
      }

      if (message.type === "NOTIFY_ALERT") {
        const iconUrl = chrome.runtime.getURL("icons/icon-128.png");
        await chrome.notifications.create({
          type: "basic",
          iconUrl,
          title: message.title,
          message: message.message,
          priority: message.priority === "high" ? 2 : 1,
        });
        if (message.badgeText !== undefined) {
          await updateBadge(message.badgeText, message.badgeColor || "#dc2626");
        }
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: "未知消息类型" });
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : "扩展后台处理异常",
      });
    }
  })();
  return true;
});
