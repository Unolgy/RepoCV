import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CalendarClock,
  Download,
  ExternalLink,
  FileText,
  KanbanSquare,
  List,
  Loader2,
  MapPin,
  MessageSquareCode,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { sanitizeLinkUrl } from "../../engine/richText";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  ApplicationStats,
  ApplicationStatus,
  JobApplication,
  JobApplicationCreatePayload,
} from "../../types/career";

const STATUS_META: Record<
  ApplicationStatus,
  { label: string; badge: string; column: string }
> = {
  wishlist: {
    label: "待投递",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    column: "wishlist",
  },
  applied: {
    label: "已投递",
    badge: "bg-sky-50 text-[#0f6eb4] border-sky-200",
    column: "applied",
  },
  oa: {
    label: "笔试/测评",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
    column: "oa",
  },
  interview_1: {
    label: "一面",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    column: "interviewing",
  },
  interview_2: {
    label: "二面",
    badge: "bg-orange-50 text-orange-800 border-orange-200",
    column: "interviewing",
  },
  hr: {
    label: "HR 面",
    badge: "bg-purple-50 text-purple-800 border-purple-200",
    column: "interviewing",
  },
  offer: {
    label: "已拿 Offer",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    column: "offer",
  },
  rejected: {
    label: "已结束",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    column: "rejected",
  },
};

const KANBAN_COLUMNS: Array<{ key: string; label: string; defaultStatus: ApplicationStatus }> = [
  { key: "wishlist", label: "待投递", defaultStatus: "wishlist" },
  { key: "applied", label: "已投递", defaultStatus: "applied" },
  { key: "oa", label: "笔试 / 测评", defaultStatus: "oa" },
  { key: "interviewing", label: "面试中", defaultStatus: "interview_1" },
  { key: "offer", label: "Offer", defaultStatus: "offer" },
  { key: "rejected", label: "已结束", defaultStatus: "rejected" },
];

const EMPTY_FORM: JobApplicationCreatePayload = {
  company: "",
  role: "",
  city: "",
  salary_range: "",
  job_url: "",
  jd_text: "",
  resume_id: null,
  status: "applied",
  next_interview_at: "",
  notes: "",
};

