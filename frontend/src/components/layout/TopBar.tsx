import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronDown,
  CopyPlus,
  Download,
  FileCode2,
  FileJson,
  FileUp,
  FolderGit2,
  FolderKanban,
  FolderOpen,
  GitCompareArrows,
  History,
  KanbanSquare,
  Languages,
  LayoutTemplate,
  MessageSquareCode,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Settings,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { StylePopover } from "./StylePopover";

interface TopBarProps {
  onOpenExportModal: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenExportModal }) => {
  const versions = useResumeStore((s) => s.versions);
  const activeVersion = useResumeStore((s) => s.activeVersion);
  const selectVersion = useResumeStore((s) => s.selectVersion);
  const deleteVersion = useResumeStore((s) => s.deleteVersion);
  const importFromJson = useResumeStore((s) => s.importFromJson);
  const pastLen = useResumeStore((s) => s.past.length);
  const futureLen = useResumeStore((s) => s.future.length);
  const undo = useResumeStore((s) => s.undo);
  const redo = useResumeStore((s) => s.redo);
  const saveStatus = useResumeStore((s) => s.saveStatus);
  const flushSave = useResumeStore((s) => s.flushSave);

  const leftPanelOpen = useWorkbenchStore((s) => s.leftPanelOpen);
  const toggleLeftPanel = useWorkbenchStore((s) => s.toggleLeftPanel);
  const rightPanelOpen = useWorkbenchStore((s) => s.rightPanelOpen);
  const toggleRightPanel = useWorkbenchStore((s) => s.toggleRightPanel);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const openMockInterview = useWorkbenchStore((s) => s.openMockInterview);

  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [careerMenuOpen, setCareerMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [notice, setNotice] = useState("");
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const importMenuRef = useRef<HTMLDivElement | null>(null);
  const careerMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const styleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) setVersionMenuOpen(false);
      if (importMenuRef.current && !importMenuRef.current.contains(target)) setImportMenuOpen(false);
      if (careerMenuRef.current && !careerMenuRef.current.contains(target)) setCareerMenuOpen(false);
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) setMoreMenuOpen(false);
      if (styleRef.current && !styleRef.current.contains(target)) setStyleOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 2400);
  };

  const handleExportJson = async () => {
    if (!activeVersion) return;
    await flushSave();
    const payload = await api.exportJson(activeVersion.id);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeVersion.title}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashNotice("JSON 备份已导出");
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      await importFromJson(raw);
      flashNotice("JSON 简历已导入为新版本");
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : "JSON 格式无效");
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  };

  const handleTranslate = async (targetLang: "en" | "zh") => {
    if (!activeVersion || translating) return;
    setTranslating(true);
    flashNotice(targetLang === "en" ? "正在生成英文版..." : "正在生成中文版...");
    try {
      await flushSave();
      const res = await api.translateResume(activeVersion.id, {
        target_lang: targetLang,
        create_new_version: true,
      });
      const list = await api.listResumes();
      useResumeStore.setState({ versions: list });
      await selectVersion(res.resume_id);
      flashNotice(
        res.translation_mode === "llm"
          ? `已用 AI 生成${targetLang === "en" ? "英文" : "中文"}版`
          : `已生成${targetLang === "en" ? "英文" : "中文"}版（词典模式）`
      );
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : "翻译失败");
    } finally {
      setTranslating(false);
    }
  };

  const handleExportEditableHtml = async () => {
    if (!activeVersion) return;
    await flushSave();
    const htmlText = await api.exportEditableHtml(activeVersion.id);
    const blob = new Blob([htmlText], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeVersion.title}-可编辑版.html`;
    a.click();
    URL.revokeObjectURL(url);
    flashNotice("独立可编辑 HTML 已导出");
  };

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3">
      {/* 左侧品牌 + 左栏折叠 + 版本切换 */}
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex shrink-0 items-center gap-2 select-none">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0f6eb4] text-xs font-bold tracking-tight text-white">
            RC
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            RepoCV <span className="hidden font-normal text-slate-400 sm:inline">码历</span>
          </span>
        </div>

        <button
          type="button"
          onClick={toggleLeftPanel}
          data-testid="toggle-left-panel"
          className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          title={leftPanelOpen ? "收起左侧编辑栏" : "展开左侧编辑栏"}
        >
          {leftPanelOpen ? (
            <PanelLeftClose className="h-3.5 w-3.5" />
          ) : (
            <PanelLeftOpen className="h-3.5 w-3.5" />
          )}
        </button>

        <div className="h-4 w-px shrink-0 bg-slate-200" />

        <div className="relative min-w-0 flex-1" ref={menuRef}>
          <button
            type="button"
            onClick={() => setVersionMenuOpen((v) => !v)}
            className="inline-flex w-full max-w-[220px] min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
          >
            <span className="truncate">{activeVersion?.title || "选择简历版本"}</span>
            {activeVersion?.is_master && (
              <span className="shrink-0 rounded bg-slate-200 px-1 py-0.2 text-[10px] text-slate-700">
                母版
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </button>

          {versionMenuOpen && (
            <div className="absolute left-0 top-10 w-[300px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500">
                简历版本（{versions.length}）
              </div>
              <div className="max-h-60 overflow-y-auto rc-scroll">
                {versions.map((ver) => {
                  const active = ver.id === activeVersion?.id;
                  return (
                    <div
                      key={ver.id}
                      className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs ${
                        active ? "bg-sky-50 text-[#0f6eb4]" : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          void selectVersion(ver.id);
                          setVersionMenuOpen(false);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">{ver.title}</span>
                          {ver.is_master && (
                            <span className="shrink-0 rounded bg-slate-200 px-1 text-[10px] text-slate-700">
                              母版
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                          <span>{ver.target_pages} 页</span>
                          <span>内容分 {ver.anti_slop_score}</span>
                          {ver.unconfirmed_count > 0 && (
                            <span className="text-amber-600">{ver.unconfirmed_count} 处待确认</span>
                          )}
                        </div>
                      </button>
                      {versions.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void deleteVersion(ver.id);
                          }}
                          className="ml-2 rounded p-1 text-slate-400 opacity-0 hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                          title="删除版本"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-1 space-y-0.5 border-t border-slate-100 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setVersionMenuOpen(false);
                    setActiveModal("my_resumes");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100"
                >
                  <FolderKanban className="h-3.5 w-3.5 text-[#0f6eb4]" />
                  打开我的简历库（{versions.length}）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVersionMenuOpen(false);
                    setActiveModal("fork");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#0f6eb4] hover:bg-sky-50"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                  复制为新版本
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVersionMenuOpen(false);
                    setActiveModal("version_diff");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <GitCompareArrows className="h-3.5 w-3.5 text-slate-500" />
                  对比其他版本 / 历史快照
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          data-testid="open-my-resumes"
          onClick={() => setActiveModal("my_resumes")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#0f6eb4]/50 hover:bg-sky-50 hover:text-[#0f6eb4]"
          title="查看、管理、复制或粘贴保存的所有简历"
        >
          <FolderKanban className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden sm:inline">我的简历</span>
          <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-600 tabular-nums">
            {versions.length}
          </span>
        </button>

        {/* 保存状态（点击立即保存） */}
        <button
          type="button"
          onClick={() => {
            void flushSave().then(() => flashNotice("已保存到本地简历库"));
          }}
          title="点击立即保存到本地简历库"
          className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-[11px] text-slate-400 hover:bg-slate-100 hover:text-slate-700 xl:inline-flex"
        >
          {saveStatus === "saving" && "保存中..."}
          {saveStatus === "saved" && (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              已保存
            </>
          )}
          {saveStatus === "error" && <span className="text-rose-600">保存失败</span>}
          {notice && (
            <span className="ml-1 rounded bg-slate-900 px-2 py-0.5 text-[10px] text-white">
              {notice}
            </span>
          )}
        </button>
      </div>

      {/* 右侧紧凑分组操作栏（适配 1440px 与 1280px 无裁切） */}
      <div className="flex shrink-0 items-center gap-1.5">
        {/* 导入下拉菜单 */}
        <div className="relative" ref={importMenuRef}>
          <button
            type="button"
            data-testid="topbar-import-menu"
            onClick={() => setImportMenuOpen((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              importMenuOpen
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
            导入
            <ChevronDown className="h-3 w-3 text-slate-400" />
          </button>
          {importMenuOpen && (
            <div className="absolute right-0 top-10 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <button
                type="button"
                data-testid="menu-resume-import"
                onClick={() => {
                  setImportMenuOpen(false);
                  setActiveModal("resume_import");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0f6eb4] hover:bg-sky-50"
              >
                <FileUp className="h-3.5 w-3.5" />
                导入旧简历 (PDF/Word/MD)
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportMenuOpen(false);
                  setActiveModal("git_ingest");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <FolderGit2 className="h-3.5 w-3.5 text-[#0f6eb4]" />
                从 Git 仓库导入
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportMenuOpen(false);
                  setActiveModal("folder_ingest");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
                从本地资料导入
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setImportMenuOpen(false);
                  setActiveModal("md_guide");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <BookOpen className="h-3.5 w-3.5 text-slate-500" />
                MD 写作教程
              </button>
            </div>
          )}
        </div>

        <div className="relative" ref={careerMenuRef}>
          <button
            type="button"
            data-testid="topbar-career-menu"
            onClick={() => setCareerMenuOpen((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              careerMenuOpen
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
            title="岗位匹配分析、AI 互动模拟面试与投递追踪看板"
          >
            <BriefcaseBusiness className="h-3.5 w-3.5 text-[#0f6eb4]" />
            求职
            <ChevronDown className="h-3 w-3 text-slate-400" />
          </button>
          {careerMenuOpen && (
            <div className="absolute right-0 top-10 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <button
                type="button"
                data-testid="menu-job-pilot"
                onClick={() => {
                  setCareerMenuOpen(false);
                  setActiveModal("job_pilot");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0f6eb4] hover:bg-sky-50"
              >
                <Bot className="h-3.5 w-3.5" />
                Boss 自动求职控制台
              </button>
              <button
                type="button"
                data-testid="menu-career-toolbox"
                onClick={() => {
                  setCareerMenuOpen(false);
                  setActiveModal("career_toolbox");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <BriefcaseBusiness className="h-3.5 w-3.5 text-[#0f6eb4]" />
                JD 匹配 · 开场白 · 题库
              </button>
              <button
                type="button"
                data-testid="menu-mock-interview"
                onClick={() => {
                  setCareerMenuOpen(false);
                  openMockInterview();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0f6eb4] hover:bg-sky-50"
              >
                <MessageSquareCode className="h-3.5 w-3.5" />
                AI 互动模拟面试官
              </button>
              <button
                type="button"
                data-testid="menu-applications"
                onClick={() => {
                  setCareerMenuOpen(false);
                  setActiveModal("applications");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <KanbanSquare className="h-3.5 w-3.5 text-[#0f6eb4]" />
                投递追踪看板
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          data-testid="topbar-version-diff"
          onClick={() => setActiveModal("version_diff")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="对比任意两个版本或历史快照并跨版同步内容"
        >
          <GitCompareArrows className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden md:inline">对比</span>
        </button>

        <div className="h-4 w-px shrink-0 bg-slate-200" />

        <div className="flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            onClick={undo}
            disabled={pastLen === 0}
            className="rounded-md p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={futureLen === 0}
            className="rounded-md p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35"
            title="重做 (Ctrl+Shift+Z)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveModal("template_gallery")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="浏览 10 套模板或上传 PDF/图片识别复刻风格"
        >
          <LayoutTemplate className="h-3.5 w-3.5 text-[#0f6eb4]" />
          模板
        </button>

        <div className="relative shrink-0" ref={styleRef}>
          <button
            type="button"
            onClick={() => setStyleOpen((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              styleOpen
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
            title="调整主题皮肤色、字体、标题样式与字号间距"
          >
            <Palette className="h-3.5 w-3.5" />
            样式
          </button>
          {styleOpen && (
            <div className="absolute right-0 top-10">
              <StylePopover onClose={() => setStyleOpen(false)} />
            </div>
          )}
        </div>

        {/* 更多操作菜单（收纳低频导出/历史/备份/设置） */}
        <div className="relative shrink-0" ref={moreMenuRef}>
          <button
            type="button"
            data-testid="topbar-more-menu"
            onClick={() => setMoreMenuOpen((v) => !v)}
            className={`rounded-lg border p-1.5 transition ${
              moreMenuOpen
                ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                : "border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
            title="更多操作（历史、HTML/JSON 导出备份、模型设置）"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
          {moreMenuOpen && (
            <div className="absolute right-0 top-10 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <button
                type="button"
                data-testid="menu-translate-en"
                disabled={translating}
                onClick={() => {
                  setMoreMenuOpen(false);
                  void handleTranslate("en");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Languages className="h-3.5 w-3.5 text-[#0f6eb4]" />
                一键生成英文简历版
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setActiveModal("snapshots");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <History className="h-3.5 w-3.5 text-slate-500" />
                历史版本快照
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void handleExportEditableHtml();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <FileCode2 className="h-3.5 w-3.5 text-slate-500" />
                导出可编辑网页 (HTML)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void handleExportJson();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <FileJson className="h-3.5 w-3.5 text-slate-500" />
                导出 JSON 备份
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  importInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5 text-slate-500" />
                导入 JSON 备份
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setActiveModal("settings");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <Settings className="h-3.5 w-3.5 text-[#0f6eb4]" />
                模型与账号设置
              </button>
            </div>
          )}
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={handleImportJson}
          />
        </div>

        <button
          type="button"
          onClick={onOpenExportModal}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-[#0d5e9b]"
        >
          <Download className="h-3.5 w-3.5" />
          导出 PDF
        </button>

        <button
          type="button"
          onClick={toggleRightPanel}
          data-testid="toggle-right-panel"
          className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          title={rightPanelOpen ? "收起右侧栏" : "展开右侧栏"}
        >
          {rightPanelOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </header>
  );
};
