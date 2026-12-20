# RepoCV（码历）

用真实代码与个人档案构建高保真简历的本地优先智能工作台。

## 核心架构：三层分离模型

1. **Layer 1：个人事实档案库（Fact Vault）**  
   结构化原子事实卡片统一记录来源类型（`source_type`）、精确引用位置（`source_ref`）、原文摘录、置信度与核验状态（`verified / pending / ignored`），内置跨源字段冲突检测与 Diff 合并队列，杜绝静默覆盖。
2. **Layer 2：一库多版简历管理（Resume Versions）**  
   基于同一份事实库派生多份岗位定制版本，独立控制模块排序、显隐、条目内容、模板与样式参数，配备前端 Undo/Redo 历史栈、服务端持久化快照与 JSON 导入导出备份。
3. **Layer 3：前后端单一真相源（SSOT）A4 渲染引擎**  
   前后端共享 `shared/templates/` 下的纯 CSS 与 `@page { size: A4; margin: 0; }` 契约。内置 5 套中文 A4 精品模板（商务蓝通栏经典风、极简 ATS 单栏大厂风、学术工程 LaTeX 衬线风、现代双栏侧边栏风、清雅极简青绿风），通过 Playwright Chromium（或系统无头 Edge/Chrome 兜底）导出文字 100% 可复制的矢量 A4 PDF，并立即由 PyMuPDF 自动验页。

## 核心功能模块

- **Git 仓库深读取证**：绑定 GitHub（PAT / `gh` CLI）、Gitee 或本地 Git 目录，经「盘点分档（S/A/skip）→ 按上下文预算读码 → LangGraph 真人 STAR 合成与反 AI 味净化」三段式漏斗入库，全程 SSE 实时推送。
- **个人文件夹多模态识别**：网页批量拖拽上传或本地路径直扫，按 SHA256 增量去重；自动分流文本/扫描 PDF、DOCX、Markdown 及 5 类图片（1 寸证件照自动居中裁剪、获奖证书、成绩单、项目截图），跨源冲突自动入队人工合并。
- **三栏可视化编辑器 & 两级智能一页**：`297mm` A4 分页红线预警、饱满度实时测算、L1 样式无损收敛（字号 `≥ 8.2pt`）、L2 孤字压行 Diff 一键采纳、行内润色/压缩/换动词与 AI 助手流式对话。
- **求职工具箱**：JD 四维 ATS 匹配评分与缺失关键词定位、事实库 Top-3 项目排序推荐、一键派生 1 页/2 页岗位定制版、80–160 字 Boss/微信 HR 开场白、以及结合源码证据生成的每项目 3 道面试深挖防坑题库。
- **开放智能体协议（`repocv-mcp`）**：内置基于 FastMCP 的标准 MCP 服务端，可直接接入 Claude Code、Codex、Cursor 或 Antigravity。

## 目录结构

```text
RepoCV/
├── shared/templates/     # 前后端共享的 SSOT 模板 manifest 与纯 CSS
├── backend/              # FastAPI + SQLAlchemy 2.0 (SQLite WAL) + LangGraph + FastMCP
│   └── app/mcp_server/   # repocv-mcp 服务端（6 Tools + 3 Resources）
├── frontend/             # React 19 + TypeScript (Strict) + Vite + Tailwind + Zustand + dnd-kit
├── scripts/              # 一键启动与 PDF 独立验页脚本
└── data/                 # 本地 SQLite 数据库、裁剪证件照与导出文件（默认忽略）
```

## 快速启动

> 第一次使用 Markdown 写简历？可先查看 [Markdown 简历写作快速入门](docs/markdown-resume-guide.md)，或在工作台顶栏点击 **「MD 教程」** 一键复制/下载标准 `.md` 模板。

### Windows（PowerShell）

```powershell
.\scripts\dev.ps1
```

### WSL / Linux

```bash
chmod +x scripts/dev.sh
./scripts/dev.sh
```

启动后访问：
- 工作台前端：`http://127.0.0.1:5173`
- 后端 API 文档：`http://127.0.0.1:8765/docs`

## 接入 `repocv-mcp`（FastMCP）

在外部智能体（Claude Code / Codex / Cursor / Antigravity）的 MCP 配置中加入：

```json
{
  "mcpServers": {
    "repocv": {
      "command": "D:\\anaconda\\anaconda\\envs\\pytorch\\python.exe",
      "args": ["-u", "-m", "app.mcp_server"],
      "cwd": "D:\\AI\\RepoCV\\backend",
      "env": {
        "PYTHONUTF8": "1"
      }
    }
  }
}
```

也可以以 HTTP 模式独立启动：

```bash
cd backend
python -u -m app.mcp_server --transport streamable-http --port 8766
```

暴露的核心 Tools：`scan_git_repos`、`ingest_local_folder`、`query_fact_vault`、`tailor_resume_for_jd`、`export_resume_pdf`、`lint_resume_quality`。  
暴露的 Resources：`repocv://facts/summary`、`repocv://resumes`、`repocv://templates`。

## 运行测试

### 后端 `pytest`

```bash
cd backend
PYTHONUTF8=1 WSLENV=PYTHONUTF8 timeout 180 /mnt/d/anaconda/anaconda/envs/pytorch/python.exe -u -m pytest -v < /dev/null
```

### 前端类型检查、单测与构建

```bash
cd frontend
export PATH="$HOME/.local/node-v22/bin:$PATH"
npx tsc --noEmit && npx vitest run && npm run build
```

### 独立 PDF 验页工具

```bash
python3 scripts/verify_pdf.py <输出.pdf> --expected-pages 1
```
