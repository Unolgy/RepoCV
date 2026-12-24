export interface ExtensionConfig {
  backendUrl: string;
  pilotToken: string;
  enabled: boolean;
  autoGreetEnabled: boolean;
  autoChatEnabled: boolean;
}

export const DEFAULT_CONFIG: ExtensionConfig = {
  backendUrl: "http://127.0.0.1:8765",
  pilotToken: "",
  enabled: true,
  autoGreetEnabled: false,
  autoChatEnabled: false,
};

const STORAGE_KEY = "repocv_pilot_config";

export async function loadConfig(): Promise<ExtensionConfig> {
  const res = await chrome.storage.local.get(STORAGE_KEY);
  const raw = res[STORAGE_KEY];
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CONFIG };
  }
  return {
    ...DEFAULT_CONFIG,
    ...(raw as Partial<ExtensionConfig>),
  };
}

export async function saveConfig(patch: Partial<ExtensionConfig>): Promise<ExtensionConfig> {
  const cur = await loadConfig();
  const next: ExtensionConfig = {
    ...cur,
    ...patch,
    backendUrl: (patch.backendUrl ?? cur.backendUrl).trim().replace(/\/+$/, ""),
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}
