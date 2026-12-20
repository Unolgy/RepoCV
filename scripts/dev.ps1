# RepoCV（码历）Windows 一键启动脚本
# 复用本机 Conda pytorch 环境启动 FastAPI 后端，并启动 Vite 前端开发服务。

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$PythonExe = "D:\anaconda\anaconda\envs\pytorch\python.exe"
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"

if (-not (Test-Path $PythonExe)) {
    throw "未找到 Conda pytorch Python: $PythonExe"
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
