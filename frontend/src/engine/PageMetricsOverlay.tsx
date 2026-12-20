import React, { useEffect } from "react";
import type { PageMetrics } from "../store/useWorkbenchStore";

export const A4_HEIGHT_MM = 297;
export const PX_PER_MM = 96 / 25.4;
export const A4_HEIGHT_PX = A4_HEIGHT_MM * PX_PER_MM;

/**
 * 精确测量 `.rc-page` 内部真实内容高度（不受 `min-height: 297mm` 或 `transform: scale()` 干扰）。
 * 单栏取 `.rc-main` 底边 + 下内边距；双栏取 `.rc-sidebar` 与 `.rc-main` 各自最后子元素底边的较大值。
 */
export function measureRealContentHeightPx(pageEl: HTMLElement): number {
  const cs = window.getComputedStyle(pageEl);
  const padBottom = parseFloat(cs.paddingBottom) || 0;

  const sidebar = pageEl.querySelector<HTMLElement>(":scope > .rc-sidebar");
  const main = pageEl.querySelector<HTMLElement>(":scope > .rc-main");

  const measureColumnContentBottom = (col: HTMLElement): number => {
    const colCs = window.getComputedStyle(col);
    const colPadBottom = parseFloat(colCs.paddingBottom) || 0;
    const children = Array.from(col.children) as HTMLElement[];
    let maxBottom = col.offsetTop;
    for (const ch of children) {
      const bottom = col.offsetTop + ch.offsetTop + ch.offsetHeight;
      if (bottom > maxBottom) maxBottom = bottom;
    }
    return maxBottom + colPadBottom;
  };

  if (sidebar && main) {
    return Math.max(
      measureColumnContentBottom(sidebar),
      measureColumnContentBottom(main)
    );
  }

  if (main) {
    return main.offsetTop + main.offsetHeight + padBottom;
  }

  const children = Array.from(pageEl.children) as HTMLElement[];
  let maxBottom = 0;
  for (const ch of children) {
    const bottom = ch.offsetTop + ch.offsetHeight;
    if (bottom > maxBottom) maxBottom = bottom;
  }
  return maxBottom + padBottom;
}

export function calculatePageMetrics(contentHeightPx: number, targetPages = 1): PageMetrics {
  const safePx = Math.max(0, contentHeightPx);
  const contentHeightMm = Number((safePx / PX_PER_MM).toFixed(1));
  // 容忍 4px（约 1mm）亚像素/字体舍入误差，避免刚好一页时误判成 2 页
  const pageCount = Math.max(1, Math.ceil(Math.max(1, safePx - 4) / A4_HEIGHT_PX));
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

/**
 * 纯测高与指标上报器：实时监听内容容器变化并计算真实饱满度与总页数。
 * 多页的视觉拆分由 CanvasStage 直接渲染为多张独立 A4 纸张卡片。
 */
export const PageMetricsOverlay: React.FC<PageMetricsOverlayProps> = ({
  pageRef,
  targetPages,
  onMetricsChange,
}) => {
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;

    let rafId = 0;
    const measure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const measured = measureRealContentHeightPx(el);
        onMetricsChange(calculatePageMetrics(measured, targetPages));
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const main = el.querySelector(":scope > .rc-main");
    const sidebar = el.querySelector(":scope > .rc-sidebar");
    if (main) ro.observe(main);
    if (sidebar) ro.observe(sidebar);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [pageRef, targetPages, onMetricsChange]);

  return null;
};
