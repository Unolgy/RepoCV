import React, { useRef, useState } from "react";
import {
  Bold,
  IndentDecrease,
  IndentIncrease,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../../api/client";
import { PER_BULLET_MARKER_OPTIONS } from "../../engine/bulletMarkers";
import { renderRichInline } from "../../engine/richText";
import type { BulletRewriteMode, BulletRewriteResponse } from "../../types/career";
import type { FactItem } from "../../types/fact";
import type { BulletMarker, BulletsStyle, TextAlign } from "../../types/resume";
import { FactEvidenceBadge } from "./FactEvidenceBadge";
import type { ActiveTextFieldTarget } from "./RichTextToolbar";

export function wrapSelectionBold(
  textarea: HTMLTextAreaElement | null,
  currentValue: string,
  apply: (next: string) => void
) {
  if (!textarea) {
    apply(`${currentValue}**关键词**`);
    return;
  }
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = currentValue.slice(start, end);
  if (selected) {
    const next = `${currentValue.slice(0, start)}**${selected}**${currentValue.slice(end)}`;
    apply(next);
  } else {
    const next = `${currentValue.slice(0, start)}**关键词**${currentValue.slice(end)}`;
    apply(next);
  }
}

export interface BulletEditorRowProps {
  index: number;
  fieldLabel: string;
  value: string;
  indent: 0 | 1 | 2;
  onChangeIndent: (next: 0 | 1 | 2) => void;
  marker: BulletMarker;
  onChangeMarker: (next: BulletMarker) => void;
  hasUnconfirmed: boolean;
  slopWarnings: string[];
  factRefs: string[];
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
  bulletsStyle: BulletsStyle;
  onSetBulletsStyle: (s: BulletsStyle) => void;
  textAlign: TextAlign;
  onSetTextAlign: (a: TextAlign) => void;
  onFocusField: (target: ActiveTextFieldTarget) => void;
  onSelectionChange: () => void;
  onChange: (next: string) => void;
  onRemove: () => void;
  onToggleRef: (factId: string) => void;
}

export const BulletEditorRow: React.FC<BulletEditorRowProps> = ({
  index,
  fieldLabel,
  value,
  indent,
  onChangeIndent,
  marker,
  onChangeMarker,
  hasUnconfirmed,
  slopWarnings,
  factRefs,
  factsById,
  allFacts,
  bulletsStyle,
  onSetBulletsStyle,
  textAlign,
  onSetTextAlign,
  onFocusField,
  onSelectionChange,
  onChange,
  onRemove,
  onToggleRef,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const valRef = useRef(value);
  valRef.current = value;
  const bsRef = useRef(bulletsStyle);
  bsRef.current = bulletsStyle;
  const taRef = useRef(textAlign);
  taRef.current = textAlign;
  const [rewriting, setRewriting] = useState(false);
  const [proposal, setProposal] = useState<BulletRewriteResponse | null>(null);

  const runRewrite = async (mode: BulletRewriteMode) => {
    if (!value.trim() || rewriting) return;
    setRewriting(true);
    try {
      const res = await api.rewriteBullet({ text: value, mode });
      setProposal(res);
    } finally {
      setRewriting(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-medium text-slate-400">要点 {index + 1}</span>
          {indent > 0 && (
            <span
              data-testid="bullet-level-badge"
              className="rounded bg-sky-50 px-1 py-0.2 text-[9.5px] font-medium text-[#0f6eb4]"
            >
              {indent === 2 ? "三级" : "二级"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            data-testid="bullet-outdent-btn"
            disabled={indent === 0}
            onClick={() => onChangeIndent((indent > 0 ? indent - 1 : 0) as 0 | 1 | 2)}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-25"
            title="左移一级 (Shift+Tab)"
          >
            <IndentDecrease className="h-3 w-3" />
          </button>
          <button
            type="button"
            data-testid="bullet-indent-btn"
            disabled={indent >= 2}
            onClick={() => onChangeIndent((indent < 2 ? indent + 1 : 2) as 0 | 1 | 2)}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-25"
            title="后移一格 / 子要点 (Tab)"
          >
            <IndentIncrease className="h-3 w-3" />
          </button>
          <select
            aria-label="选择该条要点符号"
            data-testid="bullet-marker-select"
            value={marker}
            onChange={(e) => onChangeMarker(e.target.value as BulletMarker)}
            title="自定义这条要点的前置符号（• / ◦ / (1) / ① / a. / 无 等）"
            className="rounded border border-slate-200 bg-slate-50 px-1 py-0.2 text-[9.5px] text-slate-600 outline-none focus:border-[#0f6eb4]"
          >
            {PER_BULLET_MARKER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.short}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite("polish")}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-40"
            title="行内润色"
          >
            <Sparkles className="h-2.5 w-2.5" />
            润色
          </button>
          <button
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite("compress")}
            className="rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-40"
            title="精简压字"
          >
            压缩
          </button>
          <button
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite("stronger_verb")}
            className="rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-sky-50 hover:text-[#0f6eb4] disabled:opacity-40"
            title="强化动词"
          >
            换动词
          </button>
          <button
            type="button"
            onClick={() => wrapSelectionBold(ref.current, value, onChange)}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="加粗选中文字 (**关键词**)"
          >
            <Bold className="h-3 w-3" />
          </button>
          <FactEvidenceBadge
            factRefs={factRefs}
            factsById={factsById}
            allFacts={allFacts}
            onToggleRef={onToggleRef}
          />
          <button
            type="button"
            onClick={onRemove}
            className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            title="删除要点"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
      <textarea
        ref={ref}
        rows={3}
        value={value}
        onFocus={() =>
          onFocusField({
            label: fieldLabel,
            getEl: () => ref.current,
            getValue: () => valRef.current,
            apply: onChange,
            getBulletsStyle: () => bsRef.current,
            setBulletsStyle: onSetBulletsStyle,
            getTextAlign: () => taRef.current,
            setTextAlign: onSetTextAlign,
          })
        }
        onClick={onSelectionChange}
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            e.preventDefault();
            if (e.shiftKey) {
              if (indent > 0) onChangeIndent((indent - 1) as 0 | 1 | 2);
            } else if (indent < 2) {
              onChangeIndent((indent + 1) as 0 | 1 | 2);
            }
            return;
          }
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
            const k = e.key.toLowerCase();
            if (k === "b" || k === "i") {
              e.preventDefault();
              const markerTok = k === "b" ? "**" : "*";
              const el = ref.current;
              const start = el?.selectionStart ?? value.length;
              const end = el?.selectionEnd ?? value.length;
              const selected = value.slice(start, end);
              const isWrapped =
                selected.length >= markerTok.length * 2 &&
                selected.startsWith(markerTok) &&
                selected.endsWith(markerTok) &&
                !(k === "i" && selected.startsWith("**") && selected.endsWith("**"));
              const nextVal = isWrapped
                ? value.slice(0, start) + selected.slice(markerTok.length, -markerTok.length) + value.slice(end)
                : value.slice(0, start) + markerTok + (selected || "关键词") + markerTok + value.slice(end);
              onChange(nextVal);
              window.setTimeout(() => {
                if (!ref.current) return;
                ref.current.focus();
                if (isWrapped) {
                  ref.current.setSelectionRange(start, end - markerTok.length * 2);
                } else {
                  const innerStart = start + markerTok.length;
                  ref.current.setSelectionRange(innerStart, innerStart + (selected || "关键词").length);
                }
                onSelectionChange();
              }, 0);
            }
          }
        }}
        onKeyUp={onSelectionChange}
        onSelect={onSelectionChange}
        onChange={(e) => {
          onChange(e.target.value);
          onSelectionChange();
        }}
        placeholder="写清做了什么、用了什么技术、达成什么结果；用 **关键词** 加粗重点"
        className={`w-full resize-y rounded border px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4] focus:ring-2 focus:ring-[#0f6eb4]/20 ${
          hasUnconfirmed
            ? "border-amber-300 bg-amber-50/40"
            : slopWarnings.length > 0
            ? "border-rose-300 bg-rose-50/30"
            : "border-slate-200 bg-white"
        }`}
      />
      {/\*\*|<u>|<sup>|<sub>|<span|\[[^\]]+\]\(|【待确认】/.test(value) && (
        <div
          data-testid="bullet-rich-preview"
          className="rounded border border-slate-100 bg-slate-50/90 px-2 py-1 text-[10.5px] leading-snug text-slate-600 line-clamp-2"
        >
          <span className="mr-1 text-[9.5px] font-medium text-slate-400">预览</span>
          {renderRichInline(value, `bpv_${indent}`)}
        </div>
      )}
      {proposal && (
        <div className="rounded-md border border-sky-200 bg-sky-50/60 p-2 text-[11px]">
          <div className="mb-1 flex items-center justify-between text-[10px] text-[#0f6eb4]">
            <span>改写建议</span>
            {proposal.slop_fixed_count > 0 && (
              <span>已优化 {proposal.slop_fixed_count} 处表达</span>
            )}
          </div>
          <p className="leading-snug text-slate-800">{proposal.rewritten_text}</p>
          <div className="mt-1.5 flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600"
            >
              忽略
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(proposal.rewritten_text);
                setProposal(null);
              }}
              className="rounded bg-[#0f6eb4] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#0d5e9b]"
            >
              采纳
            </button>
          </div>
        </div>
      )}
      {(hasUnconfirmed || slopWarnings.length > 0) && (
        <div className="flex flex-wrap gap-1 text-[10px]">
          {hasUnconfirmed && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
              含待确认内容
            </span>
          )}
          {slopWarnings.map((w, i) => (
            <span key={i} className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-700">
              {w}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export const FieldInput: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="block">
    <span className="mb-0.5 block text-[10px] font-medium text-slate-500">{label}</span>
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11.5px] text-slate-800 outline-none focus:border-[#0f6eb4]"
    />
  </label>
);

export const BoldTextarea: React.FC<{
  label: string;
  fieldLabel?: string;
  value: string;
  rows?: number;
  onChange: (value: string) => void;
  textAlign?: TextAlign;
  onSetTextAlign?: (align: TextAlign) => void;
  onFocusField?: (target: ActiveTextFieldTarget) => void;
  onSelectionChange?: () => void;
}> = ({
  label,
  fieldLabel,
  value,
  rows = 2,
  onChange,
  textAlign = "left",
  onSetTextAlign,
  onFocusField,
  onSelectionChange,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const valRef = useRef(value);
  valRef.current = value;
  const taRef = useRef(textAlign);
  taRef.current = textAlign;
  return (
    <div>
      <div className="mb-0.5 flex items-center justify-between">
        <span className="text-[10px] font-medium text-slate-500">{label}</span>
        <button
          type="button"
          onClick={() => wrapSelectionBold(ref.current, value, onChange)}
          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <Bold className="h-3 w-3" />
          加粗
        </button>
      </div>
      <textarea
        ref={ref}
        rows={rows}
        value={value}
        onFocus={() =>
          onFocusField?.({
            label: fieldLabel || label,
            getEl: () => ref.current,
            getValue: () => valRef.current,
            apply: onChange,
            getTextAlign: () => taRef.current,
            setTextAlign: onSetTextAlign,
          })
        }
        onClick={onSelectionChange}
        onKeyUp={onSelectionChange}
        onSelect={onSelectionChange}
        onChange={(e) => {
          onChange(e.target.value);
          onSelectionChange?.();
        }}
        className="w-full resize-y rounded border border-slate-200 bg-white px-2 py-1.5 text-[11.5px] leading-relaxed text-slate-800 outline-none focus:border-[#0f6eb4] focus:ring-2 focus:ring-[#0f6eb4]/20"
      />
    </div>
  );
};
