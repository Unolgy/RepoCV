import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  Columns2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  FileUp,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { renderRichInline } from "../../engine/richText";
import { useResumeStore } from "../../store/useResumeStore";

const SAMPLE_MD_RESUME = `# 你的姓名
求职意向：后端开发 / AI 应用工程师
电话：138-0000-0000 | 邮箱：name@example.com | 现居：杭州
GitHub：github.com/your-name

## 教育背景
### 哈佛大学 · 26 计算机科学技术 · 本科（2022.09 - 2026.06）
- GPA: 3.69 / 4.0（专业前 12%）
- 主修课程：数据结构、操作系统、数据库原理、计算机网络

## 专业技能
- **编程语言**：熟练使用 **Python**、**Go**、**TypeScript** 与 **SQL**
- **后端与存储**：熟悉 **FastAPI**、**PostgreSQL**、**Redis** 与 Docker 部署

## 实习经历
### 某某科技公司 · 后端研发实习生（2025.06 - 2025.09）
- **查询性能优化**：针对日均 **1.2 亿条** 日志聚合慢查询，引入 **ClickHouse** 物化视图，P95 延迟从 3.4s 降至 **280ms**。
- **异步导出改造**：迁移至 **Redis Stream** 分片流式下载，单节点内存峰值降低 **54%**。

## 核心项目经历
### 项目名称（2025.02 - 2025.05）
角色：核心开发者 | 仓库：github.com/your-name/project
- **核心架构**：使用 **Go** 协程池实现异常链路优先采样，单节点稳定写入 **18,000 spans/s**。
- **排查体验**：使用 **React** 加虚拟滚动展示调用树，首屏交互耗时控制在 **120ms**。

## 竞赛荣誉
- **ICPC 国际大学生程序设计竞赛** · 区域赛银奖（2025.07）
`;

const INITIAL_SANDBOX_TEXT =
  '**查询性能优化**：针对日均 **1.2 亿条** 日志慢查询，引入 <span style="color:#0f6eb4">**ClickHouse**</span> 物化视图，P95 延迟降至 <span style="font-size:10.5pt">**280ms**</span>，并支持 <u>在线排查</u>（时间复杂度 O(n<sup>2</sup>) → O(n<sub>log n</sub>)）。详见 [项目主页](https://github.com/your-name/project)，峰值 QPS 暂标 **【待确认】**。';

const QUICK_INSERTS: Array<{ label: string; snippet: string }> = [
  { label: "加粗", snippet: "**核心词**" },
  { label: "斜体", snippet: "*英文术语*" },
  { label: "下划线", snippet: "<u>重点结论</u>" },
  { label: "蓝色强调", snippet: '<span style="color:#0f6eb4">蓝色重点</span>' },
  { label: "局部放大", snippet: '<span style="font-size:10.5pt">**280ms**</span>' },
  { label: "链接", snippet: "[项目主页](https://github.com/your-name)" },
  { label: "上下标", snippet: "O(n<sup>2</sup>) / H<sub>2</sub>O" },
  { label: "待确认", snippet: "【待确认】" },
];

