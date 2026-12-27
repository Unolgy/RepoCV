import React from "react";
import { Check, Copy, KeyRound, RefreshCw } from "lucide-react";
import type { ResumeVersionSummary } from "../../../types/resume";
import type { AutomationLevel, JobPreference } from "../../../types/pilot";
import { copyText } from "./pilotShared";

interface PilotStrategyTabProps {
  pref: JobPreference;
  setPref: React.Dispatch<React.SetStateAction<JobPreference | null>>;
  rolesInput: string;
  setRolesInput: (v: string) => void;
  citiesInput: string;
  setCitiesInput: (v: string) => void;
  excludeKwInput: string;
  setExcludeKwInput: (v: string) => void;
  excludeCompInput: string;
  setExcludeCompInput: (v: string) => void;
  versions: ResumeVersionSummary[];
  token: string;
  extInstalled: boolean;
  copiedKey: string;
  setCopiedKey: (v: string) => void;
  pairHint: string;
  busy: string;
  onPairExtension: () => void;
  onRotateToken: () => void;
  onSavePrefs: () => void;
}

export const PilotStrategyTab: React.FC<PilotStrategyTabProps> = ({
  pref,
  setPref,
  rolesInput,
  setRolesInput,
  citiesInput,
  setCitiesInput,
  excludeKwInput,
  setExcludeKwInput,
  excludeCompInput,
  setExcludeCompInput,
  versions,
  token,
  extInstalled,
  copiedKey,
  setCopiedKey,
  pairHint,
  busy,
  onPairExtension,
  onRotateToken,
  onSavePrefs,
}) => (
  <div className="space-y-4">
    {/* 自动化等级 */}
    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
      {(
        [
          ["L1", "L1 仅生成草稿", "自动筛选岗位并生成开场白与回复草稿，发送全部由你手动确认。"],
          ["L2", "L2 半自动辅助", "达标岗位自动整理进列表并准备好开场白，聊天按风险分级提示，推荐默认开启。"],
          ["L3", "L3 常规消息自动回", "限频内自动回复要简历、问到岗时间等常规问题；谈薪、约面和没写过的技能一律暂停等你处理。"],
        ] as Array<[AutomationLevel, string, string]>
      ).map(([lvl, title, desc]) => (
        <button
          key={lvl}
          type="button"
          onClick={() => setPref({ ...pref, automation_level: lvl })}
          className={`rounded-xl border p-3 text-left transition ${
            pref.automation_level === lvl
              ? "border-[#0f6eb4] bg-sky-50/70 ring-1 ring-[#0f6eb4]/25"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="text-xs font-semibold text-slate-900">{title}</div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{desc}</p>
        </button>
      ))}
    </div>

    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <label className="space-y-1 text-xs">
        <span className="font-medium text-slate-700">目标岗位关键词（逗号/顿号分隔）</span>
        <input
          value={rolesInput}
          onChange={(e) => setRolesInput(e.target.value)}
          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium text-slate-700">期望城市（留空不限）</span>
        <input
          value={citiesInput}
          onChange={(e) => setCitiesInput(e.target.value)}
          placeholder="如：杭州、上海"
          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium text-slate-700">黑名单关键词（命中直接过滤）</span>
        <input
          value={excludeKwInput}
          onChange={(e) => setExcludeKwInput(e.target.value)}
          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium text-slate-700">屏蔽公司名</span>
        <input
          value={excludeCompInput}
          onChange={(e) => setExcludeCompInput(e.target.value)}
          placeholder="可选"
          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium text-slate-700">到岗 / 实习时间说明（供 AI 如实回复）</span>
        <input
          value={pref.availability_text}
          onChange={(e) => setPref({ ...pref, availability_text: e.target.value })}
          placeholder="如：2026 届本科，随时到岗，可实习 6 个月"
          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium text-slate-700">薪资预期说明（仅作参考草稿，不会自动发送）</span>
        <input
          value={pref.salary_expectation_text}
          onChange={(e) => setPref({ ...pref, salary_expectation_text: e.target.value })}
          placeholder="如：期望 20-25K，看岗位职责综合评估"
          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
        />
      </label>
    </div>

    <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 md:grid-cols-5">
      <label className="space-y-1 text-[11px]">
        <span className="text-slate-600">自动投递分数线</span>
        <input
          type="number"
          min={40}
          max={98}
          value={pref.auto_greet_min_score}
          onChange={(e) =>
            setPref({ ...pref, auto_greet_min_score: Number(e.target.value) || 75 })
          }
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
        />
      </label>
      <label className="space-y-1 text-[11px]">
        <span className="text-slate-600">最低月薪 (K)</span>
        <input
          type="number"
          min={0}
          value={pref.salary_min_k}
          onChange={(e) => setPref({ ...pref, salary_min_k: Number(e.target.value) || 0 })}
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
        />
      </label>
      <label className="space-y-1 text-[11px]">
        <span className="text-slate-600">HR 活跃门槛 (天)</span>
        <input
          type="number"
          min={1}
          max={365}
          value={pref.min_hr_active_days}
          onChange={(e) =>
            setPref({ ...pref, min_hr_active_days: Number(e.target.value) || 14 })
          }
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
        />
      </label>
      <label className="space-y-1 text-[11px]">
        <span className="text-slate-600">每日打招呼上限</span>
        <input
          type="number"
          min={1}
          max={80}
          value={pref.daily_greet_limit}
          onChange={(e) =>
            setPref({ ...pref, daily_greet_limit: Number(e.target.value) || 35 })
          }
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
        />
      </label>
      <label className="space-y-1 text-[11px]">
        <span className="text-slate-600">每小时上限</span>
        <input
          type="number"
          min={1}
          max={30}
          value={pref.hourly_greet_limit}
          onChange={(e) =>
            setPref({ ...pref, hourly_greet_limit: Number(e.target.value) || 10 })
          }
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
        />
      </label>
    </div>

    {/* Boss 附件简历映射 */}
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 text-xs font-semibold text-slate-800">
        Boss 附件简历文件名映射（HR 要简历时自动推荐发送哪份）
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {versions.map((v) => (
          <div key={v.id} className="flex items-center gap-2 text-xs">
            <span className="w-40 truncate text-slate-600" title={v.title}>
              {v.title}
            </span>
            <input
              value={pref.boss_attachment_map_json?.[v.id] || ""}
              onChange={(e) =>
                setPref({
                  ...pref,
                  boss_attachment_map_json: {
                    ...(pref.boss_attachment_map_json || {}),
                    [v.id]: e.target.value,
                  },
                })
              }
              placeholder="如：后端开发-最新.pdf"
              className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-[11px]"
            />
          </div>
        ))}
      </div>
    </div>

    {/* 本地扩展配对 Token */}
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#0f6eb4]" />
          <span className="font-medium text-slate-700">Chrome 扩展配对码</span>
          <code className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
            {token ? `${token.slice(0, 12)}****${token.slice(-4)}` : "未生成"}
          </code>
          {extInstalled && (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
              扩展已就绪
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="pilot-pair-extension"
            onClick={onPairExtension}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
          >
            一键配对 Chrome 扩展
          </button>
          <button
            type="button"
            onClick={() => {
              if (!token) return;
              void copyText(token);
              setCopiedKey("token");
              setTimeout(() => setCopiedKey(""), 1600);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
          >
            {copiedKey === "token" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
            {copiedKey === "token" ? "已复制" : "复制"}
          </button>
          <button
            type="button"
            onClick={onRotateToken}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3 w-3" />
            重置
          </button>
          <button
            type="button"
            data-testid="pilot-save-prefs"
            disabled={busy === "save_pref"}
            onClick={onSavePrefs}
            className="rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
          >
            {busy === "save_pref" ? "保存中..." : "保存设置"}
          </button>
        </div>
      </div>
      {pairHint && (
        <div className="rounded-md bg-white px-2.5 py-1.5 text-[11px] text-slate-600 ring-1 ring-slate-200">
          {pairHint}
        </div>
      )}
    </div>
  </div>
);
