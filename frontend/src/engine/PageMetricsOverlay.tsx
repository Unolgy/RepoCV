import React, { useEffect } from "react";
import type { PageMetrics } from "../store/useWorkbenchStore";

export const A4_HEIGHT_MM = 297;
export const PX_PER_MM = 96 / 25.4;
export const A4_HEIGHT_PX = A4_HEIGHT_MM * PX_PER_MM;

export function calculatePageMetrics(contentHeightPx: number, targetPages = 1): PageMetrics {
  const safePx = Math.max(0, contentHeightPx);
  const contentHeightMm = Number((safePx / PX_PER_MM).toFixed(1));
  // 容忍 2px 亚像素舍入误差，避免刚好一页时误判成 2 页
  const pageCount = Math.max(1, Math.ceil(Math.max(1, safePx - 2) / A4_HEIGHT_PX));
  const targetHeightMm = A4_HEIGHT_MM * targetPages;
  const fillPercent = Math.round((contentHeightMm / targetHeightMm) * 100);
  const overflowMm = Number(Math.max(0, contentHeightMm - targetHeightMm).toFixed(1));
  return {
    contentHeightPx: safePx,
    contentHeightMm,
    pageCount,
    fillPercent,
    overflowMm,
  };
}

interface PageMetricsOverlayProps {
  pageRef: React.RefObject<HTMLDivElement | null>;
  targetPages: number;
  pageCount: number;
  onMetricsChange: (metrics: PageMetrics) => void;
}

export const PageMetricsOverlay: React.FC<PageMetricsOverlayProps> = ({
  pageRef,
  targetPages,
  pageCount,
  onMetricsChange,
}) => {
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;

    const measure = () => {
      // 使用 scrollHeight 确保捕获超出 min-height 的真实内容高度
      const rectHeight = el.getBoundingClientRect().height;
      const scrollHeight = el.scrollHeight;
      const measured = Math.max(rectHeight, scrollHeight);
      onMetricsChange(calculatePageMetrics(measured, targetPages));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageRef, targetPages, onMetricsChange]);

  const lines: number[] = [];
  for (let p = 1; p < pageCount; p += 1) {
    lines.push(p);
  }
  // 即使刚好 1 页，也在接近底边处绘制极淡的 A4 底界参考线
  if (lines.length === 0) return null;

  return (
    <>
      {lines.map((idx) => (
        <div
          key={idx}
          className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
          style={{ top: `${idx * A4_HEIGHT_MM}mm` }}
        >
          <div className="w-full border-t-2 border-dashed border-rose-500/80" />
          <span className="absolute right-2 -top-5 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-medium text-white shadow-sm">
            第 {idx} 页边界 · 297mm（以下内容将换页）
          </span>
        </div>
      ))}
    </>
  );
};