const SYNTAX_SNIPPETS: Array<{ title: string; code: string; tip: string; previewNode?: React.ReactNode }> = [
  {
    title: "加粗核心关键词与结果数字",
    code: "**查询性能优化**：引入 **ClickHouse** 物化视图，将 P95 延迟从 3.4s 降至 **280ms**。",
    tip: "在左侧要点框选中文字后，按 Ctrl+B 或点击工具栏 B 按钮即可自动包裹 **...**。",
  },
  {
    title: "斜体、下划线与上下标",
    code: "实现 *Zero-Copy* 转发并支持 <u>断点续传</u>，吞吐公式为 Q = 2<sup>k</sup> × B<sub>0</sub>。",
    tip: "选中文字按 Ctrl+I 可快速斜体；下划线、上标、下标均支持在格式工具栏一键切换。",
  },
  {
    title: "文字颜色与局部字号",
    code: '将核心指标设为 <span style="color:#0f6eb4">**99.95%**</span>，重要数字可局部放大到 <span style="font-size:10.5pt">**18k QPS**</span>。',
    tip: "建议全篇只用 1 种强调色（与模板主色一致），避免五颜六色破坏简历专业感。",
  },
  {
    title: "可点击超链接",
    code: "开源代码与在线演示见 [项目主页](https://github.com/your-name/project)。",
    tip: "导出的矢量 PDF 会保留原生可点击超链接，HR 可直接打开你的 GitHub 或作品集。",
  },
  {
    title: "内联配图与自定义宽度",
    code: "系统拓扑说明：![架构图|w=240](图片地址)",
    tip: "在工具栏上传图片后，可直接悬停画布中的图片并拖拽右下角圆点缩放宽度（60–620px）。",
    previewNode: (
      <span>
        系统拓扑说明：
        <span className="ml-1 inline-flex items-center gap-1 rounded border border-dashed border-slate-300 bg-white px-2 py-0.5 text-[10.5px] text-slate-600">
          [配图预览 · 架构图 · 宽 240px]
        </span>
      </span>
    ),
  },
  {
    title: "标记待核实的量化指标",
    code: "连续运行 24 小时常驻内存稳定在 **【待确认】MB**。",
    tip: "暂时不确定具体数据时可先写 【待确认】，导出 PDF 前系统会高亮提醒核实。",
  },
  {
    title: "多级缩进（1–3 级）与 12 种项目符号",
    code: "**主方案**：设计三级缓存架构，支持按要点按 **Tab / Shift+Tab** 分层缩进。",
    tip: "左栏每条要点右上角可自由切换圆点、方块、圆圈、数字、(1) 等 12 种符号样式。",
  },
  {
    title: "高密度 STAR 要点句式",
    code: "**痛点动作**：针对【具体问题】，采用 **【技术方案】** 实现，使【指标】从 X 改善至 **Y**。",
    tip: "尽量避免「参与了/协助了/负责日常」流水账，突出个人动作与可验证结果。",
  },
];

const PITFALLS = [
  {
    title: "星号内侧不要多打空格",
    bad: "** 280ms **",
    good: "**280ms**",
    note: "多余空格会导致部分解析器无法正确识别加粗边界。",
  },
  {
    title: "必须用英文半角星号 *",
    bad: "＊＊FastAPI＊＊",
    good: "**FastAPI**",
    note: "中文输入法下的全角星号不会被渲染为加粗效果。",
  },
  {
    title: "只使用受支持的安全样式标签",
    bad: "<b>加粗</b> 或 <div onclick=...>",
    good: "**加粗** / <u>下划线</u> / <span style=\"color:#0f6eb4\">强调</span>",
    note: "仅放行工具栏生成的 u / sup / sub 与 color/font-size span，其余 HTML 会自动转义防 XSS。",
  },
  {
    title: "导出前清零待确认标记",
    bad: "延迟降低 【待确认】%",
    good: "延迟降低 **42%**（已核对日志）",
    note: "若无法确认具体数字，请改为定性表达，严禁保留占位符投递。",
  },
];

interface ParsedSection {
  title: string;
  entries: Array<{
    heading?: string;
    meta?: string;
    bullets: string[];
  }>;
}

