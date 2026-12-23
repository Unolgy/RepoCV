import type { ResumeDocument, ResumeEntryItem, ResumeModule } from "../types/resume";

export type DiffStatus = "same" | "modified" | "only_in_current" | "only_in_target";

export interface BasicsFieldDiff {
  key: "name" | "target_role" | "phone" | "email" | "location" | "status_line" | "tagline";
  label: string;
  currentValue: string;
  targetValue: string;
  status: DiffStatus;
}

export interface EntryDiff {
  key: string;
  label: string;
  status: DiffStatus;
  currentEntry?: ResumeEntryItem;
  targetEntry?: ResumeEntryItem;
  currentSummary: string;
  targetSummary: string;
}

export interface ModuleDiff {
  key: string;
  moduleType: ResumeModule["type"];
  title: string;
  status: DiffStatus;
  currentModule?: ResumeModule;
  targetModule?: ResumeModule;
  currentContent: string;
  targetContent: string;
  entryDiffs: EntryDiff[];
}

export interface ResumeDiffResult {
  basicsDiffs: BasicsFieldDiff[];
  moduleDiffs: ModuleDiff[];
  changedCount: number;
  onlyTargetCount: number;
  onlyCurrentCount: number;
}

const BASICS_FIELDS: Array<[BasicsFieldDiff["key"], string]> = [
  ["name", "姓名"],
  ["target_role", "求职意向"],
  ["phone", "电话"],
  ["email", "邮箱"],
  ["location", "城市"],
  ["status_line", "状态说明"],
  ["tagline", "个人标语"],
];

function summarizeEntry(item?: ResumeEntryItem): string {
  if (!item) return "";
  const parts: string[] = [];
  if (item.school) parts.push(`${item.school} ${item.major}`.trim());
  if (item.category) parts.push(`${item.category}：${item.skills_text}`.trim());
  if (item.role) parts.push(item.role);
  if (item.date_range) parts.push(item.date_range);
  if (item.detail) parts.push(item.detail);
  if (item.summary) parts.push(item.summary);
  if (item.bullets?.length) {
    parts.push(...item.bullets.map((b) => `• ${b.text}`).filter((t) => t.length > 2));
  }
  return parts.join("\n").trim();
}

function entryFingerprint(item?: ResumeEntryItem): string {
  if (!item) return "";
  return JSON.stringify({
    title: item.title,
    role: item.role,
    date_range: item.date_range,
    school: item.school,
    major: item.major,
    degree: item.degree,
    detail: item.detail,
    category: item.category,
    skills_text: item.skills_text,
    summary: item.summary,
    link_display: item.link_display,
    link_url: item.link_url,
    hidden: !!item.hidden,
    bullets: (item.bullets || []).map((b) => b.text),
  });
}

function entryDisplayLabel(item: ResumeEntryItem): string {
  return (
    item.title.trim() ||
    item.school.trim() ||
    item.category.trim() ||
    item.subtitle.trim() ||
    "未命名条目"
  );
}

function matchEntryKey(item: ResumeEntryItem): string {
  return item.id;
}

