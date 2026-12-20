import React, { useState } from "react";
import { AlertCircle, BookOpen, Check, Copy, Download, FileText, Sparkles, X } from "lucide-react";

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

const SYNTAX_SNIPPETS = [
  {
    title: "加粗核心关键词与结果数字",
    code: "**查询性能优化**：引入 **ClickHouse** 物化视图，将 P95 延迟从 3.4s 降至 **280ms**。",
    preview: (
      <>
        <strong className="text-slate-900">查询性能优化</strong>：引入{" "}
        <strong className="text-slate-900">ClickHouse</strong> 物化视图，将 P95 延迟从 3.4s 降至{" "}
        <strong className="text-slate-900">280ms</strong>。
      </>
    ),
    tip: "在左侧编辑框选中文字后，直接点击右上角 B 按钮即可自动包裹 **...**。",
  },
  {
    title: "标记待核实的量化指标",
    code: "连续运行 24 小时常驻内存稳定在 **【待确认】MB**。",
    preview: (
      <>
        连续运行 24 小时常驻内存稳定在{" "}
        <span className="rounded bg-amber-100 px-1 py-0.2 font-semibold text-amber-800">【待确认】</span>
        <strong className="text-slate-900">MB</strong>。
      </>
    ),
    tip: "暂时不确定具体数据时可先写 【待确认】，导出 PDF 前系统会提醒你补充。",
  },
  {
    title: "高密度 STAR 要点句式",
    code: "**痛点动作**：针对【具体问题】，采用 **【技术方案】** 实现，使【指标】从 X 改善至 **Y**。",
    preview: (
      <>
        <strong className="text-slate-900">痛点动作</strong>：针对【具体问题】，采用{" "}
        <strong className="text-slate-900">【技术方案】</strong> 实现，使【指标】从 X 改善至{" "}
        <strong className="text-slate-900">Y</strong>。
      </>
    ),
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
    title: "不要手写 HTML 标签",
    bad: "<b>核心指标</b>",
    good: "**核心指标**",
    note: "简历不支持直接写 HTML 标签，加粗统一使用 **关键词** 即可。",
  },
  {
    title: "导出前清零待确认标记",
    bad: "延迟降低 【待确认】%",
    good: "延迟降低 **42%**（已核对日志）",
    note: "若无法确认具体数字，请改为定性表达，严禁保留占位符投递。",
  },
];

export const MarkdownGuideModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [tab, setTab] = useState<"syntax" | "template" | "pitfalls">("syntax");
  const [copiedKey, setCopiedKey] = useState("");

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 忽略无剪贴板权限环境
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1800);
  };

  const downloadTemplate = () => {
    const blob = new Blob([SAMPLE_MD_RESUME], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "个人简历模板.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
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
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-slate-600">
                在左侧编辑框里写简历要点，只需掌握下面 3 个简单写法，无需记忆复杂的排版语法。
              </p>
              {SYNTAX_SNIPPETS.map((item, idx) => (
                <div key={item.title} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">{item.title}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(`syn_${idx}`, item.code)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                    >
                      {copiedKey === `syn_${idx}` ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === `syn_${idx}` ? "已复制" : "复制写法"}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-lg bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
                      <div className="mb-1 text-[10px] text-sky-400">输入文本</div>
                      {item.code}
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700">
                      <div className="mb-1 text-[10px] font-medium text-slate-400">简历显示效果</div>
                      {item.preview}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">提示：{item.tip}</p>
                </div>
              ))}
            </div>
          )}

          {tab === "template" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  下载后改为个人真实信息，可直接通过顶栏「导入资料」快速导入。
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText("tpl_all", SAMPLE_MD_RESUME)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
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
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0f6eb4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0d5e9b]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载 个人简历模板.md
                  </button>
                </div>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11.5px] leading-relaxed text-slate-100 rc-scroll">
                {SAMPLE_MD_RESUME}
              </pre>
            </div>
          )}

          {tab === "pitfalls" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {PITFALLS.map((p) => (
                <div key={p.title} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-slate-900">{p.title}</div>
                  <div className="space-y-1 text-[11px]">
                    <div className="rounded bg-rose-50 px-2 py-1 font-mono text-rose-700">
                      错误：{p.bad}
                    </div>
                    <div className="rounded bg-emerald-50 px-2 py-1 font-mono text-emerald-700">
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
