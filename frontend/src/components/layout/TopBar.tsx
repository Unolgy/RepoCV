import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronDown,
  CopyPlus,
  Download,
  FileCode2,
  FileJson,
  FolderGit2,
  FolderOpen,
  History,
  LayoutTemplate,
  Palette,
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

  const rightPanelOpen = useWorkbenchStore((s) => s.rightPanelOpen);
  const toggleRightPanel = useWorkbenchStore((s) => s.toggleRightPanel);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);

  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const styleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setVersionMenuOpen(false);
      }
      if (styleRef.current && !styleRef.current.contains(e.target as Node)) {
        setStyleOpen(false);
      }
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
    <header className="relative z-30 flex h-13 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3.5">
      {/* 左侧品牌 + 版本切换 */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2 select-none">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0f6eb4] text-xs font-bold tracking-tight text-white">
            RC
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            RepoCV <span className="font-normal text-slate-400">码历</span>
          </span>
        </div>

        <div className="h-5 w-px bg-slate-200" />

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setVersionMenuOpen((v) => !v)}
            className="inline-flex max-w-[270px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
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
            <div className="absolute left-0 top-10 w-[310px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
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
              <div className="mt-1 border-t border-slate-100 pt-1">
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
              </div>
            </div>
          )}
        </div>

        {/* 保存状态 */}
        <span className="hidden items-center gap-1 text-[11px] text-slate-400 xl:inline-flex">
          {saveStatus === "saving" && "保存中..."}
          {saveStatus === "saved" && (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              已自动保存
            </>
          )}
          {saveStatus === "error" && <span className="text-rose-600">保存失败</span>}
          {notice && <span className="ml-1 rounded bg-slate-900 px-2 py-0.5 text-[10px] text-white">{notice}</span>}
        </span>
      </div>

      {/* 右侧核心操作栏 */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveModal("md_guide")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="查看 Markdown 简历语法与标准模板教程"
        >
          <BookOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden lg:inline">MD 教程</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("git_ingest")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="连接 Git 仓库提取项目经历"
        >
          <FolderGit2 className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden lg:inline">导入仓库</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("folder_ingest")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="导入本地简历、证书、成绩单与证件照"
        >
          <FolderOpen className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden lg:inline">导入资料</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("career_toolbox")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="岗位匹配分析、打招呼话术与面试模拟题"
        >
          <BriefcaseBusiness className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden lg:inline">求职工具</span>
        </button>

        <div className="hidden h-4 w-px bg-slate-200 lg:block" />

        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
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
          onClick={() => setActiveModal("snapshots")}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
          title="历史记录"
        >
          <History className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">历史</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("template_gallery")}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          title="浏览 10 套模板或上传 PDF/图片识别复刻风格"
        >
          <LayoutTemplate className="h-3.5 w-3.5 text-[#0f6eb4]" />
          <span className="hidden lg:inline">模板中心</span>
        </button>

        <div className="relative" ref={styleRef}>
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
            版面样式
          </button>
          {styleOpen && (
            <div className="absolute right-0 top-10">
              <StylePopover onClose={() => setStyleOpen(false)} />
            </div>
          )}
        </div>

        <div className="hidden items-center rounded-lg border border-slate-200 sm:flex">
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            title="导出 JSON 备份"
          >
            <FileJson className="h-3.5 w-3.5" />
          </button>
          <div className="h-4 w-px bg-slate-200" />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            title="导入 JSON 备份"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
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
          onClick={() => setActiveModal("settings")}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          title="模型与账号设置"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleExportEditableHtml()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
          title="导出可编辑网页文件 (HTML)"
        >
          <FileCode2 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">导出 HTML</span>
        </button>

        <button
          type="button"
          onClick={onOpenExportModal}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-[#0d5e9b]"
        >
          <Download className="h-3.5 w-3.5" />
          导出 PDF
        </button>

        <button
          type="button"
          onClick={toggleRightPanel}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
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
