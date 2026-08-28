@echo off
setlocal
cd /d "%~dp0"

where python >nul 2>&1
if %ERRORLEVEL%==0 (
  python serve.py %*
  exit /b %ERRORLEVEL%
)
where py >nul 2>&1
if %ERRORLEVEL%==0 (
  py -3 serve.py %*
  exit /b %ERRORLEVEL%
)
where python3 >nul 2>&1
if %ERRORLEVEL%==0 (
  python3 serve.py %*
  exit /b %ERRORLEVEL%
)

echo Need Python 3 on PATH.
echo Install from https://www.python.org/downloads/ and tick "Add python.exe to PATH",
echo then run serve.bat again.
exit /b 1
