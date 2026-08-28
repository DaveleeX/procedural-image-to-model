@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

if not exist "%~dp0serve.py" (
  echo [ERROR] 没有 serve.py，项目文件不完整。
  echo 请用浏览器下载 zip 再解压，或重新 git clone。
  echo.
  pause
  exit /b 1
)

set "PYEXE="

where py >nul 2>&1
if %ERRORLEVEL%==0 (
  py -3 -c "import sys; raise SystemExit(0 if sys.version_info>=(3,8) else 1)" >nul 2>&1
  if not errorlevel 1 (
    echo Using: py -3
    py -3 serve.py %*
    goto :AFTER
  )
)

call :TRY "python"
if defined PYEXE goto :RUN
call :TRY "python3"
if defined PYEXE goto :RUN

for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do (
  call :TRY "%%~D\python.exe"
  if not "!PYEXE!"=="" goto :RUN
)
for /d %%D in ("%ProgramFiles%\Python3*") do (
  call :TRY "%%~D\python.exe"
  if not "!PYEXE!"=="" goto :RUN
)
for /d %%D in ("%ProgramFiles(x86)%\Python3*") do (
  call :TRY "%%~D\python.exe"
  if not "!PYEXE!"=="" goto :RUN
)

echo.
echo [ERROR] 本机没有可用的 Python 3。
echo 现在的 "python" 多半是微软商店占位符，不能跑这个网页。
echo.
echo 请先安装 Python，装完后重新双击 serve.bat：
echo.
echo   方法 A  双击同目录的 install-python-windows.cmd（用 winget 自动安装）
echo   方法 B  打开 https://www.python.org/downloads/windows/
echo          下载 "Windows installer (64-bit)"，安装时务必勾选
echo          Add python.exe to PATH，然后点 Install Now。
echo.
echo 可选：Windows 设置 - 应用 - 高级应用设置 - 应用执行别名
echo       把 python.exe / python3.exe 关掉，避免占位符抢命令。
echo.
pause
exit /b 1

:RUN
echo Using: %PYEXE%
"%PYEXE%" serve.py %*
goto :AFTER

:AFTER
set "ERR=%ERRORLEVEL%"
echo.
if not "%ERR%"=="0" pause
exit /b %ERR%

:TRY
set "CAND=%~1"
if not exist "%CAND%" (
  where %CAND% >nul 2>&1 || exit /b 0
)
for /f "delims=" %%P in ('where %CAND% 2^>nul') do (
  echo %%P | find /I "\WindowsApps\" >nul
  if errorlevel 1 (
    "%%P" -c "import sys; raise SystemExit(0 if sys.version_info>=(3,8) else 1)" >nul 2>&1
    if not errorlevel 1 (
      set "PYEXE=%%P"
      exit /b 0
    )
  )
)
if exist "%CAND%" (
  echo %CAND% | find /I "\WindowsApps\" >nul
  if errorlevel 1 (
    "%CAND%" -c "import sys; raise SystemExit(0 if sys.version_info>=(3,8) else 1)" >nul 2>&1
    if not errorlevel 1 (
      set "PYEXE=%CAND%"
      exit /b 0
    )
  )
)
exit /b 0
