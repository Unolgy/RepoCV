export interface ExtensionConfig {
  backendUrl: string;
  workbenchUrl: string;
  pilotToken: string;
  enabled: boolean;
  autoGreetEnabled: boolean;
  autoChatEnabled: boolean;
  selectorOverrides?: Record<string, string[]>;
}

export interface PendingOpener {
  jobId: string;
  company: string;
  title: string;
  openerText: string;
  createdAt: number;
}

export const DEFAULT_CONFIG: ExtensionConfig = {
  backendUrl: "http://127.0.0.1:8765",
  workbenchUrl: "",
  pilotToken: "",
  enabled: true,
  autoGreetEnabled: false,
  autoChatEnabled: false,
  selectorOverrides: {},
};

export const CONFIG_STORAGE_KEY = "repocv_pilot_config";
const PENDING_OPENER_KEY = "repocv_pending_opener";
const PENDING_OPENER_TTL_MS = 2 * 60 * 1000;

export async function loadConfig(): Promise<ExtensionConfig> {
  const res = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
  const raw = res[CONFIG_STORAGE_KEY];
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
    workbenchUrl: (patch.workbenchUrl ?? cur.workbenchUrl).trim().replace(/\/+$/, ""),
  };
  await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: next });
  return next;
}

export async function savePendingOpener(entry: Omit<PendingOpener, "createdAt">): Promise<void> {
  const payload: PendingOpener = { ...entry, createdAt: Date.now() };
  await chrome.storage.local.set({ [PENDING_OPENER_KEY]: payload });
}

export async function clearPendingOpener(): Promise<void> {
  await chrome.storage.local.remove(PENDING_OPENER_KEY);
}

export async function consumePendingOpener(companyHint?: string): Promise<PendingOpener | null> {
  const res = await chrome.storage.local.get(PENDING_OPENER_KEY);
  const raw = res[PENDING_OPENER_KEY] as PendingOpener | undefined;
  if (!raw || typeof raw !== "object" || !raw.openerText) return null;
  if (Date.now() - (raw.createdAt || 0) > PENDING_OPENER_TTL_MS) {
    await clearPendingOpener();
    return null;
  }
  if (companyHint && raw.company) {
    const a = companyHint.trim().toLowerCase();
    const b = raw.company.trim().toLowerCase();
    if (a && b && !a.includes(b) && !b.includes(a)) {
      return null;
    }
  }
  await clearPendingOpener();
  return raw;
}
