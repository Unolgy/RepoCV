# RepoCV（码历）

用真实代码与个人档案构建高保真简历的本地优先 AI 智能简历工作台。

## 核心架构：三层分离模型

1. **Layer 1：个人事实档案库（Fact Vault）**  
   结构化原子事实卡片统一记录来源类型（`source_type`）、精确引用位置（`source_ref`）、原文摘录、置信度与核验状态（`verified / pending / ignored`），内置跨源字段冲突检测与 Diff 合并队列，杜绝静默覆盖。
2. **Layer 2：一库多版简历管理（Resume Versions）**  
   基于同一份事实库派生多份岗位定制版本（包括一键中英双语版与 JD 定向 1/2 页版），独立控制模块排序、显隐、条目内容、模板与样式参数，配备前端 Undo/Redo 历史栈、服务端持久化快照、跨版本可视化 Diff 同步与 JSON 导入导出备份。
3. **Layer 3：前后端单一真相源（SSOT）A4 渲染引擎**  
   前后端共享 `shared/templates/` 下的纯 CSS 与 `@page { size: A4; margin: 0; }` 契约。内置 **10 套中文 A4 精品模板** 与 **4 大解耦版面骨架**（单栏 / 左侧栏 / 顶栏双列 / 左轴线双栏），支持上传简历 PDF/图片 AI 自动识别复刻版式风格并采用 SQLite 持久化缓存识别结果；通过**常驻 Playwright Chromium 浏览器池**（或系统无头 Edge/Chrome 兜底）导出文字 100% 可复制的矢量 A4 PDF，并立即由 PyMuPDF 自动验页。

## 核心功能模块

- **Git 仓库深读取证**：绑定 GitHub（PAT / `gh` CLI）、Gitee 或本地 Git 目录，经「盘点分档（S/A/skip）→ 按上下文预算读码 → 真人 STAR 合成与反 AI 味净化」三段式漏斗入库，全程 SSE 实时推送。
- **个人文件夹多模态识别 & 旧简历一键导入**：网页批量拖拽或本地路径直扫，按 SHA256 增量去重；支持一键将旧简历（PDF / DOCX / Markdown / TXT）结构化解析为完整可编辑简历，并支持 1 寸证件照自动居中裁剪、证书与成绩单提取。
- **高效率三栏可视化编辑器**：左/右双栏独立折叠与拖拽调宽、TopBar 分组防溢出、A4 画布**双击原地编辑**、顶部个人信息块**水平拖拽自定义宽度**（高度固定不拉伸，支持与 2/3 列网格及紧凑行排自由切换）、多级要点缩进（1–3 级）与 **12 种可切换项目符号**、**一键隐私脱敏**视图（分享截图/导出脱敏副本不改原数据）、`297mm` 分页红线预警、L1 样式无损收敛与 L2 孤字压行 Diff 一键采纳。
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
│   └── app/mcp_server/   # repocv-mcp 服务端（8 Tools + 4 Resources）
├── frontend/             # React 19 + TypeScript (Strict) + Vite + Tailwind + Zustand + dnd-kit
├── extension/            # Chrome MV3 扩展（Boss 直聘岗位筛选、纯 AI 话术与 HR 回复助手）
├── scripts/              # 一键启动脚本（自动探测可用 Python 环境）
├── .github/workflows/    # CI 工作流（backend / frontend / extension）
├── Dockerfile            # 多阶段单进程生产镜像（前端构建 + Python + Chromium + CJK 字体）
├── docker-compose.yml    # 一键容器化部署配置（默认仅绑定 127.0.0.1）
└── data/                 # 本地 SQLite 数据库、裁剪证件照与导出文件（默认忽略）
```

## 快速启动

> 第一次使用 Markdown 写简历？可先查看 [Markdown 简历写作快速入门](docs/markdown-resume-guide.md)，或在工作台顶栏「导入 → MD 写作教程」一键复制/下载标准 `.md` 模板。

### 方式一：本地开发模式

脚本按 `REPOCV_PYTHON` → 仓库 `.venv` → `backend/.venv` → 已知 Conda 环境 → 系统 `python3/python` 顺序自动探测，并校验后端依赖：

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

启动后访问 `http://127.0.0.1:8765`，数据库与附件持久化挂载在 `./data` 目录。默认仅绑定 `127.0.0.1:8765`；如需局域网/反代访问或限制本地目录直扫范围，可配置以下环境变量：

- `REPOCV_ACCESS_TOKEN`：可选。设置后，`/api/v1/*`（健康检查与扩展配对接口 `/api/v1/pilot/*` 除外）需携带 `Authorization: Bearer <token>` 或 `X-RepoCV-Access-Token` 请求头。
- `REPOCV_ALLOWED_SCAN_ROOTS`：可选。以逗号或分号分隔的允许直扫目录白名单，未匹配路径会返回 HTTP `403`。

## 数据备份、诊断与重置

在工作台「设置 → 数据管理与系统诊断」中提供：

- 查看 SQLite 主库与 WAL 文件大小、简历/事实条数、访问令牌状态及最近一次模型调用错误详情；
- 一键导出全库备份压缩包（含 `repocv.db` 与 `vault_files/`，自动排除 `.secret_key` 与临时导出目录）；
- 二次确认清空演示数据并初始化一份空白主简历（保留当前模型与服务配置）。

## Boss 自动求职 Chrome 扩展（MV3）

1. 构建扩展：

   ```bash
   cd extension && npm ci && npm run build
   ```

2. 打开 Chrome 访问 `chrome://extensions`，开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择 `RepoCV/extension/dist`。
3. 回到 RepoCV 工作台，打开「求职工具 → Boss 自动求职控制台 → 求职设置」，点击「一键配对 Chrome 扩展」即可完成本地后端地址、工作台地址与配对凭证的自动同步。
4. 在 Boss 直聘页面打开右侧浮层，支持一键检查当前页面关键 DOM 选择器健康状态、筛选岗位打分、跨页预填纯 AI 开场白与 HR 回复建议。

> 所有开场白、项目讲解话术与 HR 回复均由已配置的文本大模型实时读取个人简历与证据生成；扩展默认不绕过平台安全校验，遇到验证码或登录态失效会自动停机提示。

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

暴露的核心 Tools：`scan_git_repos`、`ingest_local_folder`、`query_fact_vault`、`tailor_resume_for_jd`、`export_resume_pdf`、`lint_resume_quality`、`list_job_applications`、`record_job_application`。  
暴露的 Resources：`repocv://facts/summary`、`repocv://resumes`、`repocv://templates`、`repocv://applications/summary`。
