import React from "react";
import { withAccessTokenUrl } from "../api/auth";

const ASSET_IMG_RE = /^\/api\/v1\/assets\/[A-Za-z0-9_-]+\/file(?:\?.*)?$/;

export function sanitizeLinkUrl(url: string): string {
  const clean = (url || "").trim();
  if (!clean) return "";
  if (/^(https?:\/\/|mailto:|tel:)/i.test(clean)) return clean;
  if (clean.includes(".") && !clean.includes(" ")) return `https://${clean}`;
  return "";
}

export function sanitizeImageSrc(src: string): string {
  const clean = (src || "").trim();
  if (ASSET_IMG_RE.test(clean)) return clean;
  if (/^https?:\/\//i.test(clean)) return clean;
  return "";
}

export interface RichRenderOptions {
  canvasZoom?: number;
  onResizeInlineImage?: (src: string, widthPx: number | null) => void;
}

const IMG_WIDTH_MIN = 60;
const IMG_WIDTH_MAX = 620;

export function parseImageAltWidth(rawAlt: string): { alt: string; widthPx?: number } {
  const m = /^(.*?)\|w=(\d{2,3})$/.exec(rawAlt || "");
  if (!m) return { alt: rawAlt || "" };
  const clamped = Math.max(IMG_WIDTH_MIN, Math.min(IMG_WIDTH_MAX, parseInt(m[2], 10)));
  return { alt: m[1], widthPx: clamped };
}

interface ResizableInlineImageProps {
  src: string;
  alt: string;
  widthPx?: number;
  canvasZoom?: number;
  onResize?: (src: string, widthPx: number | null) => void;
}

const ResizableInlineImage: React.FC<ResizableInlineImageProps> = ({
  src,
  alt,
  widthPx,
  canvasZoom = 1,
  onResize,
}) => {
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [draftWidth, setDraftWidth] = React.useState<number | null>(null);
  const effectiveWidth = draftWidth ?? widthPx;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onResize) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const zoom = canvasZoom > 0 ? canvasZoom : 1;
    const rectW = imgRef.current?.getBoundingClientRect().width;
    const startWidth =
      widthPx ??
      (rectW && rectW > 0 ? Math.round(rectW / zoom) : 220);
    let latestWidth = Math.max(IMG_WIDTH_MIN, Math.min(IMG_WIDTH_MAX, Math.round(startWidth)));
    setDraftWidth(latestWidth);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      latestWidth = Math.max(
        IMG_WIDTH_MIN,
        Math.min(IMG_WIDTH_MAX, Math.round(startWidth + dx))
      );
      setDraftWidth(latestWidth);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDraftWidth(null);
      if (latestWidth !== widthPx) {
        onResize(src, latestWidth);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <span
      className={`rc-inline-img-wrap${draftWidth !== null ? " rc-resizing" : ""}`}
      onClick={(e) => e.stopPropagation()}
    >
      <img
        ref={imgRef}
        className="rc-inline-img"
        src={withAccessTokenUrl(src)}
        alt={alt}
        draggable={false}
        style={effectiveWidth ? { width: `${effectiveWidth}px`, maxHeight: "none" } : undefined}
      />
      {onResize && (
        <div
          className="rc-resize-handle rc-no-print"
          data-resize-role="inline-image"
          title="拖拽调整图片宽度（双击恢复自适应）"
          onPointerDown={handlePointerDown}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onResize(src, null);
          }}
        />
      )}
      {draftWidth !== null && (
        <span className="rc-resize-badge rc-no-print">{draftWidth}px</span>
      )}
    </span>
  );
};

/** 移除受支持的富文本标记，保留纯文本内容（供格式条「清除格式」使用）。 */
export function stripRichFormatting(text: string): string {
  return (text || "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, rawAlt: string) => parseImageAltWidth(rawAlt).alt)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<\/?(?:u|sup|sub|span)(?:\s+[^>]*)?>/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1");
}

function renderUnconfirmed(chunk: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(【待确认】|\[待确认\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(chunk)) !== null) {
    if (m.index > last) out.push(chunk.slice(last, m.index));
    out.push(
      <span key={`${keyPrefix}_uc_${i++}`} className="rc-unconfirmed">
        {m[0]}
      </span>
    );
    last = m.index + m[0].length;
  }
  if (last < chunk.length) out.push(chunk.slice(last));
  return out;
}

interface TokenMatch {
  index: number;
  length: number;
  render: (key: string) => React.ReactNode;
}

/**
 * 与后端 renderer.py 同构的纯 React 安全富文本解析器（严禁使用 dangerouslySetInnerHTML）。
 * 支持：**加粗**、*斜体*、<u>下划线</u>、<sup>上标</sup>、<sub>下标</sub>、
 * <span style="color:#RRGGBB">颜色</span>、<span style="font-size:Xpt">字号</span>、
 * [文字](url)、![说明](src) 以及 【待确认】 高亮。
 */
