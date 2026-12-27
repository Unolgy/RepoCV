import React from "react";
import { AlertTriangle, CheckCircle2, Send, ShieldAlert } from "lucide-react";
import type {
  HrConversation,
  HrMessage,
  IncomingHrMessageResponse,
} from "../../../types/pilot";
import { copyText, PERSONA_LABELS, RISK_LABELS } from "./pilotShared";

interface PilotChatTabProps {
  convs: HrConversation[];
  activeConvId: string | null;
  onSelectConv: (id: string) => void;
  messages: HrMessage[];
  simCompany: string;
  setSimCompany: (v: string) => void;
  simCompanyIntro: string;
  setSimCompanyIntro: (v: string) => void;
  simTitle: string;
  setSimTitle: (v: string) => void;
  simJd: string;
  setSimJd: (v: string) => void;
  simHrName: string;
  setSimHrName: (v: string) => void;
  simHrTitle: string;
  setSimHrTitle: (v: string) => void;
  simMsg: string;
  setSimMsg: (v: string) => void;
  busy: string;
  lastDecision: IncomingHrMessageResponse | null;
  onSimulateIncoming: (e: React.FormEvent) => void;
  onAcceptReply: (content: string) => void;
  onGotoSettings: () => void;
  onFlash: (msg: string) => void;
}