/** 轻量实时预览组件：将标准 .md 简历源码即时渲染成近似 A4 商务蓝简历效果。 */
const MarkdownResumePreview: React.FC<{ markdown: string }> = ({ markdown }) => {
  const parsed = useMemo(() => {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    let name = "";
    const metaLines: string[] = [];
    const sections: ParsedSection[] = [];
    let currentSection: ParsedSection | null = null;
    let currentEntry: ParsedSection["entries"][number] | null = null;

    const ensureEntry = () => {
      if (!currentSection) {
        currentSection = { title: "概述", entries: [] };
        sections.push(currentSection);
      }
      if (!currentEntry) {
        currentEntry = { bullets: [] };
        currentSection.entries.push(currentEntry);
      }
      return currentEntry;
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("# ") && !line.startsWith("## ")) {
        name = line.slice(2).trim();
      } else if (line.startsWith("## ") && !line.startsWith("### ")) {
        currentSection = { title: line.slice(3).trim(), entries: [] };
        sections.push(currentSection);
        currentEntry = null;
      } else if (line.startsWith("### ")) {
        if (!currentSection) {
          currentSection = { title: "经历", entries: [] };
          sections.push(currentSection);
        }
        currentEntry = { heading: line.slice(4).trim(), bullets: [] };
        currentSection.entries.push(currentEntry);
      } else if (/^[-*•]\s+/.test(line)) {
        ensureEntry().bullets.push(line.replace(/^[-*•]\s+/, ""));
      } else if (!currentSection) {
        metaLines.push(line);
      } else {
        const entry = ensureEntry();
        entry.meta = entry.meta ? `${entry.meta} | ${line}` : line;
      }
    }
    return { name, metaLines, sections };
  }, [markdown]);

  return (
    <div className="min-h-[360px] rounded-xl border border-slate-200 bg-white p-5 text-[11px] leading-relaxed text-slate-800 shadow-inner">
      <div className="border-b border-slate-100 pb-3">
        <div className="text-lg font-bold tracking-tight text-slate-900">
          {parsed.name || "你的姓名"}
        </div>
        {parsed.metaLines.length > 0 && (
          <div className="mt-1 space-y-0.5 text-[10.5px] text-slate-600">
            {parsed.metaLines.map((m, i) => (
              <div key={i}>{renderRichInline(m, `mdp_m_${i}`)}</div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 space-y-3">
        {parsed.sections.map((sec, si) => (
          <div key={`${sec.title}_${si}`} className="space-y-1.5">
            <div className="flex overflow-hidden rounded-[2px] bg-[#e6f2fa]">
              <span className="bg-[#0f6eb4] px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
                {sec.title}
              </span>
            </div>
            <div className="space-y-2 pl-0.5">
              {sec.entries.map((entry, ei) => (
                <div key={ei} className={entry.heading ? "border-l-2 border-slate-200 pl-2.5" : ""}>
                  {entry.heading && (
                    <div className="text-[11px] font-semibold text-slate-900">
                      {renderRichInline(entry.heading, `mdp_h_${si}_${ei}`)}
                    </div>
                  )}
                  {entry.meta && (
                    <div className="text-[10px] text-slate-500">
                      {renderRichInline(entry.meta, `mdp_meta_${si}_${ei}`)}
                    </div>
                  )}
                  {entry.bullets.length > 0 && (
                    <ul className="mt-1 space-y-0.5 pl-3.5 list-disc marker:text-[#0f6eb4]">
                      {entry.bullets.map((b, bi) => (
                        <li key={bi} className="text-[10.5px] leading-relaxed text-slate-700">
                          {renderRichInline(b, `mdp_b_${si}_${ei}_${bi}`)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const MarkdownGuideModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const selectVersion = useResumeStore((s) => s.selectVersion);

  const [tab, setTab] = useState<"syntax" | "template" | "pitfalls">("syntax");
  const [copiedKey, setCopiedKey] = useState("");

  // 语法互动沙盒
  const [sandboxText, setSandboxText] = useState(INITIAL_SANDBOX_TEXT);
  const sandboxRef = useRef<HTMLTextAreaElement | null>(null);

  // 模板源码 + 实时对照预览
  const [templateMd, setTemplateMd] = useState(SAMPLE_MD_RESUME);
  const [tplView, setTplView] = useState<"split" | "source" | "preview">("split");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 忽略无剪贴板权限环境
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1800);
  };

  const insertIntoSandbox = (snippet: string) => {
    const el = sandboxRef.current;
    if (!el) {
      setSandboxText((prev) => `${prev}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? sandboxText.length;
    const end = el.selectionEnd ?? sandboxText.length;
    const next = sandboxText.slice(0, start) + snippet + sandboxText.slice(end);
    setSandboxText(next);
    window.setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 0);
  };

  const downloadTemplate = () => {
    const blob = new Blob([templateMd], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "个人简历模板.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportTemplateAsNew = async () => {
    if (!templateMd.trim() || importing) return;
    setImporting(true);
    setImportError("");
    try {
      const file = new File([templateMd], "个人简历模板.md", {
        type: "text/markdown",
      });
      const res = await api.importResumeDocument(file, {
        mode: "new_version",
        title: "Markdown 模板简历",
      });
      if (res.version) {
        const list = await api.listResumes();
        useResumeStore.setState({ versions: list });
        await selectVersion(res.version.id);
      }
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "导入失败，请稍后重试");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="markdown-guide-modal"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4.5 w-4.5 text-[#0f6eb4]" />
            <h2 className="text-sm font-semibold text-slate-900">Markdown 简历写作教程</h2>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
            {(
              [
                ["syntax", "编辑框语法", Sparkles],
                ["template", "标准 .md 模板", FileText],
                ["pitfalls", "常见避坑", AlertCircle],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium whitespace-nowrap transition ${
                  tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 rc-scroll">
          {tab === "syntax" && (
            <div className="space-y-4">
              {/* 实时试写沙盒 */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">
                    在线试写沙盒（左侧修改，右侧同步呈现真实渲染效果）
                  </div>
                  <button
                    type="button"
                    onClick={() => setSandboxText(INITIAL_SANDBOX_TEXT)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    还原示例
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_INSERTS.map((qi) => (
                    <button
                      key={qi.label}
                      type="button"
                      onClick={() => insertIntoSandbox(qi.snippet)}
                      className="rounded-md border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-medium text-[#0f6eb4] hover:bg-sky-100/70"
                    >
                      + {qi.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <textarea
                    ref={sandboxRef}
                    rows={4}
                    data-testid="md-sandbox-input"
                    value={sandboxText}
                    onChange={(e) => setSandboxText(e.target.value)}
                    className="w-full resize-y rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100 outline-none focus:border-[#0f6eb4]"
                  />
                  <div
                    data-testid="md-sandbox-preview"
                    className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-800 shadow-inner"
                  >
                    <div>
                      <div className="mb-1.5 text-[10px] font-medium text-slate-400">
                        真实简历渲染效果
                      </div>
                      <p className="break-words">{renderRichInline(sandboxText, "md_sb")}</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {SYNTAX_SNIPPETS.map((item, idx) => (
                  <div key={item.title} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{item.title}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(`syn_${idx}`, item.code)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                      >
                        {copiedKey === `syn_${idx}` ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedKey === `syn_${idx}` ? "已复制" : "复制"}
                      </button>
                    </div>
                    <div className="rounded-lg bg-slate-950 p-2 font-mono text-[10.5px] leading-relaxed text-slate-200 break-all">
                      {item.code}
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11.5px] leading-relaxed text-slate-700 break-words">
                      <span className="mr-1.5 text-[10px] font-medium text-slate-400">效果</span>
                      {item.previewNode ?? renderRichInline(item.code, `md_sn_${idx}`)}
                    </div>
                    <p className="text-[11px] text-slate-500">提示：{item.tip}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "template" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px]">
                  {(
                    [
                      ["split", "左右对照", Columns2],
                      ["source", "仅源码", FileCode2],
                      ["preview", "仅预览", Eye],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTplView(id)}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                        tplView === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTemplateMd(SAMPLE_MD_RESUME)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    重置模板
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText("tpl_all", templateMd)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    {copiedKey === "tpl_all" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === "tpl_all" ? "已复制模板" : "一键复制"}
                  </button>
                  <button
                    type="button"
                    onClick={downloadTemplate}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载 个人简历模板.md
                  </button>
                  <button
                    type="button"
                    data-testid="md-guide-import-btn"
                    disabled={importing}
                    onClick={() => void handleImportTemplateAsNew()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                  >
                    {importing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileUp className="h-3.5 w-3.5" />
                    )}
                    一键导入为新简历
                  </button>
                </div>
              </div>

              {importError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {importError}
                </div>
              )}

              <div
                className={`grid grid-cols-1 gap-3 ${
                  tplView === "split" ? "lg:grid-cols-2" : ""
                }`}
              >
                {tplView !== "preview" && (
                  <textarea
                    rows={18}
                    value={templateMd}
                    data-testid="md-template-source"
                    onChange={(e) => setTemplateMd(e.target.value)}
                    className="w-full resize-y rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100 outline-none focus:border-[#0f6eb4] rc-scroll"
                  />
                )}
                {tplView !== "source" && (
                  <div data-testid="md-template-preview">
                    <MarkdownResumePreview markdown={templateMd} />
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "pitfalls" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {PITFALLS.map((p) => (
                <div key={p.title} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-slate-900">{p.title}</div>
                  <div className="space-y-1 text-[11px]">
                    <div className="rounded bg-rose-50 px-2 py-1 font-mono text-rose-700 break-all">
                      错误：{p.bad}
                    </div>
                    <div className="rounded bg-emerald-50 px-2 py-1 font-mono text-emerald-700 break-all">
                      正确：{p.good}
                    </div>
                  </div>
                  <p className="text-[11px] leading-snug text-slate-500">{p.note}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
