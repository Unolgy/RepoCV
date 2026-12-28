import React, { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Plus,
  PlusCircle,
  Search,
  Trash2,
} from "lucide-react";
import { withAccessTokenUrl } from "../../api/auth";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { FactItem, FactType } from "../../types/fact";
import type { ResumeEntryItem, ResumeModule } from "../../types/resume";
import { SOURCE_TYPE_LABELS } from "./FactEvidenceBadge";

const FACT_TYPE_LABELS: Record<FactType, string> = {
  profile: "基本信息",
  education: "教育背景",
  experience: "实习/工作",
  project: "核心项目",
  skill: "专业技能",
  award: "竞赛荣誉",
  certification: "证书资质",
  metric: "量化指标",
  id_photo: "证件照",
};

export const FactVaultPane: React.FC = () => {
  const facts = useVaultStore((s) => s.facts);
  const conflicts = useVaultStore((s) => s.conflicts);
  const filterType = useVaultStore((s) => s.filterType);
  const searchQuery = useVaultStore((s) => s.searchQuery);
  const setFilter = useVaultStore((s) => s.setFilter);
  const setFactStatus = useVaultStore((s) => s.setFactStatus);
  const createFact = useVaultStore((s) => s.createFact);
  const deleteFact = useVaultStore((s) => s.deleteFact);
  const batchDeleteFacts = useVaultStore((s) => s.batchDeleteFacts);

  const insertEntryFromFact = useResumeStore((s) => s.insertEntryFromFact);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);

  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<FactType>("project");
  const [newExcerpt, setNewExcerpt] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedFactIds, setSelectedFactIds] = useState<string[]>([]);
  const [copiedFactId, setCopiedFactId] = useState<string | null>(null);

  const toggleSelectFact = (id: string) => {
    setSelectedFactIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCopyFact = async (fact: FactItem) => {
    const text = [fact.title, fact.source_excerpt].filter(Boolean).join("\n");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedFactId(fact.id);
      setTimeout(() => {
        setCopiedFactId((cur) => (cur === fact.id ? null : cur));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBatchDelete = async () => {
    if (!selectedFactIds.length) return;
    await batchDeleteFacts(selectedFactIds);
    setSelectedFactIds([]);
    setBatchMode(false);
  };

  const filtered = facts.filter((f) => {
    if (filterType !== "all" && f.fact_type !== filterType) return false;
    if (searchQuery.trim()) {
      const kw = searchQuery.toLowerCase();
      return (
        f.title.toLowerCase().includes(kw) ||
        f.source_ref.toLowerCase().includes(kw) ||
        f.source_excerpt.toLowerCase().includes(kw)
      );
    }
    return true;
  });

  const handleInsertFact = (fact: FactItem) => {
    const c = fact.content_json || {};
    const nid = `it_fact_${Date.now().toString(36)}`;
    let targetType: ResumeModule["type"] = "custom";
    let entry: ResumeEntryItem = {
      id: nid,
      title: fact.title,
      subtitle: "",
      role: String(c.role || ""),
      date_range: String(c.date_range || ""),
      school: String(c.school || ""),
      tags: [],
      major: String(c.major || ""),
      degree: String(c.degree || ""),
      detail: String(c.detail || fact.source_excerpt || ""),
      category: String(c.category || ""),
      skills_text: String(c.skills_text || fact.source_excerpt || ""),
      link_display: String(c.link_display || ""),
      link_url: String(c.link_url || ""),
      summary: String(c.summary || ""),
      bullets: [],
      fact_refs: [fact.id],
    };

    if (fact.fact_type === "education") targetType = "education";
    else if (fact.fact_type === "skill") targetType = "skills";
    else if (fact.fact_type === "experience") {
      targetType = "experience";
      entry.title = String(c.company || fact.title);
      entry.bullets = fact.source_excerpt
        ? [{ id: `b_${nid}`, text: fact.source_excerpt, fact_refs: [fact.id], has_unconfirmed: false, slop_warnings: [] }]
        : [];
    } else if (fact.fact_type === "project") {
      targetType = "projects";
      entry.title = String(c.name || fact.title);
      const starBullets = Array.isArray(c.star_bullets) ? c.star_bullets : [];
      if (starBullets.length > 0) {
        entry.bullets = starBullets.map((txt, i) => ({
          id: `b_${nid}_${i}`,
          text: String(txt),
          fact_refs: [fact.id],
          has_unconfirmed: String(txt).includes("【待确认】"),
          slop_warnings: [],
        }));
      } else if (fact.source_excerpt) {
        entry.bullets = [
          {
            id: `b_${nid}`,
            text: fact.source_excerpt,
            fact_refs: [fact.id],
            has_unconfirmed: fact.has_unconfirmed_metrics,
            slop_warnings: [],
          },
        ];
      }
    } else if (fact.fact_type === "award") targetType = "awards";
    else if (fact.fact_type === "certification") targetType = "certifications";

    insertEntryFromFact(targetType, entry, fact.id);
    setLeftTab("editor");
  };

  const handleCreateFact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createFact({
      fact_type: newType,
      title: newTitle.trim(),
      source_type: "manual",
      source_ref: "个人档案手动录入",
      source_excerpt: newExcerpt.trim(),
      verification_status: "verified",
    });
    setNewTitle("");
    setNewExcerpt("");
    setAdding(false);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="space-y-2 border-b border-slate-200 p-3">
        {conflicts.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveModal("conflicts")}
            className="flex w-full items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-xs font-medium text-amber-900 hover:bg-amber-100/70"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
              发现 {conflicts.length} 处信息不一致，点击核对
            </span>
            <span className="text-[11px] underline">处理</span>
          </button>
        )}

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setFilter({ searchQuery: e.target.value })}
              placeholder="搜索资料标题或来源..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white"
            />
          </div>
          <button
            type="button"
            data-testid="vault-batch-toggle"
            onClick={() => {
              setBatchMode((v) => !v);
              setSelectedFactIds([]);
              setConfirmDeleteId(null);
            }}
            className={`rounded-md border px-2 py-1.5 text-xs font-medium transition ${
              batchMode
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {batchMode ? "完成" : "管理"}
          </button>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        {batchMode && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedFactIds(filtered.map((f) => f.id))}
                className="text-[#0f6eb4] hover:underline"
              >
                全选当前
              </button>
              <button
                type="button"
                onClick={() => setSelectedFactIds([])}
                className="text-slate-500 hover:text-slate-800"
              >
                清空
              </button>
            </div>
            <button
              type="button"
              data-testid="vault-batch-delete"
              disabled={selectedFactIds.length === 0}
              onClick={() => void handleBatchDelete()}
              className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-40"
            >
              删除已选 ({selectedFactIds.length})
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-1">
          {(["all", "education", "skill", "experience", "project", "award", "metric"] as const).map(
            (t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilter({ filterType: t })}
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                  filterType === t
                    ? "bg-[#0f6eb4] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t === "all" ? "全部" : FACT_TYPE_LABELS[t]}
              </button>
            )
          )}
        </div>

        {adding && (
          <form onSubmit={handleCreateFact} className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex gap-1.5">
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as FactType)}
                className="rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
              >
                {Object.entries(FACT_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="资料标题"
                className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </div>
            <textarea
              value={newExcerpt}
              onChange={(e) => setNewExcerpt(e.target.value)}
              rows={2}
              placeholder="具体内容或数据说明"
              className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded bg-[#0f6eb4] px-2.5 py-1 text-xs font-medium text-white"
              >
                保存
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 rc-scroll">
        {filtered.map((fact) => {
          const isImgFact =
            fact.asset_id &&
            ["id_photo", "cert_image", "transcript_image", "project_screenshot"].includes(fact.source_type);
          const thumbUrl = isImgFact
            ? withAccessTokenUrl(
                `/api/v1/assets/${fact.asset_id}/file?variant=${fact.source_type === "id_photo" ? "cropped" : "original"}`
              )
            : "";
          return (
            <div
              key={fact.id}
              className="rounded-lg border border-slate-200 bg-white p-2.5 hover:border-slate-300"
            >
              <div className="flex items-start justify-between gap-2">
                {batchMode && (
                  <input
                    type="checkbox"
                    checked={selectedFactIds.includes(fact.id)}
                    onChange={() => toggleSelectFact(fact.id)}
                    className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-[#0f6eb4]"
                  />
                )}
                {thumbUrl && (
                  <img
                    src={thumbUrl}
                    alt={fact.title}
                    className="h-11 w-9 shrink-0 rounded border border-slate-200 object-cover bg-slate-50"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-600">
                      {FACT_TYPE_LABELS[fact.fact_type]}
                    </span>
                    <span className="rounded bg-sky-50 px-1.5 py-0.2 text-[10px] text-[#0f6eb4]">
                      {SOURCE_TYPE_LABELS[fact.source_type]}
                    </span>
                    {fact.verification_status === "verified" ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.2 text-[10px] text-emerald-700">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        已确认
                      </span>
                    ) : fact.verification_status === "ignored" ? (
                      <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-400">
                        已忽略
                      </span>
                    ) : (
                      <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[10px] text-amber-700">
                        待确认
                      </span>
                    )}
                  </div>
                  <h4 className="mt-1 text-xs font-semibold text-slate-800">{fact.title}</h4>
                </div>
              </div>
              {fact.source_excerpt && (
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                  {fact.source_excerpt}
                </p>
              )}
              <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                <span className="truncate max-w-[180px]" title={fact.source_ref}>
                  来源：{fact.source_ref || "手动"}
                </span>
                <div className="flex items-center gap-1">
                  {fact.verification_status !== "verified" && (
                    <button
                      type="button"
                      onClick={() => void setFactStatus(fact.id, "verified")}
                      className="rounded px-1.5 py-0.5 text-emerald-700 hover:bg-emerald-50"
                    >
                      确认
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyFact(fact)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="复制这条资料内容"
                  >
                    {copiedFactId === fact.id ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                  {fact.fact_type !== "id_photo" && fact.fact_type !== "profile" && (
                    <button
                      type="button"
                      onClick={() => handleInsertFact(fact)}
                      className="inline-flex items-center gap-0.5 rounded bg-sky-50 px-1.5 py-0.5 font-medium text-[#0f6eb4] hover:bg-sky-100"
                    >
                      <PlusCircle className="h-3 w-3" />
                      插入简历
                    </button>
                  )}
                  {confirmDeleteId === fact.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`confirm-delete-fact-${fact.id}`}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void deleteFact(fact.id);
                        }}
                        className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-700"
                      >
                        确认删
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded border border-slate-200 px-1 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid={`delete-fact-${fact.id}`}
                      onClick={() => setConfirmDeleteId(fact.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="删除这条资料"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="py-8 text-center text-xs text-slate-400">暂无匹配的资料</div>
        )}
      </div>
    </div>
  );
};
