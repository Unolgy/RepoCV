export const ACCESS_TOKEN_KEY = "repocv_access_token";

type AuthListener = () => void;
const listeners = new Set<AuthListener>();

export function getAccessToken(): string {
  try {
    return (window.localStorage.getItem(ACCESS_TOKEN_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setAccessToken(token: string): void {
  try {
    const clean = token.trim();
    if (clean) window.localStorage.setItem(ACCESS_TOKEN_KEY, clean);
    else window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearAccessToken(): void {
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

/** 为 /api/v1/* 的 <img> / <a> / EventSource URL 附加 access_token 查询参数（仅当本地已保存口令时）。 */
export function withAccessTokenUrl(url: string): string {
  const token = getAccessToken();
  if (!token || !url || !url.startsWith("/api/v1/")) return url;
  if (url.includes("access_token=")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}access_token=${encodeURIComponent(token)}`;
}

export function onAuthRequired(listener: AuthListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitAuthRequired(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}
