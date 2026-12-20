import type { ResumeBasics } from "../types/resume";
import { sanitizeLinkUrl } from "./richText";

export interface BasicsMetaItem {
  key: string;
  label: string;
  display: string;
  url?: string;
}

/**
 * 与后端 renderer.py 同构的顶部个人信息有序列表生成器。
 * - 自动为性别、年龄、政治面貌、城市等字段补充清晰标签，避免信息混挤无语义；
 * - 按 basics.meta_order 自定义顺序输出，新增或未登记项自动按默认顺序追加在后。
 */
export function buildOrderedBasicsMeta(basics: ResumeBasics): BasicsMetaItem[] {
  const candidates: BasicsMetaItem[] = [];

  const pushIfPresent = (key: string, label: string, raw: string | undefined) => {
    const display = (raw || "").trim();
    if (!display) return;
    candidates.push({ key, label, display });
  };

  pushIfPresent("phone", "电话", basics.phone);
  pushIfPresent("email", "邮箱", basics.email);
  pushIfPresent("location", "城市", basics.location);
  pushIfPresent("status_line", "", basics.status_line);
  pushIfPresent("gender", "性别", basics.gender);
  pushIfPresent("age", "年龄", basics.age);
  pushIfPresent("political_status", "政治面貌", basics.political_status);

  (basics.extra_fields || []).forEach((ef, idx) => {
    const display = (ef.display || "").trim();
    if (!display) return;
    const url = ef.url ? sanitizeLinkUrl(ef.url) : "";
    candidates.push({
      key: `extra:${idx}`,
      label: (ef.label || "").trim(),
      display,
      ...(url ? { url } : {}),
    });
  });

  (basics.links || []).forEach((lk, idx) => {
    const display = (lk.display || "").trim();
    if (!display) return;
    const url = sanitizeLinkUrl(lk.url || lk.display);
    candidates.push({
      key: `link:${idx}`,
      label: (lk.label || "").trim(),
      display,
      ...(url ? { url } : {}),
    });
  });

  const order = basics.meta_order || [];
  if (order.length === 0) return candidates;

  const byKey = new Map(candidates.map((item) => [item.key, item]));
  const result: BasicsMetaItem[] = [];
  const seen = new Set<string>();

  for (const key of order) {
    if (seen.has(key)) continue;
    const found = byKey.get(key);
    if (found) {
      result.push(found);
      seen.add(key);
    }
  }
  for (const item of candidates) {
    if (!seen.has(item.key)) {
      result.push(item);
      seen.add(item.key);
    }
  }
  return result;
}

/** 按指定键执行数组移位（类似桌面图标拖动重排）。 */
export function moveMetaKey(currentKeys: string[], fromKey: string, toKey: string): string[] {
  if (!fromKey || !toKey || fromKey === toKey) return currentKeys;
  const fromIdx = currentKeys.indexOf(fromKey);
  const toIdx = currentKeys.indexOf(toKey);
  if (fromIdx === -1 || toIdx === -1) return currentKeys;
  const next = [...currentKeys];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}
