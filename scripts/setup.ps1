# Installs everything ToonStudio AI needs on Windows. Safe to run again: finished steps are skipped.
#   - Node packages and the asset bundle
#   - Python virtual environment (.venv) with the API dependencies
#   - Rhubarb Lip Sync and two English Piper voices into data/
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
Set-Location (Join-Path $PSScriptRoot "..")

function Require($command, $hint) { if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "$command was not found. $hint" } }
Require node "Install Node.js 20 or newer from https://nodejs.org"
Require python "Install Python 3.10 or newer from https://www.python.org"
if ([int]((node --version).TrimStart("v").Split(".")[0]) -lt 20) { throw "Node.js 20 or newer is required (found $(node --version))." }

Write-Host "[1/6] Node packages"
npm install
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
npm run assets
if ($LASTEXITCODE -ne 0) { throw "asset build failed" }

Write-Host "[2/6] Python environment (.venv)"
if (-not (Test-Path ".venv\Scripts\python.exe")) { python -m venv .venv }
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install --quiet --upgrade pip
& $py -m pip install --quiet -r apps/api/requirements.txt -c apps/api/constraints.txt
if ($LASTEXITCODE -ne 0) { throw "pip install failed" }

Write-Host "[3/6] Rhubarb Lip Sync"
if (-not (Test-Path "data\tools\rhubarb\rhubarb.exe")) {
  New-Item -ItemType Directory -Force "data\tools" | Out-Null
  $version = "1.14.0"
  $zip = "data\tools\rhubarb.zip"
  Invoke-WebRequest -UseBasicParsing "https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v$version/Rhubarb-Lip-Sync-$version-Windows.zip" -OutFile $zip
  Expand-Archive $zip -DestinationPath "data\tools" -Force
  Remove-Item $zip
  if (Test-Path "data\tools\rhubarb") { Remove-Item -Recurse -Force "data\tools\rhubarb" }
  Rename-Item "data\tools\Rhubarb-Lip-Sync-$version-Windows" "rhubarb"
} else { Write-Host "      already installed" }

Write-Host "[4/6] Piper voices (about 60 MB each)"
New-Item -ItemType Directory -Force "data\models\voices" | Out-Null
$voices = @("en_US-amy-medium", "en_US-ryan-medium") | Where-Object { -not (Test-Path "data\models\voices\$_.onnx") }
if ($voices) { & $py -m piper.download_voices @voices --data-dir "data\models\voices" } else { Write-Host "      already installed" }

Write-Host "[5/6] FFmpeg"
if (Get-Command ffmpeg -ErrorAction SilentlyContinue) { Write-Host "      found: $((Get-Command ffmpeg).Source)" }
else { Write-Warning "FFmpeg was not found. Install it with:  winget install Gyan.FFmpeg   (needed for MP3 / recorded audio and for the sound of exported videos)" }

Write-Host "[6/6] Headless browser for video export (about 130 MB)"
node scripts/ensure-browser.mjs
if ($LASTEXITCODE -ne 0) { Write-Warning "The headless browser could not be downloaded now. It is downloaded on the first export instead." }

if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env" }
Write-Host ""
Write-Host "Setup complete. Start the app with scripts\start.ps1"