export function renderRichInline(
  text: string,
  keyPrefix = "rt",
  depth = 0,
  options?: RichRenderOptions
): React.ReactNode[] {
  const input = text || "";
  if (!input) return [];
  if (depth > 4) return renderUnconfirmed(input, keyPrefix);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let tokenIdx = 0;

  while (cursor < input.length) {
    const rest = input.slice(cursor);
    let best: TokenMatch | null = null;

    const consider = (cand: TokenMatch | null) => {
      if (!cand) return;
      if (!best || cand.index < best.index) {
        best = cand;
      }
    };

    // 1. 内联图片 ![alt](src) 或 ![alt|w=240](src)
    const imgM = /!\[([^\]]*)\]\(([^)\s]+)\)/.exec(rest);
    if (imgM) {
      const safeSrc = sanitizeImageSrc(imgM[2]);
      if (safeSrc) {
        const { alt, widthPx } = parseImageAltWidth(imgM[1]);
        consider({
          index: imgM.index,
          length: imgM[0].length,
          render: (key) => (
            <ResizableInlineImage
              key={key}
              src={safeSrc}
              alt={alt}
              widthPx={widthPx}
              canvasZoom={options?.canvasZoom}
              onResize={options?.onResizeInlineImage}
            />
          ),
        });
      }
    }

    // 2. 超链接 [label](url)
    const linkM = /(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
    if (linkM) {
      const safeUrl = sanitizeLinkUrl(linkM[2]);
      consider({
        index: linkM.index,
        length: linkM[0].length,
        render: (key) =>
          safeUrl ? (
            <a
              key={key}
              href={safeUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              {renderRichInline(linkM[1], `${key}_a`, depth + 1, options)}
            </a>
          ) : (
            <React.Fragment key={key}>{linkM[1]}</React.Fragment>
          ),
      });
    }

    // 3. 颜色 span
    const colorM = /<span\s+style="color:\s*(#[0-9a-fA-F]{3,6})\s*;?">([\s\S]*?)<\/span>/i.exec(rest);
    if (colorM) {
      consider({
        index: colorM.index,
        length: colorM[0].length,
        render: (key) => (
          <span key={key} style={{ color: colorM[1] }}>
            {renderRichInline(colorM[2], `${key}_c`, depth + 1, options)}
          </span>
        ),
      });
    }

    // 4. 字号 span
    const sizeM = /<span\s+style="font-size:\s*(\d+(?:\.\d+)?)pt\s*;?">([\s\S]*?)<\/span>/i.exec(rest);
    if (sizeM) {
      const pt = Math.max(7, Math.min(18, parseFloat(sizeM[1])));
      consider({
        index: sizeM.index,
        length: sizeM[0].length,
        render: (key) => (
          <span key={key} style={{ fontSize: `${pt}pt` }}>
            {renderRichInline(sizeM[2], `${key}_s`, depth + 1, options)}
          </span>
        ),
      });
    }

    // 5. 下划线 <u>
    const uM = /<u>([\s\S]*?)<\/u>/i.exec(rest);
    if (uM) {
      consider({
        index: uM.index,
        length: uM[0].length,
        render: (key) => (
          <u key={key}>{renderRichInline(uM[1], `${key}_u`, depth + 1, options)}</u>
        ),
      });
    }

    // 6. 上标 <sup>
    const supM = /<sup>([\s\S]*?)<\/sup>/i.exec(rest);
    if (supM) {
      consider({
        index: supM.index,
        length: supM[0].length,
        render: (key) => (
          <sup key={key}>{renderRichInline(supM[1], `${key}_sup`, depth + 1, options)}</sup>
        ),
      });
    }

    // 7. 下标 <sub>
    const subM = /<sub>([\s\S]*?)<\/sub>/i.exec(rest);
    if (subM) {
      consider({
        index: subM.index,
        length: subM[0].length,
        render: (key) => (
          <sub key={key}>{renderRichInline(subM[1], `${key}_sub`, depth + 1, options)}</sub>
        ),
      });
    }

    // 8. 加粗 **...**
    const boldM = /\*\*([^*]+)\*\*/.exec(rest);
    if (boldM) {
      consider({
        index: boldM.index,
        length: boldM[0].length,
        render: (key) => (
          <strong key={key}>{renderRichInline(boldM[1], `${key}_b`, depth + 1, options)}</strong>
        ),
      });
    }

    // 9. 斜体 *...*
    const italicM = /(?<!\*)\*([^*\n]+)\*(?!\*)/.exec(rest);
    if (italicM) {
      consider({
        index: italicM.index,
        length: italicM[0].length,
        render: (key) => (
          <em key={key}>{renderRichInline(italicM[1], `${key}_i`, depth + 1, options)}</em>
        ),
      });
    }

    if (!best) {
      nodes.push(...renderUnconfirmed(rest, `${keyPrefix}_tail_${tokenIdx++}`));
      break;
    }

    const picked = best as TokenMatch;
    if (picked.index > 0) {
      nodes.push(
        ...renderUnconfirmed(rest.slice(0, picked.index), `${keyPrefix}_pre_${tokenIdx++}`)
      );
    }
    nodes.push(picked.render(`${keyPrefix}_${tokenIdx++}`));
    cursor += picked.index + picked.length;
  }

  return nodes;
}