export const ApplicationTrackerModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const versions = useResumeStore((s) => s.versions);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const selectVersion = useResumeStore((s) => s.selectVersion);
  const openMockInterview = useWorkbenchStore((s) => s.openMockInterview);

  const [items, setItems] = useState<JobApplication[]>([]);
  const [stats, setStats] = useState<ApplicationStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // 新增 / 编辑表单
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<JobApplicationCreatePayload>({
    ...EMPTY_FORM,
    resume_id: activeVersion?.id ?? null,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrMsg("");
    try {
      const res = await api.listApplications({
        status: statusFilter,
        q: query.trim() || undefined,
      });
      setItems(res.items);
      setStats(res.stats);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "加载投递记录失败");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, query]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateForm = (defaultStatus: ApplicationStatus = "applied") => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      status: defaultStatus,
      resume_id: activeVersion?.id ?? versions[0]?.id ?? null,
    });
    setFormOpen(true);
  };

  const openEditForm = (app: JobApplication) => {
    setEditingId(app.id);
    setForm({
      company: app.company,
      role: app.role,
      city: app.city,
      salary_range: app.salary_range,
      job_url: app.job_url,
      jd_text: app.jd_text,
      resume_id: app.resume_id,
      status: app.status,
      next_interview_at: app.next_interview_at,
      notes: app.notes,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.company.trim() || !form.role.trim()) {
      setErrMsg("请填写公司名称与投递岗位");
      return;
    }
    setSaving(true);
    setErrMsg("");
    try {
      if (editingId) {
        await api.updateApplication(editingId, form);
      } else {
        await api.createApplication(form);
      }
      setFormOpen(false);
      setEditingId(null);
      await loadData();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (app: JobApplication, nextStatus: ApplicationStatus) => {
    if (nextStatus === app.status) return;
    try {
      await api.updateApplication(app.id, { status: nextStatus });
      await loadData();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "状态更新失败");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteApplication(id);
      setConfirmDeleteId(null);
      await loadData();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handleExportCsv = () => {
    const csvCell = (val: string | number | null | undefined) => {
      const s = String(val ?? "");
      if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const header = [
      "公司",
      "岗位",
      "城市",
      "薪资",
      "当前阶段",
      "匹配分",
      "关联简历",
      "下次面试时间",
      "岗位链接",
      "备注",
      "更新时间",
    ];
    const rows = items.map((app) => [
      app.company,
      app.role,
      app.city,
      app.salary_range,
      STATUS_META[app.status]?.label || app.status,
      app.match_score ?? "",
      app.resume_title_snapshot,
      app.next_interview_at,
      app.job_url,
      app.notes,
      app.updated_at,
    ]);
    const csv = `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    a.href = url;
    a.download = `投递记录-${stamp}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleJumpResume = async (resumeId: string | null) => {
    if (!resumeId) return;
    await selectVersion(resumeId);
    onClose();
  };

  const interviewingCount =
    (stats?.by_status?.interview_1 || 0) +
    (stats?.by_status?.interview_2 || 0) +
    (stats?.by_status?.hr || 0);

  const funnelPills: Array<{ key: string; label: string; count: number }> = [
    { key: "all", label: "全部", count: stats?.total || 0 },
    { key: "wishlist", label: "待投递", count: stats?.by_status?.wishlist || 0 },
    { key: "applied", label: "已投递", count: stats?.by_status?.applied || 0 },
    { key: "oa", label: "笔试", count: stats?.by_status?.oa || 0 },
    { key: "interviewing", label: "面试中", count: interviewingCount },
    { key: "offer", label: "Offer", count: stats?.offer_count || 0 },
    { key: "rejected", label: "已结束", count: stats?.by_status?.rejected || 0 },
  ];

  const renderCard = (app: JobApplication) => {
    const meta = STATUS_META[app.status] || STATUS_META.applied;
    const scoreTone =
      app.match_score === null
        ? ""
        : app.match_score >= 80
        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
        : app.match_score >= 60
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-slate-100 text-slate-600 border-slate-200";

    return (
      <div
        key={app.id}
        data-testid={`application-card-${app.company}`}
        className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs transition hover:border-slate-300"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[#0f6eb4]" />
              <span className="truncate">{app.company}</span>
            </div>
            <div className="mt-0.5 truncate text-[11.5px] font-medium text-slate-700">
              {app.role}
            </div>
          </div>
          {app.match_score !== null && (
            <span
              className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${scoreTone}`}
              title="基于绑定简历与 JD 的自动匹配分"
            >
              匹配 {app.match_score}
            </span>
          )}
        </div>

        {(app.city || app.salary_range || app.next_interview_at) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-slate-500">
            {app.city && (
              <span className="inline-flex items-center gap-0.5">
                <MapPin className="h-3 w-3" />
                {app.city}
              </span>
            )}
            {app.salary_range && <span>{app.salary_range}</span>}
            {app.next_interview_at && (
              <span className="inline-flex items-center gap-0.5 text-amber-700">
                <CalendarClock className="h-3 w-3" />
                {app.next_interview_at}
              </span>
            )}
          </div>
        )}

        {app.resume_title_snapshot && (
          <button
            type="button"
            disabled={!app.resume_id}
            onClick={() => void handleJumpResume(app.resume_id)}
            className="mt-2 inline-flex max-w-full items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 hover:border-[#0f6eb4] hover:text-[#0f6eb4] disabled:cursor-default"
            title={app.resume_id ? "点击切换到该投递对应的简历版本" : "关联简历版本已删除"}
          >
            <FileText className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{app.resume_title_snapshot}</span>
          </button>
        )}

        {app.notes && (
          <p className="mt-1.5 line-clamp-2 text-[10.5px] leading-snug text-slate-500">
            {app.notes}
          </p>
        )}

        <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2">
          <select
            aria-label={`修改 ${app.company} 阶段`}
            value={app.status}
            onChange={(e) => void handleStatusChange(app, e.target.value as ApplicationStatus)}
            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium outline-none ${meta.badge}`}
          >
            {(Object.keys(STATUS_META) as ApplicationStatus[]).map((st) => (
              <option key={st} value={st}>
                {STATUS_META[st].label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-0.5">
            {sanitizeLinkUrl(app.job_url) && (
              <a
                href={sanitizeLinkUrl(app.job_url)}
                target="_blank"
                rel="noreferrer"
                className="rounded p-1 text-slate-400 hover:bg-sky-50 hover:text-[#0f6eb4]"
                title="打开岗位链接"
                data-testid={`job-link-${app.company}`}
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() =>
                openMockInterview({
                  company: app.company,
                  targetRole: app.role,
                  jdText: app.jd_text,
                })
              }
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[#0f6eb4] hover:bg-sky-50"
              title="带着该公司岗位 JD 进入 AI 模拟面试"
            >
              <MessageSquareCode className="h-3 w-3" />
              模拟面试
            </button>
            <button
              type="button"
              onClick={() => openEditForm(app)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="编辑"
            >
              <Pencil className="h-3 w-3" />
            </button>
            {confirmDeleteId === app.id ? (
              <span className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  data-testid={`confirm-delete-app-${app.id}`}
                  onClick={() => void handleDelete(app.id)}
                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-700"
                >
                  确认
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded border border-slate-200 px-1 py-0.5 text-[10px] text-slate-500"
                >
                  取消
                </button>
              </span>
            ) : (
              <button
                type="button"
                data-testid={`delete-app-${app.id}`}
                onClick={() => setConfirmDeleteId(app.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                title="删除"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#f8fafc] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="application-tracker-modal"
      >
        {/* 头部栏 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-3">
          <div className="flex items-center gap-2.5">
            <KanbanSquare className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">投递追踪看板</h2>
            {stats && (
              <div className="hidden items-center gap-2 text-[11px] text-slate-500 sm:flex">
                <span className="rounded bg-slate-100 px-2 py-0.5 tabular-nums">
                  进面率 {stats.interview_rate}%
                </span>
                {stats.avg_match_score !== null && (
                  <span className="rounded bg-sky-50 px-2 py-0.5 text-[#0f6eb4] tabular-nums">
                    平均匹配 {stats.avg_match_score}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜公司 / 岗位 / 城市..."
                className="w-40 rounded-lg border border-slate-200 bg-slate-50 py-1 pl-7 pr-2 text-xs outline-none focus:border-[#0f6eb4] focus:bg-white sm:w-48"
              />
            </div>

            <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 ${
                  viewMode === "kanban" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                }`}
              >
                <KanbanSquare className="h-3.5 w-3.5" />
                看板
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 ${
                  viewMode === "list" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
                }`}
              >
                <List className="h-3.5 w-3.5" />
                列表
              </button>
            </div>

            <button
              type="button"
              data-testid="export-applications-csv"
              disabled={items.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              title="导出当前投递台账为 CSV（可用 Excel 打开）"
            >
              <Download className="h-3.5 w-3.5 text-[#0f6eb4]" />
              导出 CSV
            </button>

            <button
              type="button"
              data-testid="add-application-btn"
              onClick={() => openCreateForm("applied")}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
            >
              <Plus className="h-3.5 w-3.5" />
              新增投递
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 漏斗统计筛选条 */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-5 py-2">
          {funnelPills.map((p) => {
            const active = statusFilter === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setStatusFilter(p.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span>{p.label}</span>
                <span className="rounded-full bg-slate-100 px-1.5 text-[10px] tabular-nums text-slate-700">
                  {p.count}
                </span>
              </button>
            );
          })}
        </div>

        {errMsg && (
          <div className="mx-5 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
            {errMsg}
          </div>
        )}

        {/* 新增 / 编辑抽屉 */}
        {formOpen && (
          <form
            onSubmit={(e) => void handleSave(e)}
            className="mx-5 mt-3 shrink-0 rounded-xl border border-sky-200 bg-white p-4 shadow-sm"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                {editingId ? "编辑投递记录" : "新增投递记录"}
              </span>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-xs text-slate-400 hover:text-slate-700"
              >
                收起
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <input
                required
                value={form.company}
                onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
                placeholder="公司名称 *"
                data-testid="app-input-company"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
              <input
                required
                value={form.role}
                onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                placeholder="投递岗位 *"
                data-testid="app-input-role"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
              <input
                value={form.city || ""}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                placeholder="城市（如：北京/上海）"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
              <input
                value={form.salary_range || ""}
                onChange={(e) => setForm((f) => ({ ...f, salary_range: e.target.value }))}
                placeholder="薪资范围（可选）"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
              <select
                value={form.resume_id || ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, resume_id: e.target.value || null }))
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              >
                <option value="">不关联简历版本</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    简历：{v.title}
                  </option>
                ))}
              </select>
              <select
                value={form.status || "applied"}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as ApplicationStatus }))
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              >
                {(Object.keys(STATUS_META) as ApplicationStatus[]).map((st) => (
                  <option key={st} value={st}>
                    阶段：{STATUS_META[st].label}
                  </option>
                ))}
              </select>
              <input
                value={form.next_interview_at || ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, next_interview_at: e.target.value }))
                }
                placeholder="下次面试时间（如：周四 15:00）"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
              <input
                value={form.notes || ""}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="备注 / 面试复盘"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
              />
            </div>
            <textarea
              value={form.jd_text || ""}
              onChange={(e) => setForm((f) => ({ ...f, jd_text: e.target.value }))}
              rows={2}
              data-testid="app-input-jd"
              placeholder="粘贴岗位 JD（保存后将自动计算与关联简历的匹配分，并可一键进入 AI 模拟面试）"
              className="mt-2.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0f6eb4]"
            />
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="app-submit-btn"
                className="rounded-lg bg-[#0f6eb4] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
              >
                {saving ? "保存中..." : editingId ? "更新记录" : "保存投递"}
              </button>
            </div>
          </form>
        )}

        {/* 主视图区域 */}
        <div className="flex-1 overflow-auto p-5 rc-scroll">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#0f6eb4]" />
              正在加载投递看板...
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white text-center">
              <KanbanSquare className="h-7 w-7 text-slate-300" />
              <div className="text-xs font-medium text-slate-600">还没有投递记录</div>
              <p className="text-[11px] text-slate-400">
                记录每一次投递并绑定对应的简历版本，方便追踪面试进度和复盘。
              </p>
              <button
                type="button"
                onClick={() => openCreateForm("applied")}
                className="mt-1 rounded-lg bg-[#0f6eb4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
              >
                添加第一条投递
              </button>
            </div>
          ) : viewMode === "kanban" ? (
            <div className="grid min-w-[960px] grid-cols-6 gap-3">
              {KANBAN_COLUMNS.map((col) => {
                const colItems = items.filter((it) => STATUS_META[it.status]?.column === col.key);
                return (
                  <div
                    key={col.key}
                    className="flex flex-col rounded-xl border border-slate-200/80 bg-slate-100/70 p-2.5"
                  >
                    <div className="mb-2 flex items-center justify-between px-0.5">
                      <span className="text-xs font-semibold text-slate-700">{col.label}</span>
                      <div className="flex items-center gap-1">
                        <span className="rounded-full bg-white px-1.5 text-[10px] font-medium text-slate-600 tabular-nums">
                          {colItems.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => openCreateForm(col.defaultStatus)}
                          className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-[#0f6eb4]"
                          title={`在「${col.label}」新增`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {colItems.map(renderCard)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">公司 / 岗位</th>
                    <th className="px-3 py-2 font-medium">城市 / 薪资</th>
                    <th className="px-3 py-2 font-medium">关联简历</th>
                    <th className="px-3 py-2 font-medium">匹配分</th>
                    <th className="px-3 py-2 font-medium">阶段</th>
                    <th className="px-3 py-2 font-medium">下次时间 / 备注</th>
                    <th className="px-3 py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((app) => {
                    const meta = STATUS_META[app.status] || STATUS_META.applied;
                    return (
                      <tr key={app.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">{app.company}</div>
                          <div className="text-[11px] text-slate-600">{app.role}</div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-500">
                          {[app.city, app.salary_range].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          {app.resume_title_snapshot ? (
                            <button
                              type="button"
                              disabled={!app.resume_id}
                              onClick={() => void handleJumpResume(app.resume_id)}
                              className="max-w-[160px] truncate text-[11px] text-[#0f6eb4] hover:underline disabled:text-slate-400"
                            >
                              {app.resume_title_snapshot}
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {app.match_score !== null ? (
                            <span className="font-semibold text-slate-800">{app.match_score}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            value={app.status}
                            onChange={(e) =>
                              void handleStatusChange(app, e.target.value as ApplicationStatus)
                            }
                            className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium outline-none ${meta.badge}`}
                          >
                            {(Object.keys(STATUS_META) as ApplicationStatus[]).map((st) => (
                              <option key={st} value={st}>
                                {STATUS_META[st].label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-2.5 text-[11px] text-slate-500">
                          {app.next_interview_at || app.notes || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {sanitizeLinkUrl(app.job_url) && (
                            <a
                              href={sanitizeLinkUrl(app.job_url)}
                              target="_blank"
                              rel="noreferrer"
                              className="mr-2 inline-flex items-center gap-0.5 text-[11px] text-slate-500 hover:text-[#0f6eb4]"
                            >
                              <ExternalLink className="h-3 w-3" />
                              链接
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openMockInterview({
                                company: app.company,
                                targetRole: app.role,
                                jdText: app.jd_text,
                              })
                            }
                            className="mr-2 text-[11px] font-medium text-[#0f6eb4] hover:underline"
                          >
                            模拟面试
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(app)}
                            className="mr-2 text-[11px] text-slate-500 hover:text-slate-800"
                          >
                            编辑
                          </button>
                          {confirmDeleteId === app.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(app.id)}
                                className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[10.5px] text-slate-500"
                              >
                                取消
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(app.id)}
                              className="text-[11px] text-rose-500 hover:text-rose-700"
                            >
                              删除
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
