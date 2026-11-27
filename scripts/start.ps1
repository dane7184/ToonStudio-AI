# Starts the local API (127.0.0.1:8000) and the editor (http://localhost:3000). Ctrl+C stops both.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Test-Path "node_modules") -or -not (Test-Path ".venv\Scripts\python.exe")) { & (Join-Path $PSScriptRoot "setup.ps1") }

$port = 8000
if (Test-Path ".env") { $m = Select-String -Path ".env" -Pattern "^\s*API_PORT\s*=\s*(\d+)" | Select-Object -First 1; if ($m) { $port = [int]$m.Matches[0].Groups[1].Value } }
$api = Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList @("-m", "uvicorn", "app.main:create_app", "--factory", "--app-dir", "apps/api", "--host", "127.0.0.1", "--port", "$port") -NoNewWindow -PassThru
try {
  Write-Host "ToonStudio AI: http://localhost:3000   (API: http://127.0.0.1:$port, Ctrl+C to stop)"
  $env:NEXT_PUBLIC_API_URL = "http://127.0.0.1:$port"
  npm run dev
} finally {
  if ($api -and -not $api.HasExited) { Stop-Process -Id $api.Id -Force -ErrorAction SilentlyContinue }
}