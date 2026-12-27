/** 本地 RepoCV 工作台与 Chrome 扩展之间的一键配对桥接脚本（零手动复制 Token）。 */

window.addEventListener("message", async (event: MessageEvent) => {
  if (event.source !== window || !event.data || typeof event.data !== "object") {
    return;
  }
  const msg = event.data as {
    type?: string;
    backendUrl?: string;
    token?: string;
  };

  if (msg.type === "REPOCV_PING_EXTENSION") {
    window.postMessage(
      { type: "REPOCV_PONG_EXTENSION", installed: true, version: "0.2.0" },
      window.location.origin
    );
    return;
  }

  if (msg.type === "REPOCV_PAIR_EXTENSION" && msg.token) {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: "PAIR_EXTENSION",
        backendUrl: msg.backendUrl || window.location.origin,
        workbenchUrl: window.location.origin,
        pilotToken: msg.token,
      })) as { ok?: boolean; error?: string };

      window.postMessage(
        {
          type: "REPOCV_PAIR_ACK",
          ok: Boolean(resp?.ok),
          error: resp?.error || "",
          version: "0.2.0",
        },
        window.location.origin
      );
    } catch (err) {
      window.postMessage(
        {
          type: "REPOCV_PAIR_ACK",
          ok: false,
          error: err instanceof Error ? err.message : "扩展通信失败",
        },
        window.location.origin
      );
    }
  }
});
