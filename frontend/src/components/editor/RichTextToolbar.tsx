import React, { useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Palette,
  Redo2,
  RemoveFormatting,
  Subscript,
  Superscript,
  Underline,
  Undo2,
} from "lucide-react";
import { api } from "../../api/client";
import { stripRichFormatting } from "../../engine/richText";
import type { BulletsStyle, TextAlign } from "../../types/resume";

export interface ActiveTextFieldTarget {
  label: string;
  getEl: () => HTMLTextAreaElement | null;
  getValue: () => string;
  apply: (next: string) => void;
  getBulletsStyle?: () => BulletsStyle;
  setBulletsStyle?: (style: BulletsStyle) => void;
  getTextAlign?: () => TextAlign;
  setTextAlign?: (align: TextAlign) => void;
}

const COLOR_PRESETS = [
  "#111827",
  "#374151",
  "#0f6eb4",
  "#1d4ed8",
  "#0d7a72",
  "#047857",
  "#b45309",
  "#be123c",
];

const SIZE_PRESETS = [
  { label: "小", value: "8.5pt" },
  { label: "标准", value: "9.4pt" },
  { label: "稍大", value: "10.5pt" },
  { label: "大", value: "12pt" },
];

interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  sup: boolean;
  sub: boolean;
  link: boolean;
  color: string | null;
}

const EMPTY_FORMATS: ActiveFormats = {
  bold: false,
  italic: false,
  underline: false,
  sup: false,
  sub: false,
  link: false,
  color: null,
};

function isWrapped(text: string, start: number, end: number, before: string, after: string): boolean {
  const bLen = before.length;
  const aLen = after.length;
  // 选中内容自身被包裹
  if (end - start >= bLen + aLen) {
    const inner = text.slice(start, end);
    if (inner.startsWith(before) && inner.endsWith(after)) {
      if (before === "*" && after === "*") {
        // 区分 *斜体* 与 **加粗**
        if (inner.startsWith("**") && inner.endsWith("**")) return false;
      }
      return true;
    }
  }
  // 选区/光标紧贴在标记内部
  const pre = text.slice(Math.max(0, start - bLen), start);
  const post = text.slice(end, end + aLen);
  if (pre === before && post === after) {
    if (before === "*" && after === "*") {
      const pre2 = text.slice(Math.max(0, start - 2), start);
      const post2 = text.slice(end, end + 2);
      if (pre2 === "**" && post2 === "**") return false;
    }
    return true;
  }
  // 向上扫描光标是否处于成对标签内
  if (before.startsWith("<") && after.startsWith("</")) {
    const openIdx = text.lastIndexOf(before, start);
    const closeIdx = text.indexOf(after, end);
    if (openIdx !== -1 && closeIdx !== -1) {
      const midClose = text.indexOf(after, openIdx);
      if (midClose === closeIdx) return true;
    }
  }
  return false;
}

function detectActiveFormats(target: ActiveTextFieldTarget | null): ActiveFormats {
  if (!target) return EMPTY_FORMATS;
  const el = target.getEl();
  const text = target.getValue();
  const start = el ? el.selectionStart : 0;
  const end = el ? el.selectionEnd : 0;

  let color: string | null = null;
  const colorRe = /<span\s+style="color:\s*(#[0-9a-fA-F]{3,6})\s*;?">([\s\S]*?)<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = colorRe.exec(text)) !== null) {
    const mStart = m.index;
    const mEnd = m.index + m[0].length;
    if (start >= mStart && end <= mEnd) {
      color = m[1];
      break;
    }
  }

  let link = false;
  const linkRe = /(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g;
  while ((m = linkRe.exec(text)) !== null) {
    if (start >= m.index && end <= m.index + m[0].length) {
      link = true;
      break;
    }
  }

  return {
    bold: isWrapped(text, start, end, "**", "**"),
    italic: isWrapped(text, start, end, "*", "*"),
    underline: isWrapped(text, start, end, "<u>", "</u>"),
    sup: isWrapped(text, start, end, "<sup>", "</sup>"),
    sub: isWrapped(text, start, end, "<sub>", "</sub>"),
    link,
    color,
  };
}

