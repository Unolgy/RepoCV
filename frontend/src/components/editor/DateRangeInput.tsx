import React, { useMemo, useState } from "react";
import { Calendar, Type } from "lucide-react";

interface DateRangeInputProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
}

function parseDateRange(raw: string): {
  start: string;
  end: string;
  present: boolean;
  structured: boolean;
} {
  const clean = (raw || "").trim();
  if (!clean) return { start: "", end: "", present: false, structured: true };

  // 支持 "2025.06 - 2025.09" / "2025-06 至 至今" / "2025.06"
  const mRange = clean.match(
    /^(\d{4})[./-](\d{1,2})\s*(?:[-~至—])\s*(至今|现在|Present|\d{4}[./-]\d{1,2})$/i
  );
  if (mRange) {
    const start = `${mRange[1]}-${mRange[2].padStart(2, "0")}`;
    const tail = mRange[3];
    if (/^(至今|现在|Present)$/i.test(tail)) {
      return { start, end: "", present: true, structured: true };
    }
    const mEnd = tail.match(/^(\d{4})[./-](\d{1,2})$/);
    if (mEnd) {
      return {
        start,
        end: `${mEnd[1]}-${mEnd[2].padStart(2, "0")}`,
        present: false,
        structured: true,
      };
    }
  }

  const mSingle = clean.match(/^(\d{4})[./-](\d{1,2})$/);
  if (mSingle) {
    return {
      start: `${mSingle[1]}-${mSingle[2].padStart(2, "0")}`,
      end: "",
      present: false,
      structured: true,
    };
  }

  return { start: "", end: "", present: false, structured: false };
}

function formatMonth(ym: string): string {
  return ym ? ym.replace("-", ".") : "";
}

function buildRange(start: string, end: string, present: boolean): string {
  const s = formatMonth(start);
  if (present) return s ? `${s} - 至今` : "至今";
  const e = formatMonth(end);
  if (s && e) return `${s} - ${e}`;
  return s || e || "";
}

export const DateRangeInput: React.FC<DateRangeInputProps> = ({
  label = "起止时间",
  value,
  onChange,
}) => {
  const parsed = useMemo(() => parseDateRange(value), [value]);
  const [freeMode, setFreeMode] = useState(!parsed.structured);

  return (
    <div className="col-span-2">
      <div className="mb-0.5 flex items-center justify-between">
        <span className="text-[10px] font-medium text-slate-500">{label}</span>
        <div className="flex items-center gap-2">
          {!freeMode && (
            <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-slate-600">
              <input
                type="checkbox"
                checked={parsed.present}
                onChange={(e) =>
                  onChange(buildRange(parsed.start, parsed.end, e.target.checked))
                }
                className="h-3 w-3 rounded border-slate-300 text-[#0f6eb4]"
              />
              至今
            </label>
          )}
          <button
            type="button"
            onClick={() => setFreeMode((v) => !v)}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
            title={freeMode ? "切换年月选择器" : "切换手动输入"}
          >
            {freeMode ? <Calendar className="h-3 w-3" /> : <Type className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {freeMode ? (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="例如 2024.09 - 2025.06 或 2025 秋"
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11.5px] text-slate-800 outline-none focus:border-[#0f6eb4]"
        />
      ) : (
        <div className="flex items-center gap-1">
          <input
            type="month"
            value={parsed.start}
            onChange={(e) =>
              onChange(buildRange(e.target.value, parsed.end, parsed.present))
            }
            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-800 outline-none focus:border-[#0f6eb4]"
          />
          <span className="text-[10px] text-slate-400">-</span>
          {parsed.present ? (
            <div className="flex flex-1 items-center justify-center rounded border border-slate-200 bg-slate-100 py-1 text-[11px] text-slate-500">
              至今
            </div>
          ) : (
            <input
              type="month"
              value={parsed.end}
              onChange={(e) =>
                onChange(buildRange(parsed.start, e.target.value, false))
              }
              className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-800 outline-none focus:border-[#0f6eb4]"
            />
          )}
        </div>
      )}
    </div>
  );
};
