import type { BulletItem, BulletMarker, BulletsStyle } from "../types/resume";

export interface BulletMarkerOption {
  value: BulletMarker;
  label: string;
  short: string;
}

export const DEFAULT_LEVEL_MARKERS: [BulletMarker, BulletMarker, BulletMarker] = [
  "template",
  "circle",
  "paren_num",
];

export const BULLET_MARKER_OPTIONS: BulletMarkerOption[] = [
  { value: "auto", label: "自动", short: "自动" },
  { value: "template", label: "模板默认", short: "默认" },
  { value: "disc", label: "• 圆点", short: "•" },
  { value: "circle", label: "◦ 空心圈", short: "◦" },
  { value: "square", label: "▪ 方点", short: "▪" },
  { value: "diamond", label: "◆ 菱形", short: "◆" },
  { value: "arrow", label: "▸ 箭头", short: "▸" },
  { value: "number", label: "1. 数字", short: "1." },
  { value: "paren_num", label: "(1) 括号序号", short: "(1)" },
  { value: "circled_num", label: "① 圈数字", short: "①" },
  { value: "alpha", label: "a. 字母", short: "a." },
  { value: "dash", label: "– 横杠", short: "–" },
  { value: "none", label: "无符号", short: "无" },
];

export const PER_BULLET_MARKER_OPTIONS = BULLET_MARKER_OPTIONS.filter(
  (o) => o.value !== "template"
);

export const LEVEL_MARKER_OPTIONS = BULLET_MARKER_OPTIONS.filter(
  (o) => o.value !== "auto"
);

const CIRCLED_DIGITS = "①②③④⑤⑥⑦⑧⑨⑩";
const WIDE_MARKERS = new Set<BulletMarker>(["number", "paren_num", "alpha"]);

export interface ResolvedMarker {
  /** null 表示沿用模板原生 CSS ::before 符号；"" 表示隐藏符号。 */
  text: string | null;
  wide: boolean;
  effective: BulletMarker;
}

function formatMarkerText(marker: BulletMarker, seq: number): string | null {
  if (marker === "template" || marker === "auto") return null;
  if (marker === "disc") return "•";
  if (marker === "circle") return "◦";
  if (marker === "square") return "▪";
  if (marker === "diamond") return "◆";
  if (marker === "arrow") return "▸";
  if (marker === "dash") return "–";
  if (marker === "none") return "";
  if (marker === "number") return `${seq}.`;
  if (marker === "paren_num") return `(${seq})`;
  if (marker === "circled_num") {
    return seq >= 1 && seq <= CIRCLED_DIGITS.length ? CIRCLED_DIGITS[seq - 1] : `(${seq})`;
  }
  if (marker === "alpha") {
    return seq >= 1 && seq <= 26 ? `${String.fromCharCode(96 + seq)}.` : `${seq}.`;
  }
  return null;
}

export function normalizeLevelMarkers(raw?: BulletMarker[]): [BulletMarker, BulletMarker, BulletMarker] {
  if (!raw || raw.length === 0) return [...DEFAULT_LEVEL_MARKERS];
  return [
    raw[0] || DEFAULT_LEVEL_MARKERS[0],
    raw[1] || DEFAULT_LEVEL_MARKERS[1],
    raw[2] || DEFAULT_LEVEL_MARKERS[2],
  ];
}

/**
 * 与后端 renderer.py 同构的多级要点符号解析器：
 * 按缩进层级独立递增并在回到上级时重置下级计数。
 */
export function resolveBulletMarkers(
  bullets: BulletItem[],
  levelDefaults?: BulletMarker[],
  entryBulletsStyle?: BulletsStyle
): ResolvedMarker[] {
  const levels = normalizeLevelMarkers(levelDefaults);
  const counters = [0, 0, 0];

  return bullets.map((b) => {
    const indent = b.indent === 2 ? 2 : b.indent === 1 ? 1 : 0;
    counters[indent] += 1;
    for (let d = indent + 1; d < 3; d++) {
      counters[d] = 0;
    }

    let effective: BulletMarker;
    if (b.marker && b.marker !== "auto") {
      effective = b.marker;
    } else if (entryBulletsStyle === "none") {
      effective = "none";
    } else if (entryBulletsStyle === "decimal" && indent === 0) {
      effective = "number";
    } else {
      effective = levels[indent] || DEFAULT_LEVEL_MARKERS[indent];
    }

    return {
      text: formatMarkerText(effective, counters[indent]),
      wide: WIDE_MARKERS.has(effective),
      effective,
    };
  });
}
