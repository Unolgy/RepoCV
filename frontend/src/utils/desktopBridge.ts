/**
 * Tauri 2 桌面端原生桥接（Web 模式下全部安全降级，零回归）。
 */

export interface DesktopInfo {
  version: string;
  port: number;
  data_dir: string;
}

interface TauriInvokeFn {
  <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

interface TauriGlobal {
  core?: { invoke?: TauriInvokeFn };
  invoke?: TauriInvokeFn;
}

declare global {
  interface Window {
    __TAURI__?: TauriGlobal;
    __TAURI_INTERNALS__?: { invoke?: TauriInvokeFn };
  }
}

function getInvoke(): TauriInvokeFn | null {
  if (typeof window === "undefined") return null;
  if (typeof window.__TAURI__?.core?.invoke === "function") {
    return window.__TAURI__.core.invoke;
  }
  if (typeof window.__TAURI_INTERNALS__?.invoke === "function") {
    return window.__TAURI_INTERNALS__.invoke;
  }
  if (typeof window.__TAURI__?.invoke === "function") {
    return window.__TAURI__.invoke;
  }
  return null;
}

export function isDesktopApp(): boolean {
  return getInvoke() !== null;
}

export async function pickDirectory(title = "选择目录"): Promise<string | null> {
  const invoke = getInvoke();
  if (!invoke) return null;
  try {
    const selected = await invoke<string | null>("pick_directory", { title });
    return typeof selected === "string" && selected.trim() ? selected.trim() : null;
  } catch {
    return null;
  }
}

export async function openDataFolder(): Promise<boolean> {
  const invoke = getInvoke();
  if (!invoke) return false;
  try {
    await invoke("open_data_folder");
    return true;
  } catch {
    return false;
  }
}

export async function getDesktopInfo(): Promise<DesktopInfo | null> {
  const invoke = getInvoke();
  if (!invoke) return null;
  try {
    const info = await invoke<DesktopInfo>("get_desktop_info");
    if (info && typeof info.data_dir === "string") return info;
    return null;
  } catch {
    return null;
  }
}