export function diffResumeDocuments(
  current: ResumeDocument,
  target: ResumeDocument
): ResumeDiffResult {
  let changedCount = 0;
  let onlyTargetCount = 0;
  let onlyCurrentCount = 0;

  const basicsDiffs: BasicsFieldDiff[] = BASICS_FIELDS.map(([key, label]) => {
    const cv = (current.basics[key] || "").trim();
    const tv = (target.basics[key] || "").trim();
    let status: DiffStatus = "same";
    if (cv !== tv) {
      if (!cv && tv) {
        status = "only_in_target";
        onlyTargetCount += 1;
      } else if (cv && !tv) {
        status = "only_in_current";
        onlyCurrentCount += 1;
      } else {
        status = "modified";
        changedCount += 1;
      }
    }
    return { key, label, currentValue: cv, targetValue: tv, status };
  });

  // 模块匹配：优先按 id，其次按同 type（排除已被 id 匹配的）
  const usedTargetIds = new Set<string>();
  const pairedModules: Array<{ c?: ResumeModule; t?: ResumeModule }> = [];

  for (const cm of current.modules) {
    let tm = target.modules.find((m) => !usedTargetIds.has(m.id) && m.id === cm.id);
    if (!tm) {
      tm = target.modules.find((m) => !usedTargetIds.has(m.id) && m.type === cm.type);
    }
    if (tm) {
      usedTargetIds.add(tm.id);
      pairedModules.push({ c: cm, t: tm });
    } else {
      pairedModules.push({ c: cm });
    }
  }
  for (const tm of target.modules) {
    if (!usedTargetIds.has(tm.id)) {
      pairedModules.push({ t: tm });
    }
  }

  const moduleDiffs: ModuleDiff[] = pairedModules.map(({ c, t }) => {
    if (c && !t) {
      onlyCurrentCount += 1;
      return {
        key: c.id,
        moduleType: c.type,
        title: c.title,
        status: "only_in_current",
        currentModule: c,
        currentContent: c.content || "",
        targetContent: "",
        entryDiffs: c.items.map((it) => ({
          key: it.id,
          label: entryDisplayLabel(it),
          status: "only_in_current",
          currentEntry: it,
          currentSummary: summarizeEntry(it),
          targetSummary: "",
        })),
      };
    }
    if (!c && t) {
      onlyTargetCount += 1;
      return {
        key: t.id,
        moduleType: t.type,
        title: t.title,
        status: "only_in_target",
        targetModule: t,
        currentContent: "",
        targetContent: t.content || "",
        entryDiffs: t.items.map((it) => ({
          key: it.id,
          label: entryDisplayLabel(it),
          status: "only_in_target",
          targetEntry: it,
          currentSummary: "",
          targetSummary: summarizeEntry(it),
        })),
      };
    }

    const cm = c!;
    const tm = t!;
    const usedTEntries = new Set<string>();
    const entryDiffs: EntryDiff[] = [];

    for (const ce of cm.items) {
      let te = tm.items.find((x) => !usedTEntries.has(x.id) && matchEntryKey(x) === matchEntryKey(ce));
      if (!te) {
        const cl = entryDisplayLabel(ce).toLowerCase();
        te = tm.items.find(
          (x) => !usedTEntries.has(x.id) && entryDisplayLabel(x).toLowerCase() === cl
        );
      }
      if (te) {
        usedTEntries.add(te.id);
        const same = entryFingerprint(ce) === entryFingerprint(te);
        if (!same) changedCount += 1;
        entryDiffs.push({
          key: ce.id,
          label: entryDisplayLabel(ce),
          status: same ? "same" : "modified",
          currentEntry: ce,
          targetEntry: te,
          currentSummary: summarizeEntry(ce),
          targetSummary: summarizeEntry(te),
        });
      } else {
        onlyCurrentCount += 1;
        entryDiffs.push({
          key: ce.id,
          label: entryDisplayLabel(ce),
          status: "only_in_current",
          currentEntry: ce,
          currentSummary: summarizeEntry(ce),
          targetSummary: "",
        });
      }
    }

    for (const te of tm.items) {
      if (!usedTEntries.has(te.id)) {
        onlyTargetCount += 1;
        entryDiffs.push({
          key: te.id,
          label: entryDisplayLabel(te),
          status: "only_in_target",
          targetEntry: te,
          currentSummary: "",
          targetSummary: summarizeEntry(te),
        });
      }
    }

    const contentChanged = (cm.content || "").trim() !== (tm.content || "").trim();
    const titleChanged = cm.title !== tm.title || cm.visible !== tm.visible;
    const anyEntryDiff = entryDiffs.some((d) => d.status !== "same");
    const status: DiffStatus = contentChanged || titleChanged || anyEntryDiff ? "modified" : "same";
    if ((contentChanged || titleChanged) && !anyEntryDiff) {
      changedCount += 1;
    }

    return {
      key: cm.id,
      moduleType: cm.type,
      title: cm.title,
      status,
      currentModule: cm,
      targetModule: tm,
      currentContent: cm.content || "",
      targetContent: tm.content || "",
      entryDiffs,
    };
  });

  return { basicsDiffs, moduleDiffs, changedCount, onlyTargetCount, onlyCurrentCount };
}
