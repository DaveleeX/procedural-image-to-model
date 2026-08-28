@echo off
setlocal
echo.
echo Installing Python 3.12 with winget...
echo After it finishes, close this window and double-click serve.bat again.
echo.

where winget >nul 2>&1
if errorlevel 1 (
  echo 本机没有 winget。将打开 Python 官网，请下载 Windows 64-bit 安装包。
  echo 安装时务必勾选: Add python.exe to PATH
  start https://www.python.org/downloads/windows/
  pause
  exit /b 1
)

winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
  echo winget 安装失败。将打开 Python 官网。
  echo 安装时务必勾选: Add python.exe to PATH
  start https://www.python.org/downloads/windows/
  pause
  exit /b 1
)

echo.
echo Python 已安装。请关掉所有 CMD 窗口，再双击 serve.bat。
pause
