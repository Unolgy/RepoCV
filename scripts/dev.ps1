# RepoCV（码历）Windows 一键启动脚本
# 自动探测可用 Python：REPOCV_PYTHON -> 仓库 .venv -> 本机 Conda pytorch -> 系统 python。

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"

$Candidates = @()
if ($env:REPOCV_PYTHON) { $Candidates += $env:REPOCV_PYTHON }
$Candidates += (Join-Path $Root ".venv\Scripts\python.exe")
$Candidates += (Join-Path $BackendDir ".venv\Scripts\python.exe")
$Candidates += "D:\anaconda\anaconda\envs\pytorch\python.exe"

$PythonExe = $null
foreach ($c in $Candidates) {
    if ($c -and (Test-Path $c)) {
        $PythonExe = $c
        break
    }
}
if (-not $PythonExe) {
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $cmd) { $cmd = Get-Command py -ErrorAction SilentlyContinue }
    if ($cmd) { $PythonExe = $cmd.Source }
}
if (-not $PythonExe) {
    throw "未找到可用 Python 3.11+。请设置环境变量 REPOCV_PYTHON，或在仓库根目录创建 .venv 并安装 backend 依赖。"
}

Write-Host "[RepoCV] 使用 Python: $PythonExe" -ForegroundColor DarkGray
& $PythonExe -c "import fastapi, uvicorn, sqlalchemy" 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "当前 Python ($PythonExe) 缺少后端依赖，请先执行：`n  cd backend`n  `"$PythonExe`" -m pip install -e .[dev]"
}

$env:PYTHONUTF8 = "1"
$env:PYTHONUNBUFFERED = "1"

Write-Host "[RepoCV] 启动后端服务 http://127.0.0.1:8765 ..." -ForegroundColor Cyan
$BackendProc = Start-Process -FilePath $PythonExe `
    -ArgumentList "-u", "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8765", "--reload" `
    -WorkingDirectory $BackendDir `
    -PassThru -NoNewWindow

try {
    Write-Host "[RepoCV] 启动前端工作台 http://127.0.0.1:5173 ..." -ForegroundColor Green
    Set-Location $FrontendDir
    npm run dev
}
finally {
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Write-Host "[RepoCV] 正在停止后端服务..." -ForegroundColor Yellow
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
