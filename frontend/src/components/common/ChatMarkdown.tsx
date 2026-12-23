import React from "react";
import { renderRichInline } from "../../engine/richText";

interface ChatMarkdownProps {
  text: string;
  className?: string;
}

const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const UL_RE = /^\s*[-*•]\s+(.+)$/;
const OL_RE = /^\s*(\d+)\.\s+(.+)$/;
const INLINE_CODE_RE = /`([^`\n]+)`/g;

/**
 * 渲染行内 Markdown：先拆出 `行内代码`，其余文本交由纯 React 安全解析器 renderRichInline 处理，
 * 严禁使用 dangerouslySetInnerHTML。
 */
function renderInlineWithCode(text: string, keyPrefix: string): React.ReactNode[] {
  const input = text || "";
  if (!input) return [];
  const out: React.ReactNode[] = [];
  let cursor = 0;
  let idx = 0;
  INLINE_CODE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_CODE_RE.exec(input)) !== null) {
    if (m.index > cursor) {
      out.push(...renderRichInline(input.slice(cursor, m.index), `${keyPrefix}_t${idx++}`));
    }
    out.push(
      <code
        key={`${keyPrefix}_c${idx++}`}
        className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[10.5px] text-slate-800"
      >
        {m[1]}
      </code>
    );
    cursor = m.index + m[0].length;
  }
  if (cursor < input.length) {
    out.push(...renderRichInline(input.slice(cursor), `${keyPrefix}_tail`));
  }
  return out;
}

/**
 * 安全轻量 Markdown 渲染器（供 AI 助手对话与模拟面试官消息复用）。
 * 支持：**加粗**、*斜体*、`行内代码`、多行代码块、标题、无序/有序列表、[链接](url) 与 【待确认】。
 */
export const ChatMarkdown: React.FC<ChatMarkdownProps> = ({ text, className = "" }) => {
  const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];

  let i = 0;
  let keyIdx = 0;
  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块 ```...```
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`cb_${keyIdx++}`}
          className="my-1.5 overflow-x-auto rounded-md bg-slate-900 px-2.5 py-1.5 font-mono text-[10.5px] leading-relaxed text-slate-100"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // 空行
    if (!line.trim()) {
      blocks.push(<div key={`sp_${keyIdx++}`} className="h-1.5" />);
      i += 1;
      continue;
    }

    // 标题
    const hMatch = HEADING_RE.exec(line.trim());
    if (hMatch) {
      blocks.push(
        <div
          key={`h_${keyIdx++}`}
          className="mt-1.5 font-semibold text-slate-900"
        >
          {renderInlineWithCode(hMatch[2], `h_${keyIdx}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // 无序列表项
    const ulMatch = UL_RE.exec(line);
    if (ulMatch) {
      blocks.push(
        <div key={`ul_${keyIdx++}`} className="flex items-start gap-1.5 pl-0.5">
          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
          <div className="min-w-0 flex-1">{renderInlineWithCode(ulMatch[1], `ul_${keyIdx}`)}</div>
        </div>
      );
      i += 1;
      continue;
    }

    // 有序列表项
    const olMatch = OL_RE.exec(line);
    if (olMatch) {
      blocks.push(
        <div key={`ol_${keyIdx++}`} className="flex items-start gap-1.5 pl-0.5">
          <span className="shrink-0 font-medium text-slate-500 tabular-nums">{olMatch[1]}.</span>
          <div className="min-w-0 flex-1">{renderInlineWithCode(olMatch[2], `ol_${keyIdx}`)}</div>
        </div>
      );
      i += 1;
      continue;
    }

    // 普通段落
    blocks.push(
      <div key={`p_${keyIdx++}`} className="break-words">
        {renderInlineWithCode(line, `p_${keyIdx}`)}
      </div>
    );
    i += 1;
  }

  return <div className={`space-y-0.5 ${className}`}>{blocks}</div>;
};
