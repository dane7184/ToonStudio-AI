# Starts ToonStudio AI on http://localhost:3000 (bound to localhost only).
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Test-Path "node_modules")) { & (Join-Path $PSScriptRoot "setup.ps1") }
Write-Host "ToonStudio AI: http://localhost:3000  (Ctrl+C to stop)"
npm run dev