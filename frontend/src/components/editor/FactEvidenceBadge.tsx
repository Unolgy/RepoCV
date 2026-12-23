import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Clock, Link2, Search, ShieldAlert, X } from "lucide-react";
import type { FactItem, SourceType } from "../../types/fact";

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  git_repo: "Git 仓库",
  pdf_resume: "PDF 简历",
  docx_resume: "Word 简历",
  cert_image: "获奖证书",
  transcript_image: "成绩单",
  project_screenshot: "项目截图",
  id_photo: "证件照",
  manual: "手动录入",
};

interface FactEvidenceBadgeProps {
  factRefs: string[];
  factsById: Record<string, FactItem>;
  allFacts: FactItem[];
  onToggleRef: (factId: string) => void;
}

const POPOVER_WIDTH = 320;
const VIEWPORT_MARGIN = 8;
const POPOVER_GAP = 6;

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export const FactEvidenceBadge: React.FC<FactEvidenceBadgeProps> = ({
  factRefs,
  factsById,
  allFacts,
  onToggleRef,
}) => {
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [pos, setPos] = useState<PopoverPos>({ left: 16, top: 80, maxHeight: 380 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const bound = factRefs.map((id) => factsById[id]).filter(Boolean);
  const hasUnverified = bound.some((f) => f.verification_status !== "verified");

  const filteredFacts = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return allFacts;
    return allFacts.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        (f.source_ref || "").toLowerCase().includes(q) ||
        (SOURCE_TYPE_LABELS[f.source_type] || "").toLowerCase().includes(q)
    );
  }, [allFacts, filterText]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, vw - POPOVER_WIDTH - VIEWPORT_MARGIN)
    );

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN - POPOVER_GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - POPOVER_GAP;

    if (spaceBelow >= 300 || spaceBelow >= spaceAbove) {
      setPos({
        left,
        top: Math.max(VIEWPORT_MARGIN, rect.bottom + POPOVER_GAP),
        maxHeight: Math.max(200, Math.min(420, spaceBelow)),
      });
    } else {
      setPos({
        left,
        bottom: Math.max(VIEWPORT_MARGIN, vh - rect.top + POPOVER_GAP),
        maxHeight: Math.max(200, Math.min(420, spaceAbove)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, bound.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onScrollOrResize = () => updatePosition();

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        data-testid="fact-evidence-trigger"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
          bound.length === 0
            ? "bg-slate-100 text-slate-500 hover:bg-slate-200"
            : hasUnverified
            ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100/70"
            : "bg-sky-50 text-[#0f6eb4] ring-1 ring-sky-200 hover:bg-sky-100/70"
        }`}
        title="点击查看或关联信息来源"
      >
        <Link2 className="h-3 w-3" />
        {bound.length > 0 ? `${bound.length} 个来源` : "关联来源"}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            data-testid="fact-evidence-popover"
            style={{
              position: "fixed",
              left: `${pos.left}px`,
              ...(pos.top !== undefined ? { top: `${pos.top}px` } : { bottom: `${pos.bottom}px` }),
              width: `${POPOVER_WIDTH}px`,
              maxHeight: `${pos.maxHeight}px`,
            }}
            className="z-[70] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 text-left shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex shrink-0 items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-800">
                已关联来源（{bound.length}）
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="关闭"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {bound.length === 0 ? (
              <p className="mb-2 shrink-0 text-[11px] text-slate-500">
                暂未关联来源，可从下方列表勾选对应的项目或文件记录。
              </p>
            ) : (
              <div className="mb-2 max-h-36 shrink-0 space-y-1.5 overflow-y-auto pr-0.5 rc-scroll">
                {bound.map((fact) => (
                  <div
                    key={fact.id}
                    className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">
                        {fact.title}
                      </span>
                      {fact.verification_status === "verified" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : fact.has_unconfirmed_metrics ? (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                      <span className="shrink-0 rounded bg-white px-1 ring-1 ring-slate-200">
                        {SOURCE_TYPE_LABELS[fact.source_type]}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{fact.source_ref || "手动录入"}</span>
                    </div>
                    {fact.source_excerpt && (
                      <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-600">
                        “{fact.source_excerpt}”
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col border-t border-slate-100 pt-2">
              <div className="mb-1.5 flex shrink-0 items-center justify-between">
                <span className="text-[10px] font-medium text-slate-500">
                  选择关联来源（{allFacts.length}）
                </span>
              </div>
              {allFacts.length > 8 && (
                <div className="relative mb-1.5 shrink-0">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                  <input
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="筛选来源..."
                    className="w-full rounded border border-slate-200 bg-slate-50 py-1 pl-6 pr-2 text-[11px] outline-none focus:border-[#0f6eb4] focus:bg-white"
                  />
                </div>
              )}
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5 rc-scroll">
                {filteredFacts.length === 0 ? (
                  <div className="py-2 text-center text-[10.5px] text-slate-400">
                    无匹配来源
                  </div>
                ) : (
                  filteredFacts.map((f) => {
                    const checked = factRefs.includes(f.id);
                    return (
                      <label
                        key={f.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[11px] transition hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleRef(f.id)}
                          className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-[#0f6eb4]"
                        />
                        <span className="min-w-0 flex-1 truncate text-slate-700" title={f.title}>
                          {f.title}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
