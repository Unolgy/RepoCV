import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, GitCompareArrows, Loader2, X } from "lucide-react";
import { api } from "../../api/client";
import { diffResumeDocuments, type DiffStatus, type ModuleDiff } from "../../engine/versionDiff";
import { useResumeStore } from "../../store/useResumeStore";
import type { ResumeDocument, ResumeEntryItem } from "../../types/resume";

const STATUS_BADGE: Record<DiffStatus, { label: string; cls: string }> = {
  same: { label: "无差异", cls: "bg-slate-100 text-slate-500" },
  modified: { label: "有改动", cls: "bg-amber-100 text-amber-800" },
  only_in_target: { label: "对比版独有", cls: "bg-emerald-100 text-emerald-800" },
  only_in_current: { label: "仅当前版", cls: "bg-sky-100 text-[#0f6eb4]" },
};

export const VersionDiffModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const versions = useResumeStore((s) => s.versions);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const currentDoc = useResumeStore((s) => s.document);
  const snapshots = useResumeStore((s) => s.snapshots);
  const updateDocument = useResumeStore((s) => s.updateDocument);

  const otherVersions = useMemo(
    () => versions.filter((v) => v.id !== activeVersion?.id),
    [versions, activeVersion?.id]
  );

  const defaultSource = useMemo(() => {
    if (otherVersions.length > 0) return `ver:${otherVersions[0].id}`;
    if (snapshots.length > 0) return `snap:${snapshots[0].id}`;
    return "";
  }, [otherVersions, snapshots]);

  const [sourceKey, setSourceKey] = useState(defaultSource);
  const [targetDoc, setTargetDoc] = useState<ResumeDocument | null>(null);
  const [targetLabel, setTargetLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [onlyDiff, setOnlyDiff] = useState(true);
  const [syncTip, setSyncTip] = useState("");

  useEffect(() => {
    if (!sourceKey && defaultSource) setSourceKey(defaultSource);
  }, [defaultSource, sourceKey]);

  useEffect(() => {
    if (!sourceKey) {
      setTargetDoc(null);
      setTargetLabel("");
      return;
    }
    let cancelled = false;
    const load = async () => {
      if (sourceKey.startsWith("snap:")) {
        if (!activeVersion) return;
        const snapId = sourceKey.slice(5);
        setLoading(true);
        try {
          const detail = await api.getSnapshot(activeVersion.id, snapId);
          if (!cancelled) {
            setTargetDoc(detail.document_json);
            setTargetLabel(`快照：${detail.label}`);
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
        return;
      }
      const verId = sourceKey.slice(4);
      setLoading(true);
      try {
        const ver = await api.getResume(verId);
        if (!cancelled) {
          setTargetDoc(ver.document_json);
          setTargetLabel(ver.title);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [sourceKey, snapshots, activeVersion]);

  const diff = useMemo(() => {
    if (!currentDoc || !targetDoc) return null;
    return diffResumeDocuments(currentDoc, targetDoc);
  }, [currentDoc, targetDoc]);

  const flashTip = (msg: string) => {
    setSyncTip(msg);
    setTimeout(() => setSyncTip(""), 2600);
  };

  const syncBasicsField = (
    key: "name" | "target_role" | "phone" | "email" | "location" | "status_line" | "tagline",
    val: string,
    label: string
  ) => {
    updateDocument((draft) => {
      draft.basics[key] = val;
    }, true);
    flashTip(`已将「${label}」同步到当前版本（可 Ctrl+Z 撤销）`);
  };

  const syncWholeModule = (modDiff: ModuleDiff) => {
    if (!modDiff.targetModule) return;
    const clone = JSON.parse(JSON.stringify(modDiff.targetModule)) as NonNullable<
      ModuleDiff["targetModule"]
    >;
    updateDocument((draft) => {
      const idx = draft.modules.findIndex(
        (m) => m.id === modDiff.currentModule?.id || m.id === clone.id
      );
      if (idx >= 0) {
        draft.modules[idx] = { ...clone, id: draft.modules[idx].id, order: draft.modules[idx].order };
      } else {
        draft.modules.push({ ...clone, visible: true, order: draft.modules.length });
      }
    }, true);
    flashTip(`已将模块「${clone.title}」同步到当前版本（可 Ctrl+Z 撤销）`);
  };

  const syncEntry = (modDiff: ModuleDiff, entry: ResumeEntryItem) => {
    const clone = JSON.parse(JSON.stringify(entry)) as ResumeEntryItem;
    updateDocument((draft) => {
      let mod = draft.modules.find(
        (m) => m.id === modDiff.currentModule?.id || m.type === modDiff.moduleType
      );
      if (!mod && modDiff.targetModule) {
        mod = {
          ...JSON.parse(JSON.stringify(modDiff.targetModule)),
          items: [],
          visible: true,
          order: draft.modules.length,
        };
        draft.modules.push(mod!);
      }
      if (!mod) return;
      mod.visible = true;
      const idx = mod.items.findIndex(
        (it) => it.id === clone.id || (it.title && it.title === clone.title)
      );
      if (idx >= 0) mod.items[idx] = { ...clone, id: mod.items[idx].id };
      else mod.items.push(clone);
    }, true);
    flashTip(`已同步条目「${clone.title || clone.school || clone.category}」（可 Ctrl+Z 撤销）`);
  };

  const visibleBasics = diff
    ? diff.basicsDiffs.filter((b) => !onlyDiff || b.status !== "same")
    : [];
  const visibleModules = diff
    ? diff.moduleDiffs.filter((m) => !onlyDiff || m.status !== "same")
    : [];

  const canSyncAll = Boolean(
    diff &&
      (diff.basicsDiffs.some((b) => b.status === "modified" || b.status === "only_in_target") ||
        diff.moduleDiffs.some(
          (m) => Boolean(m.targetModule) && (m.status === "modified" || m.status === "only_in_target")
        ))
  );

  const syncAllDiffs = () => {
    if (!diff) return;
    const basicsToSync = diff.basicsDiffs.filter(
      (b) => b.status === "modified" || b.status === "only_in_target"
    );
    const modulesToSync = diff.moduleDiffs.filter(
      (m) => Boolean(m.targetModule) && (m.status === "modified" || m.status === "only_in_target")
    );
    if (basicsToSync.length === 0 && modulesToSync.length === 0) return;

    updateDocument((draft) => {
      for (const bf of basicsToSync) {
        draft.basics[bf.key] = bf.targetValue;
      }
      for (const md of modulesToSync) {
        if (!md.targetModule) continue;
        const clone = JSON.parse(JSON.stringify(md.targetModule)) as NonNullable<
          ModuleDiff["targetModule"]
        >;
        const idx = draft.modules.findIndex(
          (m) => m.id === md.currentModule?.id || m.id === clone.id
        );
        if (idx >= 0) {
          draft.modules[idx] = {
            ...clone,
            id: draft.modules[idx].id,
            order: draft.modules[idx].order,
          };
        } else {
          draft.modules.push({ ...clone, visible: true, order: draft.modules.length });
        }
      }
    }, true);
    flashTip(
      `已一键同步 ${basicsToSync.length} 项基础信息与 ${modulesToSync.length} 个模块（可 Ctrl+Z 一次撤销）`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="version-diff-modal"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">版本对比与跨版同步</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 对比源选择与统计栏 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-white px-2 py-1 font-medium text-slate-800 ring-1 ring-slate-200">
              当前：{activeVersion?.title}
            </span>
            <span className="text-slate-400">vs</span>
            <select
              value={sourceKey}
              onChange={(e) => setSourceKey(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none focus:border-[#0f6eb4]"
              data-testid="version-diff-select"
            >
              {otherVersions.length > 0 && (
                <optgroup label="其他简历版本">
                  {otherVersions.map((v) => (
                    <option key={v.id} value={`ver:${v.id}`}>
                      {v.title}（{v.target_pages} 页）
                    </option>
                  ))}
                </optgroup>
              )}
              {snapshots.length > 0 && (
                <optgroup label="当前版本历史快照">
                  {snapshots.map((s) => (
                    <option key={s.id} value={`snap:${s.id}`}>
                      快照：{s.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {otherVersions.length === 0 && snapshots.length === 0 && (
                <option value="">暂无其他版本或快照</option>
              )}
            </select>
          </div>

          <div className="flex items-center gap-2.5">
            {diff && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                  改动 {diff.changedCount}
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
                  对比版独有 {diff.onlyTargetCount}
                </span>
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[#0f6eb4]">
                  仅当前版 {diff.onlyCurrentCount}
                </span>
              </div>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-600">
              <input
                type="checkbox"
                checked={onlyDiff}
                onChange={(e) => setOnlyDiff(e.target.checked)}
                className="rounded border-slate-300 text-[#0f6eb4]"
              />
              仅看差异
            </label>
            {canSyncAll && (
              <button
                type="button"
                data-testid="version-diff-sync-all"
                onClick={syncAllDiffs}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0d5e9b]"
              >
                <ArrowLeft className="h-3 w-3" />
                一键同步全部差异
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 rc-scroll">
          {syncTip && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>{syncTip}</span>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#0f6eb4]" />
              正在加载对比版本...
            </div>
          ) : !diff ? (
            <div className="py-12 text-center text-xs text-slate-400">
              请先复制一个新版本或保存一份历史快照后再进行对比。
            </div>
          ) : visibleBasics.length === 0 && visibleModules.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-xs text-emerald-700">
              <CheckCircle2 className="h-6 w-6 text-emerald-500" />
              当前版本与「{targetLabel}」内容完全一致。
            </div>
          ) : (
            <>
              {visibleBasics.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-slate-800">基本信息差异</div>
                  {visibleBasics.map((bf) => (
                    <div
                      key={bf.key}
                      className="grid grid-cols-[90px_1fr_1fr_auto] items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 p-2 text-[11px]"
                    >
                      <span className="font-medium text-slate-600">{bf.label}</span>
                      <span className="truncate text-slate-700">{bf.currentValue || "（空）"}</span>
                      <span className="truncate font-medium text-emerald-800">
                        {bf.targetValue || "（空）"}
                      </span>
                      <button
                        type="button"
                        onClick={() => syncBasicsField(bf.key, bf.targetValue, bf.label)}
                        className="inline-flex items-center gap-0.5 rounded border border-[#0f6eb4]/30 bg-white px-2 py-0.5 text-[10.5px] text-[#0f6eb4] hover:bg-sky-50"
                      >
                        <ArrowLeft className="h-3 w-3" />
                        同步
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {visibleModules.map((md) => {
                const badge = STATUS_BADGE[md.status];
                return (
                  <div key={md.key} className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">{md.title}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      {md.targetModule && md.status !== "same" && (
                        <button
                          type="button"
                          onClick={() => syncWholeModule(md)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#0f6eb4] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0d5e9b]"
                        >
                          <ArrowLeft className="h-3 w-3" />
                          {md.status === "only_in_target" ? "同步整个模块到当前版本" : "用对比版覆盖此模块"}
                        </button>
                      )}
                    </div>

                    {(md.currentContent.trim() !== md.targetContent.trim()) && (
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg bg-slate-50 p-2.5 text-slate-600 whitespace-pre-wrap">
                          <div className="mb-1 text-[10px] font-medium text-slate-400">当前版本</div>
                          {md.currentContent || "（空）"}
                        </div>
                        <div className="rounded-lg bg-emerald-50/70 p-2.5 text-emerald-900 whitespace-pre-wrap">
                          <div className="mb-1 text-[10px] font-medium text-emerald-600">{targetLabel}</div>
                          {md.targetContent || "（空）"}
                        </div>
                      </div>
                    )}

                    {md.entryDiffs
                      .filter((ed) => !onlyDiff || ed.status !== "same")
                      .map((ed) => {
                        const eBadge = STATUS_BADGE[ed.status];
                        return (
                          <div
                            key={ed.key}
                            className="rounded-lg border border-slate-100 bg-slate-50/40 p-2.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-slate-800">
                                <span>{ed.label}</span>
                                <span className={`rounded px-1.5 py-0.2 text-[9.5px] ${eBadge.cls}`}>
                                  {eBadge.label}
                                </span>
                              </div>
                              {ed.targetEntry && ed.status !== "same" && (
                                <button
                                  type="button"
                                  data-testid={`sync-entry-${ed.key}`}
                                  onClick={() => syncEntry(md, ed.targetEntry!)}
                                  className="inline-flex items-center gap-0.5 rounded border border-[#0f6eb4]/35 bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#0f6eb4] hover:bg-sky-50"
                                >
                                  <ArrowLeft className="h-3 w-3" />
                                  同步到当前版本
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-[10.5px] leading-relaxed">
                              <div className="rounded bg-white p-2 text-slate-600 ring-1 ring-slate-100 whitespace-pre-wrap">
                                {ed.currentSummary || "（当前版本无此条目）"}
                              </div>
                              <div
                                className={`rounded p-2 whitespace-pre-wrap ring-1 ${
                                  ed.status === "only_in_target"
                                    ? "bg-emerald-50/70 text-emerald-900 ring-emerald-200"
                                    : ed.status === "modified"
                                    ? "bg-amber-50/60 text-amber-900 ring-amber-200"
                                    : "bg-white text-slate-600 ring-slate-100"
                                }`}
                              >
                                {ed.targetSummary || "（对比版本无此条目）"}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