export const PilotChatTab: React.FC<PilotChatTabProps> = ({
  convs,
  activeConvId,
  onSelectConv,
  messages,
  simCompany,
  setSimCompany,
  simCompanyIntro,
  setSimCompanyIntro,
  simTitle,
  setSimTitle,
  simJd,
  setSimJd,
  simHrName,
  setSimHrName,
  simHrTitle,
  setSimHrTitle,
  simMsg,
  setSimMsg,
  busy,
  lastDecision,
  onSimulateIncoming,
  onAcceptReply,
  onGotoSettings,
  onFlash,
}) => (
  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-12">
    {/* 左侧会话列表 */}
    <div className="space-y-2 md:col-span-4">
      <div className="text-[11px] font-semibold text-slate-500">
        HR 会话队列（{convs.length}）
      </div>
      {convs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-400">
          暂无会话，在右侧直接模拟一条 HR 消息测试
        </div>
      ) : (
        <div className="space-y-1.5">
          {convs.map((c) => {
            const rk = RISK_LABELS[c.risk_level] || RISK_LABELS.green;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectConv(c.id)}
                className={`w-full rounded-xl border p-2.5 text-left transition ${
                  activeConvId === c.id
                    ? "border-[#0f6eb4] bg-sky-50/50"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-semibold text-slate-900">
                    {c.company} · {c.hr_name}
                  </span>
                  <span className={`shrink-0 rounded border px-1.5 py-0.2 text-[9.5px] ${rk.cls}`}>
                    {c.risk_level === "red" ? "待处理" : c.risk_level === "yellow" ? "待确认" : "常规"}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-slate-500">
                  <span>{PERSONA_LABELS[c.hr_persona] || "HR"}</span>
                  <span>·</span>
                  <span className="truncate">{c.job_title}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>

    {/* 右侧消息流与模拟器 */}
    <div className="space-y-3 md:col-span-8">
      <form
        onSubmit={onSimulateIncoming}
        className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
      >
        <div className="text-[11px] font-semibold text-slate-700">
          模拟 HR 或技术面试官发消息（测试回复效果）
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <input
            value={simCompany}
            onChange={(e) => setSimCompany(e.target.value)}
            placeholder="公司"
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
          />
          <input
            value={simTitle}
            onChange={(e) => setSimTitle(e.target.value)}
            placeholder="岗位"
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
          />
          <input
            value={simHrName}
            onChange={(e) => setSimHrName(e.target.value)}
            placeholder="称呼"
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
          />
          <select
            value={simHrTitle}
            onChange={(e) => setSimHrTitle(e.target.value)}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
          >
            <option value="招聘专员">HR 招聘专员</option>
            <option value="技术总监 / 后端架构师">技术总监 / 架构师</option>
            <option value="猎头顾问">猎头顾问</option>
          </select>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <input
            value={simCompanyIntro}
            onChange={(e) => setSimCompanyIntro(e.target.value)}
            placeholder="公司简介（可选，AI 结合业务回答）"
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
          />
          <input
            value={simJd}
            onChange={(e) => setSimJd(e.target.value)}
            placeholder="岗位 JD 摘要（可选）"
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
          />
        </div>
        <div className="flex gap-1.5">
          <input
            data-testid="pilot-sim-input"
            value={simMsg}
            onChange={(e) => setSimMsg(e.target.value)}
            placeholder="如：方便发一份简历吗？ / 你那个 PulseTrace 架构怎么做的？ / 周四下午3点腾讯会议一面方便吗？"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
          />
          <button
            type="submit"
            data-testid="pilot-sim-submit"
            disabled={busy === "sim_msg"}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0b5a94]"
          >
            <Send className="h-3.5 w-3.5" />
            分析
          </button>
        </div>
      </form>

      {lastDecision && (
        <div
          data-testid="pilot-decision-card"
          className={`space-y-2 rounded-xl border p-3 ${
            lastDecision.risk_level === "red"
              ? "border-rose-300 bg-rose-50/70"
              : lastDecision.risk_level === "yellow"
              ? "border-amber-300 bg-amber-50/70"
              : "border-emerald-200 bg-emerald-50/60"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {lastDecision.risk_level === "red" ? (
              <ShieldAlert className="h-4 w-4 text-rose-600" />
            ) : lastDecision.risk_level === "yellow" ? (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
            <span className="font-semibold text-slate-900">
              {RISK_LABELS[lastDecision.risk_level]?.text}
            </span>
            <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10.5px] text-slate-600">
              角色：{PERSONA_LABELS[lastDecision.persona]}
            </span>
            {lastDecision.generation_mode === "llm" && (
              <span
                data-testid="pilot-generation-mode"
                className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800"
              >
                AI生成
              </span>
            )}
            <span className="text-[11px] text-slate-600">{lastDecision.risk_reason}</span>
          </div>

          {lastDecision.extracted_interview?.raw_time_hint && (
            <div className="rounded bg-white px-2.5 py-1.5 text-[11px] text-rose-700">
              已提取约面时间：{lastDecision.extracted_interview.raw_time_hint}
              {lastDecision.extracted_interview.meeting_tool
                ? `（${lastDecision.extracted_interview.meeting_tool}）`
                : ""}
            </div>
          )}

          {lastDecision.cited_sources.length > 0 && (
            <div className="text-[10.5px] text-slate-500">
              证据来源：{lastDecision.cited_sources.join(" · ")}
            </div>
          )}

          {lastDecision.reply_options.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span>
                {lastDecision.ai_error || "尚未配置文本大模型，请先在设置中配置后再生成回复。"}
              </span>
              <button
                type="button"
                onClick={onGotoSettings}
                className="shrink-0 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
              >
                去设置配置AI模型
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {lastDecision.reply_options.map((opt, idx) => (
                <div key={idx} className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700">{opt.label}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void copyText(opt.content);
                          onFlash("回复已复制");
                        }}
                        className="rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-600 hover:bg-slate-50"
                      >
                        复制
                      </button>
                      <button
                        type="button"
                        onClick={() => onAcceptReply(opt.content)}
                        className="rounded bg-slate-900 px-2 py-0.5 text-[10.5px] text-white hover:bg-slate-800"
                      >
                        采纳并标记已回
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {opt.bubbles.map((bub, bi) => (
                      <div
                        key={bi}
                        className="rounded bg-slate-50 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-slate-800"
                      >
                        {bub}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {messages.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-semibold text-slate-500">当前会话记录</div>
          <div className="max-h-56 space-y-1.5 overflow-y-auto rc-scroll">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-lg px-2.5 py-1.5 text-[11.5px] ${
                  m.sender === "hr"
                    ? "bg-slate-100 text-slate-800"
                    : m.sender === "me"
                    ? "ml-8 bg-sky-50 text-[#0f6eb4]"
                    : "mr-4 border border-dashed border-slate-200 bg-white text-slate-500"
                }`}
              >
                <div className="mb-0.5 text-[9.5px] opacity-70">
                  {m.sender === "hr" ? "对方" : m.sender === "me" ? "我方已发" : "AI 草稿"}
                </div>
                {m.content}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  </div>
);
