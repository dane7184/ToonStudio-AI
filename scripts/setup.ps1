# Installs dependencies and builds the asset bundle. Run from anywhere.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 20 or newer is required: https://nodejs.org" }
$major = [int]((node --version).TrimStart("v").Split(".")[0])
if ($major -lt 20) { throw "Node.js 20 or newer is required (found $(node --version))." }
npm install
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
npm run assets
if ($LASTEXITCODE -ne 0) { throw "asset build failed" }
Write-Host "Setup complete. Start the app with scripts/start.ps1"