# RepoCV（码历）

用真实代码与个人档案构建高保真简历的本地优先 AI 智能简历工作台。

## 核心架构：三层分离模型

1. **Layer 1：个人事实档案库（Fact Vault）**  
   结构化原子事实卡片统一记录来源类型（`source_type`）、精确引用位置（`source_ref`）、原文摘录、置信度与核验状态（`verified / pending / ignored`），内置跨源字段冲突检测与 Diff 合并队列，杜绝静默覆盖。
2. **Layer 2：一库多版简历管理（Resume Versions）**  
   基于同一份事实库派生多份岗位定制版本（包括一键中英双语版与 JD 定向 1/2 页版），独立控制模块排序、显隐、条目内容、模板与样式参数，配备前端 Undo/Redo 历史栈、服务端持久化快照、跨版本可视化 Diff 同步与 JSON 导入导出备份。
3. **Layer 3：前后端单一真相源（SSOT）A4 渲染引擎**  
   前后端共享 `shared/templates/` 下的纯 CSS 与 `@page { size: A4; margin: 0; }` 契约。内置 **10 套中文 A4 精品模板** 并支持上传简历 PDF/图片 AI 自动识别复刻版式风格；通过**常驻 Playwright Chromium 浏览器池**（或系统无头 Edge/Chrome 兜底）导出文字 100% 可复制的矢量 A4 PDF，并立即由 PyMuPDF 自动验页。

## 核心功能模块

- **Git 仓库深读取证**：绑定 GitHub（PAT / `gh` CLI）、Gitee 或本地 Git 目录，经「盘点分档（S/A/skip）→ 按上下文预算读码 → 真人 STAR 合成与反 AI 味净化」三段式漏斗入库，全程 SSE 实时推送。
- **个人文件夹多模态识别 & 旧简历一键导入**：网页批量拖拽或本地路径直扫，按 SHA256 增量去重；支持一键将旧简历（PDF / DOCX / Markdown / TXT）结构化解析为完整可编辑简历，并支持 1 寸证件照自动居中裁剪、证书与成绩单提取。
- **高效率三栏可视化编辑器**：左/右双栏独立折叠与拖拽调宽、TopBar 分组防溢出、A4 画布**双击原地编辑**、**一键隐私脱敏**视图（分享截图/导出脱敏副本不改原数据）、`297mm` 分页红线预警、L1 样式无损收敛与 L2 孤字压行 Diff 一键采纳。
- **AI 助手与双语改写**：接入 OpenAI 兼容 `stream=True` 实时逐字流式对话、全文上下文 `patch_batch` 修改建议卡片（逐条或一键采纳并支持撤销）、安全 Markdown 渲染（零裸 `**`）、JD 语义改写与一键中英双语简历派生。
- **求职全闭环（JD · 看板 · 模拟面试）**：
  - JD 四维 ATS 匹配评分、跨岗位关键词识别、Top-3 项目排序推荐与 80–160 字 HR 开场白；
  - **投递追踪看板**：看板/列表双视图、6 列状态漏斗、自动计算简历与 JD 匹配分、关联简历版本点击直跳与一键转入模拟面试；
  - **AI 互动模拟面试官**：结合真实简历与已读 Git 仓库证据进行多轮追问（标准 / 大厂深挖），逐轮输出三维度评分（技术深度 / 表达结构 / 证据匹配）、亮点/漏洞、改进示范与终局综合复盘报告。
- **多格式导出中心（支持脱敏导出）**：矢量 A4 PDF（自动验页）、高清 PNG 图片（多页自动竖向拼接或打包 ZIP）、原生可编辑 Word（`.docx`）、标准 Markdown（`.md`）、独立可编辑单文件网页（`.html`）与 JSON 备份。
- **开放智能体协议（`repocv-mcp`）**：内置基于 FastMCP 的标准 MCP 服务端，可直接接入 Claude Code、Codex、Cursor 或 Antigravity。

## 目录结构

```text
RepoCV/
├── shared/templates/     # 前后端共享的 SSOT 10 套模板 manifest 与纯 CSS
├── backend/              # FastAPI + SQLAlchemy 2.0 (SQLite WAL) + Playwright Pool + FastMCP
│   └── app/mcp_server/   # repocv-mcp 服务端（6 Tools + 3 Resources）
├── frontend/             # React 19 + TypeScript (Strict) + Vite + Tailwind + Zustand + dnd-kit
├── scripts/              # 一键启动与 PDF 独立验页脚本
├── Dockerfile            # 多阶段单进程生产镜像（前端构建 + Python + Chromium + CJK 字体）
├── docker-compose.yml    # 一键容器化部署配置
└── data/                 # 本地 SQLite 数据库、裁剪证件照与导出文件（默认忽略）
```

## 快速启动

> 第一次使用 Markdown 写简历？可先查看 [Markdown 简历写作快速入门](docs/markdown-resume-guide.md)，或在工作台顶栏「导入 → MD 写作教程」一键复制/下载标准 `.md` 模板。

### 方式一：本地开发模式

```powershell
# Windows (PowerShell)
.\scripts\dev.ps1
```

```bash
# WSL / Linux
chmod +x scripts/dev.sh
./scripts/dev.sh
```

启动后访问：`http://127.0.0.1:5173`（前端） / `http://127.0.0.1:8765/docs`（API 文档）。

### 方式二：单进程生产模式（FastAPI 同时托管前后端）

先构建前端静态产物 `frontend/dist`，再启动 FastAPI 即可在同一端口访问完整工作台：

```bash
cd frontend && npm run build
cd ../backend && uvicorn app.main:app --host 127.0.0.1 --port 8765
```

浏览器直接打开：`http://127.0.0.1:8765`。

### 方式三：Docker Compose 一键部署

```bash
docker compose up -d --build
```

启动后访问 `http://127.0.0.1:8765`，数据库与附件持久化挂载在 `./data` 目录。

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
