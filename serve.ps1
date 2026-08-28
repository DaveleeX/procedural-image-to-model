# Local static server for Armour Atlas. Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File .\serve.ps1
# Then open http://localhost:8123/demo/tank-atlas/
param(
  [int]$Port = 8123
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$url = "http://localhost:$Port/demo/tank-atlas/"
Write-Host "Serving $PWD"
Write-Host "Open $url"
Write-Host "Do not open index.html via file:// — ES modules will fail."
Write-Host ""

function Start-PythonHttp {
  param([string]$Python, [int]$ListenPort)
  & $Python -m http.server $ListenPort
}

$python = Get-Command python -ErrorAction SilentlyContinue
$pyLauncher = Get-Command py -ErrorAction SilentlyContinue
$npx = Get-Command npx -ErrorAction SilentlyContinue

try {
  Start-Process $url
} catch {
  # Browser launch is optional; the server still starts.
}

if ($python) {
  Start-PythonHttp -Python $python.Source -ListenPort $Port
} elseif ($pyLauncher) {
  Start-PythonHttp -Python $pyLauncher.Source -ListenPort $Port
} elseif ($npx) {
  & $npx.Source --yes serve -l $Port .
} else {
  Write-Host "Need Python 3 or Node.js on PATH."
  Write-Host "Install Python from https://www.python.org/downloads/ and tick 'Add python.exe to PATH',"
  Write-Host "or install Node.js and re-run this script."
  exit 1
}
