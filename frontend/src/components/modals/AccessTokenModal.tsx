import React, { useState } from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { clearAccessToken, setAccessToken } from "../../api/auth";
import { api } from "../../api/client";

interface AccessTokenModalProps {
  onUnlocked: () => void;
}

export const AccessTokenModal: React.FC<AccessTokenModalProps> = ({ onUnlocked }) => {
  const [token, setToken] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setError("请输入服务端配置的访问口令");
      return;
    }
    setChecking(true);
    setError("");
    setAccessToken(trimmed);
    try {
      await api.getSystemDiagnostics();
      onUnlocked();
    } catch {
      clearAccessToken();
      setError("访问口令无效，请核对后端 REPOCV_ACCESS_TOKEN 后重试");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div
        data-testid="access-token-modal"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-[#0f6eb4]">
            <KeyRound className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">需要访问口令</h2>
            <p className="text-[11px] text-slate-500">
              当前服务已启用 REPOCV_ACCESS_TOKEN 保护
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <input
            type="password"
            autoFocus
            value={token}
            data-testid="access-token-input"
            onChange={(e) => setToken(e.target.value)}
            placeholder="输入访问口令"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0f6eb4] focus:ring-2 focus:ring-[#0f6eb4]/20"
          />
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
              {error}
            </div>
          )}
          <div className="flex items-center justify-between pt-1">
            <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              仅保存在当前浏览器本地
            </span>
            <button
              type="submit"
              data-testid="access-token-submit"
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
            >
              {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              验证并进入
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
