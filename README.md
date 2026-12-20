# RepoCV（码历）

用真实代码与个人档案构建高保真简历的本地优先智能工作台。

## 核心架构：三层分离模型

1. **Layer 1：个人事实档案库（Fact Vault）**  
   结构化原子事实卡片统一记录来源类型（`source_type`）、精确引用位置（`source_ref`）、原文摘录、置信度与核验状态（`verified / pending / ignored`），内置跨源字段冲突检测与 Diff 合并队列，杜绝静默覆盖。
2. **Layer 2：一库多版简历管理（Resume Versions）**  
   基于同一份事实库派生多份岗位定制版本，独立控制模块排序、显隐、条目内容、模板与样式参数，配备前端 Undo/Redo 历史栈、服务端持久化快照与 JSON 导入导出备份。
3. **Layer 3：前后端单一真相源（SSOT）A4 渲染引擎**  
   前后端共享 `shared/templates/` 下的纯 CSS 与 `@page { size: A4; margin: 0; }` 契约。内置 5 套中文 A4 精品模板（商务蓝通栏经典风、极简 ATS 单栏大厂风、学术工程 LaTeX 衬线风、现代双栏侧边栏风、清雅极简青绿风），通过 Playwright Chromium（或系统无头 Edge/Chrome 兜底）导出文字 100% 可复制的矢量 A4 PDF，并立即由 PyMuPDF 自动验页。

## 目录结构

```text
RepoCV/
├── shared/templates/     # 前后端共享的 SSOT 模板 manifest 与纯 CSS
├── backend/              # FastAPI + SQLAlchemy 2.0 (SQLite WAL) + PyMuPDF + Playwright
├── frontend/             # React 19 + TypeScript (Strict) + Vite + Tailwind + Zustand + dnd-kit
├── scripts/              # 一键启动与 PDF 独立验页脚本
└── data/                 # 本地 SQLite 数据库、裁剪证件照与导出文件（默认忽略）
```

## 快速启动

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
