param(
    [string]$PythonExe = "D:\anaconda\anaconda\envs\pytorch\python.exe",
    [string]$VcVars64 = "D:\visualstudio\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat",
    [switch]$SkipFrontend,
    [switch]$SkipSidecar
)

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$FrontendDir = Join-Path $Root "frontend"
$BackendDir = Join-Path $Root "backend"
$DesktopDir = Join-Path $Root "desktop"
$ResourceBackend = Join-Path $DesktopDir "src-tauri\resources\backend"

Write-Host "==> RepoCV 桌面安装包一键构建 (Tauri 2 + PyInstaller Sidecar)" -ForegroundColor Cyan

if (-not $SkipFrontend) {
    Write-Host "[1/4] 构建前端静态产物 frontend/dist ..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
    } finally {
        Pop-Location
    }
}

if (-not $SkipSidecar) {
    Write-Host "[2/4] 使用 PyInstaller 构建无黑框后端 Sidecar ..." -ForegroundColor Yellow
    if (Test-Path $ResourceBackend) {
        Remove-Item -Recurse -Force $ResourceBackend
    }
    Push-Location $BackendDir
    try {
        & $PythonExe -u -m PyInstaller --noconfirm --clean repocv-backend.spec
        if ($LASTEXITCODE -ne 0) { throw "PyInstaller 打包失败" }
    } finally {
        Pop-Location
    }
    New-Item -ItemType Directory -Force -Path $ResourceBackend | Out-Null
    Copy-Item -Recurse -Force (Join-Path $BackendDir "dist\repocv-backend\*") $ResourceBackend
}

Write-Host "[3/4] 检查桌面图标与 Tauri CLI 依赖 ..." -ForegroundColor Yellow
if (-not (Test-Path (Join-Path $DesktopDir "src-tauri\icons\icon.ico"))) {
    & $PythonExe -u (Join-Path $Root "scripts\generate_icons.py")
}
if (-not (Test-Path (Join-Path $DesktopDir "node_modules\@tauri-apps\cli"))) {
    Push-Location $DesktopDir
    try {
        npm install
        if ($LASTEXITCODE -ne 0) { throw "desktop npm install 失败" }
    } finally {
        Pop-Location
    }
}

Write-Host "[4/4] 编译 Tauri 2 桌面应用并生成 NSIS 安装包 ..." -ForegroundColor Yellow
$CargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$BuildCmd = "set ""PATH=$CargoBin;%PATH%"" && call ""$VcVars64"" && cd /d ""$DesktopDir"" && npx tauri build --bundles nsis"
cmd /c $BuildCmd
if ($LASTEXITCODE -ne 0) { throw "Tauri 构建失败" }

Write-Host "`n==> 构建完成！产物列表：" -ForegroundColor Green
Get-ChildItem (Join-Path $DesktopDir "src-tauri\target\release\repocv-desktop.exe") -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Host ("  主程序: {0} ({1:N2} MB)" -f $_.FullName, ($_.Length / 1MB)) }
Get-ChildItem (Join-Path $DesktopDir "src-tauri\target\release\bundle\nsis\*.exe") -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Host ("  安装包: {0} ({1:N2} MB)" -f $_.FullName, ($_.Length / 1MB)) }
