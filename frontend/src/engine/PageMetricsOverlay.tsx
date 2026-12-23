import React, { useEffect, useRef } from "react";
import type { PageMetrics } from "../store/useWorkbenchStore";

export const A4_HEIGHT_MM = 297;
export const PX_PER_MM = 96 / 25.4;
export const A4_HEIGHT_PX = A4_HEIGHT_MM * PX_PER_MM;

function getOffsetTopWithin(el: HTMLElement, ancestor: HTMLElement): number {
  let top = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== ancestor) {
    top += cur.offsetTop;
    const parent = cur.offsetParent as HTMLElement | null;
    if (!parent || !ancestor.contains(parent)) break;
    cur = parent;
  }
  return top;
}

/**
 * 实时计算所有手动分页垫片（[data-break-spacer-for]）所需高度，
 * 使「从新页开始」的模块或单条目在预览画布上立即真实跳转到下一页顶部（含相同上边距）。
 */
export function computeBreakSpacers(pageEl: HTMLElement): {
  spacers: Record<string, number>;
  maxDeltaPx: number;
} {
  const nodes = Array.from(
    pageEl.querySelectorAll<HTMLElement>("[data-break-spacer-for]")
  );
  if (nodes.length === 0) {
    return { spacers: {}, maxDeltaPx: 0 };
  }

  let padTop = parseFloat(window.getComputedStyle(pageEl).paddingTop) || 0;
  if (padTop < 1) {
    const main = pageEl.querySelector<HTMLElement>(":scope > .rc-main");
    if (main) {
      padTop = parseFloat(window.getComputedStyle(main).paddingTop) || 0;
    }
  }

  const spacers: Record<string, number> = {};
  const columnDeltas = new Map<HTMLElement, number>();

  for (const sp of nodes) {
    const key = sp.dataset.breakSpacerFor;
    if (!key) continue;
    const col =
      (sp.closest(".rc-sidebar, .rc-main, .rc-banner-left, .rc-banner-right") as HTMLElement | null) ??
      pageEl;
    const curDelta = columnDeltas.get(col) ?? 0;
    const curH = sp.offsetHeight;
    const yCur = getOffsetTopWithin(sp, pageEl);
    const yStart = yCur + curDelta;
    const pageIdx = Math.floor(Math.max(0, yStart - 1) / A4_HEIGHT_PX);
    const nextPageContentTop = (pageIdx + 1) * A4_HEIGHT_PX + padTop;
    const needed = Math.max(0, Math.round(nextPageContentTop - yStart));
    spacers[key] = needed;
    columnDeltas.set(col, curDelta + (needed - curH));
  }

  let maxDeltaPx = 0;
  for (const d of columnDeltas.values()) {
    if (d > maxDeltaPx) maxDeltaPx = d;
  }

  return { spacers, maxDeltaPx };
}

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
  breakSignature?: string;
  onBreakSpacersChange?: (spacers: Record<string, number>) => void;
  onMetricsChange: (metrics: PageMetrics) => void;
}

/**
 * 纯测高与指标上报器：实时监听内容容器变化、计算手动分页垫片高度并上报总页数。
 * 多页的视觉拆分由 CanvasStage 直接渲染为多张独立 A4 纸张卡片。
 */
export const PageMetricsOverlay: React.FC<PageMetricsOverlayProps> = ({
  pageRef,
  targetPages,
  breakSignature,
  onBreakSpacersChange,
  onMetricsChange,
}) => {
  const lastSpacersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;

    let rafId = 0;
    const measure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const { spacers: nextSpacers, maxDeltaPx } = computeBreakSpacers(el);
        const prevSpacers = lastSpacersRef.current;
        const prevKeys = Object.keys(prevSpacers);
        const nextKeys = Object.keys(nextSpacers);
        const spacersChanged =
          prevKeys.length !== nextKeys.length ||
          nextKeys.some((k) => Math.abs((nextSpacers[k] ?? 0) - (prevSpacers[k] ?? 0)) > 1);

        if (spacersChanged) {
          lastSpacersRef.current = nextSpacers;
          onBreakSpacersChange?.(nextSpacers);
        }

        const measured = measureRealContentHeightPx(el);
        const projected = spacersChanged ? measured + maxDeltaPx : measured;
        onMetricsChange(calculatePageMetrics(projected, targetPages));
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const main = el.querySelector(":scope > .rc-main");
    const sidebar = el.querySelector(":scope > .rc-sidebar");
    if (main) ro.observe(main);
    if (sidebar) ro.observe(sidebar);

    const mo = new MutationObserver(measure);
    mo.observe(el, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-break-spacer-for"],
    });

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
    };
  }, [pageRef, targetPages, breakSignature, onBreakSpacersChange, onMetricsChange]);

  return null;
};
