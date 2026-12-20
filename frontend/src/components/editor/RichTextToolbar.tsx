import React, { useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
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

interface RichTextToolbarProps {
  activeTarget: ActiveTextFieldTarget | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export const RichTextToolbar: React.FC<RichTextToolbarProps> = ({
  activeTarget,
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
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const flashTip = (msg: string) => {
    setTip(msg);
    setTimeout(() => setTip(""), 2000);
  };

  const runTransform = (
    wrapBefore: string,
    wrapAfter: string,
    fallbackText = "文本"
  ) => {
    if (!activeTarget) {
      flashTip("请先点击下方文本框");
      return;
    }
    const el = activeTarget.getEl();
    const cur = activeTarget.getValue();
    const start = el ? el.selectionStart : cur.length;
    const end = el ? el.selectionEnd : cur.length;
    const selected = cur.slice(start, end) || fallbackText;
    const next = `${cur.slice(0, start)}${wrapBefore}${selected}${wrapAfter}${cur.slice(end)}`;
    activeTarget.apply(next);
    requestAnimationFrame(() => {
      el?.focus();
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
  };

  const handleClearFormat = () => {
    if (!activeTarget) {
      flashTip("请先点击下方文本框");
      return;
    }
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
  const btnCls =
    "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35";

  return (
    <div className="sticky top-0 z-20 shrink-0 border-b border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-sm">
      <div className="flex flex-wrap items-center gap-0.5">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className={btnCls}
          title="撤销 (Ctrl+Z)"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className={btnCls}
          title="恢复 (Ctrl+Shift+Z)"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-slate-200" />

        <select
          aria-label="文字大小"
          defaultValue=""
          onChange={(e) => {
            const val = e.target.value;
            if (!val) return;
            runTransform(`<span style="font-size:${val}">`, "</span>", "文字");
            e.target.value = "";
          }}
          className="h-6 rounded border border-slate-200 bg-slate-50 px-1 text-[10.5px] text-slate-700 outline-none hover:border-slate-300"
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
            onClick={() => {
              setColorOpen((v) => !v);
              setLinkOpen(false);
            }}
            className={btnCls}
            title="文字颜色"
          >
            <Palette className="h-3.5 w-3.5" />
          </button>
          {colorOpen && (
            <div className="absolute left-0 top-7 z-30 flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    runTransform(`<span style="color:${c}">`, "</span>", "文字");
                    setColorOpen(false);
                  }}
                  className="h-4.5 w-4.5 rounded-full border border-white ring-1 ring-slate-300 hover:scale-110 transition"
                  style={{ backgroundColor: c }}
                  title={c}
                />
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => runTransform("**", "**", "关键词")}
          className={btnCls}
          title="加粗"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => runTransform("*", "*", "斜体")}
          className={btnCls}
          title="斜体"
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => runTransform("<u>", "</u>", "下划线")}
          className={btnCls}
          title="下划线"
        >
          <Underline className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!activeTarget) {
              flashTip("请先点击下方文本框");
              return;
            }
            const el = activeTarget.getEl();
            const cur = activeTarget.getValue();
            if (el && el.selectionStart !== el.selectionEnd) {
              setLinkLabel(cur.slice(el.selectionStart, el.selectionEnd));
            }
            setLinkOpen((v) => !v);
            setColorOpen(false);
          }}
          className={btnCls}
          title="插入链接"
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => runTransform("<sup>", "</sup>", "2")}
          className={btnCls}
          title="上标"
        >
          <Superscript className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => runTransform("<sub>", "</sub>", "2")}
          className={btnCls}
          title="下标"
        >
          <Subscript className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-slate-200" />

        <button
          type="button"
          disabled={!activeTarget?.setBulletsStyle}
          onClick={() => activeTarget?.setBulletsStyle?.("decimal")}
          className={`${btnCls} ${
            activeTarget?.setBulletsStyle && bulletsStyle === "decimal"
              ? "bg-sky-100 text-[#0f6eb4]"
              : ""
          }`}
          title="有序编号列表"
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!activeTarget?.setBulletsStyle}
          onClick={() => activeTarget?.setBulletsStyle?.("disc")}
          className={`${btnCls} ${
            activeTarget?.setBulletsStyle && bulletsStyle === "disc"
              ? "bg-sky-100 text-[#0f6eb4]"
              : ""
          }`}
          title="无序圆点列表"
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!activeTarget?.setBulletsStyle}
          onClick={() => activeTarget?.setBulletsStyle?.("none")}
          className={`${btnCls} ${
            activeTarget?.setBulletsStyle && bulletsStyle === "none"
              ? "bg-sky-100 text-[#0f6eb4]"
              : ""
          }`}
          title="无符号纯段落"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={!activeTarget?.setTextAlign}
          onClick={() => activeTarget?.setTextAlign?.("left")}
          className={`${btnCls} ${
            activeTarget?.setTextAlign && textAlign === "left"
              ? "bg-sky-100 text-[#0f6eb4]"
              : ""
          }`}
          title="左对齐"
        >
          <AlignLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!activeTarget?.setTextAlign}
          onClick={() => activeTarget?.setTextAlign?.("center")}
          className={`${btnCls} ${
            activeTarget?.setTextAlign && textAlign === "center"
              ? "bg-sky-100 text-[#0f6eb4]"
              : ""
          }`}
          title="居中对齐"
        >
          <AlignCenter className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!activeTarget?.setTextAlign}
          onClick={() => activeTarget?.setTextAlign?.("justify")}
          className={`${btnCls} ${
            activeTarget?.setTextAlign && textAlign === "justify"
              ? "bg-sky-100 text-[#0f6eb4]"
              : ""
          }`}
          title="两端对齐"
        >
          <AlignJustify className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-slate-200" />

        <button
          type="button"
          disabled={uploading}
          onClick={() => {
            if (!activeTarget) {
              flashTip("请先点击下方文本框");
              return;
            }
            imgInputRef.current?.click();
          }}
          className={btnCls}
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
          onClick={handleClearFormat}
          className={btnCls}
          title="清除格式"
        >
          <RemoveFormatting className="h-3.5 w-3.5" />
        </button>
      </div>

      {linkOpen && (
        <form onSubmit={handleInsertLink} className="mt-1.5 flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-1.5">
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

      {!activeTarget && !tip && (
        <div className="mt-1 text-[10px] text-slate-400">
          点击下方任意文本框并选中文字即可设置格式
        </div>
      )}
      {tip && <div className="mt-1 text-[10px] font-medium text-[#0f6eb4]">{tip}</div>}
    </div>
  );
};