interface RichTextToolbarProps {
  activeTarget: ActiveTextFieldTarget | null;
  selectionTick?: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export const RichTextToolbar: React.FC<RichTextToolbarProps> = ({
  activeTarget,
  selectionTick = 0,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}) => {
  const [colorOpen, setColorOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [tip, setTip] = useState("");
  const [localTick, setLocalTick] = useState(0);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onSelChange = () => setLocalTick((t) => t + 1);
    document.addEventListener("selectionchange", onSelChange);
    return () => document.removeEventListener("selectionchange", onSelChange);
  }, []);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _refreshDeps = selectionTick + localTick;
  void _refreshDeps;
  const formats = detectActiveFormats(activeTarget);
  const hasTarget = Boolean(activeTarget);

  const flashTip = (msg: string) => {
    setTip(msg);
    setTimeout(() => setTip(""), 2000);
  };

  const keepFocus = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  const runToggleWrap = (
    wrapBefore: string,
    wrapAfter: string,
    fallbackText = "文本"
  ) => {
    if (!activeTarget) return;
    const el = activeTarget.getEl();
    const cur = activeTarget.getValue();
    const start = el ? el.selectionStart : cur.length;
    const end = el ? el.selectionEnd : cur.length;
    const bLen = wrapBefore.length;
    const aLen = wrapAfter.length;

    // 1. 选区自身已被标记包裹 → 取消包裹
    if (end - start >= bLen + aLen) {
      const inner = cur.slice(start, end);
      if (inner.startsWith(wrapBefore) && inner.endsWith(wrapAfter)) {
        const unwrapped = inner.slice(bLen, inner.length - aLen);
        activeTarget.apply(`${cur.slice(0, start)}${unwrapped}${cur.slice(end)}`);
        requestAnimationFrame(() => {
          el?.focus();
          el?.setSelectionRange(start, start + unwrapped.length);
          setLocalTick((t) => t + 1);
        });
        return;
      }
    }

    // 2. 选区紧贴在标记内部 → 取消外侧包裹
    const pre = cur.slice(Math.max(0, start - bLen), start);
    const post = cur.slice(end, end + aLen);
    if (pre === wrapBefore && post === wrapAfter) {
      const selected = cur.slice(start, end);
      activeTarget.apply(
        `${cur.slice(0, start - bLen)}${selected}${cur.slice(end + aLen)}`
      );
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(start - bLen, end - bLen);
        setLocalTick((t) => t + 1);
      });
      return;
    }

    // 3. 否则添加包裹
    const selected = cur.slice(start, end) || fallbackText;
    const next = `${cur.slice(0, start)}${wrapBefore}${selected}${wrapAfter}${cur.slice(end)}`;
    activeTarget.apply(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + bLen, start + bLen + selected.length);
      setLocalTick((t) => t + 1);
    });
  };

  const handleInsertLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTarget || !linkUrl.trim()) return;
    const el = activeTarget.getEl();
    const cur = activeTarget.getValue();
    const start = el ? el.selectionStart : cur.length;
    const end = el ? el.selectionEnd : cur.length;
    const text = linkLabel.trim() || cur.slice(start, end) || linkUrl.trim();
    const rawUrl = linkUrl.trim();
    const url = /^(https?:\/\/|mailto:|tel:)/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const next = `${cur.slice(0, start)}[${text}](${url})${cur.slice(end)}`;
    activeTarget.apply(next);
    setLinkOpen(false);
    setLinkLabel("");
    setLinkUrl("");
    requestAnimationFrame(() => {
      el?.focus();
      setLocalTick((t) => t + 1);
    });
  };

  const handleClearFormat = () => {
    if (!activeTarget) return;
    const el = activeTarget.getEl();
    const cur = activeTarget.getValue();
    const start = el ? el.selectionStart : 0;
    const end = el ? el.selectionEnd : cur.length;
    if (start !== end) {
      const cleaned = stripRichFormatting(cur.slice(start, end));
      activeTarget.apply(`${cur.slice(0, start)}${cleaned}${cur.slice(end)}`);
    } else {
      activeTarget.apply(stripRichFormatting(cur));
    }
    requestAnimationFrame(() => {
      el?.focus();
      setLocalTick((t) => t + 1);
    });
  };

  const handleInsertImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeTarget) return;
    setUploading(true);
    try {
      const res = await api.uploadInlineImage(file);
      const el = activeTarget.getEl();
      const cur = activeTarget.getValue();
      const pos = el ? el.selectionEnd : cur.length;
      const snippet = `![${file.name.replace(/\.[^.]+$/, "")}](${res.url})`;
      const prefix = pos > 0 && cur[pos - 1] !== "\n" ? "\n" : "";
      activeTarget.apply(`${cur.slice(0, pos)}${prefix}${snippet}${cur.slice(pos)}`);
      flashTip("图片已插入");
    } catch (err) {
      flashTip(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
      if (imgInputRef.current) imgInputRef.current.value = "";
    }
  };

  const bulletsStyle = activeTarget?.getBulletsStyle?.() || "disc";
  const textAlign = activeTarget?.getTextAlign?.() || "left";
  const canList = Boolean(activeTarget?.setBulletsStyle);
  const canAlign = Boolean(activeTarget?.setTextAlign);

  const btnCls = (active = false) =>
    `inline-flex h-6 w-6 shrink-0 items-center justify-center rounded transition disabled:cursor-not-allowed disabled:opacity-30 ${
      active
        ? "bg-[#0f6eb4] text-white shadow-xs ring-1 ring-[#0f6eb4]"
        : "text-slate-600 hover:bg-sky-50 hover:text-[#0f6eb4]"
    }`;

  return (
    <div className="sticky top-0 z-20 shrink-0 space-y-1 border-b border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-sm">
      {/* 第 1 行：历史 + 局部字符样式 */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onUndo}
          disabled={!canUndo}
          className={btnCls(false)}
          title="撤销 (Ctrl+Z)"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onRedo}
          disabled={!canRedo}
          className={btnCls(false)}
          title="恢复 (Ctrl+Shift+Z)"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-slate-200" />

        <select
          aria-label="文字大小"
          defaultValue=""
          disabled={!hasTarget}
          onChange={(e) => {
            const val = e.target.value;
            if (!val) return;
            runToggleWrap(`<span style="font-size:${val}">`, "</span>", "文字");
            e.target.value = "";
          }}
          className="h-6 rounded border border-slate-200 bg-slate-50 px-1 text-[10.5px] text-slate-700 outline-none hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
          title="设置选中文字字号"
        >
          <option value="">字号</option>
          {SIZE_PRESETS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label} ({s.value})
            </option>
          ))}
        </select>

        <div className="relative">
          <button
            type="button"
            disabled={!hasTarget}
            onMouseDown={keepFocus}
            onClick={() => {
              setColorOpen((v) => !v);
              setLinkOpen(false);
            }}
            className={btnCls(Boolean(formats.color))}
            title="文字颜色"
          >
            <Palette className="h-3.5 w-3.5" />
            {formats.color && (
              <span
                className="sr-only"
                data-active-color={formats.color}
              />
            )}
          </button>
          {colorOpen && hasTarget && (
            <div className="absolute left-0 top-7 z-30 flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    runToggleWrap(`<span style="color:${c}">`, "</span>", "文字");
                    setColorOpen(false);
                  }}
                  className={`h-4.5 w-4.5 rounded-full border border-white transition hover:scale-110 ${
                    formats.color?.toLowerCase() === c.toLowerCase()
                      ? "ring-2 ring-slate-900"
                      : "ring-1 ring-slate-300"
                  }`}
                  style={{ backgroundColor: c }}
                  title={c}
                />
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!hasTarget}
          onMouseDown={keepFocus}
          onClick={() => runToggleWrap("**", "**", "关键词")}
          className={btnCls(hasTarget && formats.bold)}
          title="加粗"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!hasTarget}
          onMouseDown={keepFocus}
          onClick={() => runToggleWrap("*", "*", "斜体")}
          className={btnCls(hasTarget && formats.italic)}
          title="斜体"
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!hasTarget}
          onMouseDown={keepFocus}
          onClick={() => runToggleWrap("<u>", "</u>", "下划线")}
          className={btnCls(hasTarget && formats.underline)}
          title="下划线"
        >
          <Underline className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!hasTarget}
          onMouseDown={keepFocus}
          onClick={() => {
            if (!activeTarget) return;
            const el = activeTarget.getEl();
            const cur = activeTarget.getValue();
            if (el && el.selectionStart !== el.selectionEnd) {
              setLinkLabel(cur.slice(el.selectionStart, el.selectionEnd));
            }
            setLinkOpen((v) => !v);
            setColorOpen(false);
          }}
          className={btnCls(hasTarget && formats.link)}
          title="插入链接"
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!hasTarget}
          onMouseDown={keepFocus}
          onClick={() => runToggleWrap("<sup>", "</sup>", "2")}
          className={btnCls(hasTarget && formats.sup)}
          title="上标"
        >
          <Superscript className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!hasTarget}
          onMouseDown={keepFocus}
          onClick={() => runToggleWrap("<sub>", "</sub>", "2")}
          className={btnCls(hasTarget && formats.sub)}
          title="下标"
        >
          <Subscript className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 第 2 行：列表 + 四向对齐（含居右）+ 插图/清除 + 当前编辑区域高亮标识 */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!canList}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setBulletsStyle?.("decimal")}
            className={btnCls(canList && bulletsStyle === "decimal")}
            title="有序编号列表"
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canList}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setBulletsStyle?.("disc")}
            className={btnCls(canList && bulletsStyle === "disc")}
            title="无序圆点列表"
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canList}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setBulletsStyle?.("none")}
            className={btnCls(canList && bulletsStyle === "none")}
            title="无符号纯段落"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            disabled={!canAlign}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setTextAlign?.("left")}
            className={btnCls(canAlign && textAlign === "left")}
            title="左对齐"
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canAlign}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setTextAlign?.("center")}
            className={btnCls(canAlign && textAlign === "center")}
            title="居中对齐"
          >
            <AlignCenter className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canAlign}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setTextAlign?.("right")}
            className={btnCls(canAlign && textAlign === "right")}
            title="右对齐（居右）"
          >
            <AlignRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canAlign}
            onMouseDown={keepFocus}
            onClick={() => activeTarget?.setTextAlign?.("justify")}
            className={btnCls(canAlign && textAlign === "justify")}
            title="两端对齐"
          >
            <AlignJustify className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            disabled={!hasTarget || uploading}
            onMouseDown={keepFocus}
            onClick={() => imgInputRef.current?.click()}
            className={btnCls(false)}
            title="在当前位置插入图片"
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>
          <input
            ref={imgInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleInsertImage}
          />

          <button
            type="button"
            disabled={!hasTarget}
            onMouseDown={keepFocus}
            onClick={handleClearFormat}
            className={btnCls(false)}
            title="清除格式"
          >
            <RemoveFormatting className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* 右侧高亮状态胶囊 */}
        {tip ? (
          <span className="truncate rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
            {tip}
          </span>
        ) : activeTarget ? (
          <span
            className="truncate rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-[#0f6eb4] ring-1 ring-[#0f6eb4]/30"
            title={`当前编辑：${activeTarget.label}`}
          >
            ● {activeTarget.label}
          </span>
        ) : null}
      </div>

      {linkOpen && hasTarget && (
        <form
          onSubmit={handleInsertLink}
          className="mt-1 flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-1.5"
        >
          <input
            value={linkLabel}
            onChange={(e) => setLinkLabel(e.target.value)}
            placeholder="显示文字"
            className="w-24 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-[#0f6eb4]"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://..."
            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-[#0f6eb4]"
            required
          />
          <button
            type="submit"
            className="rounded bg-[#0f6eb4] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#0d5e9b]"
          >
            插入
          </button>
          <button
            type="button"
            onClick={() => setLinkOpen(false)}
            className="rounded px-1.5 py-1 text-[11px] text-slate-500 hover:bg-slate-200"
          >
            取消
          </button>
        </form>
      )}

      {!hasTarget && !tip && (
        <div className="text-[10px] text-slate-400">
          未选中文本框 · 请先点击下方任意内容区
        </div>
      )}
    </div>
  );
};
