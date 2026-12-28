import { emitAuthRequired, getAccessToken } from "./auth";

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

export async function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const token = getAccessToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("X-RepoCV-Access-Token") && !headers.has("Authorization")) {
    headers.set("X-RepoCV-Access-Token", token);
  }
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && url.startsWith("/api/v1/")) {
    emitAuthRequired();
  }
  return res;
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let payload: unknown = null;
    let message = `请求失败 (${res.status})`;
    try {
      payload = await res.json();
      if (payload && typeof payload === "object" && "detail" in payload) {
        message = String((payload as { detail: unknown }).detail);
      }
    } catch {
      // 保留默认错误信息
    }
    throw new ApiError(res.status, message, payload);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}
