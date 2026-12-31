<#
Starts Woodhelper on this computer and opens it in the browser.

  .\start.ps1          install if needed, then run the app (Ctrl+C stops it)
  .\start.ps1 -Check   install if needed, then run every test and the build

If Windows blocks scripts, use:
  powershell -ExecutionPolicy Bypass -File .\start.ps1
#>
param([switch]$Check, [int]$Port = 5173)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Invoke-Step([string]$Name, [string[]]$Arguments) {
    Write-Host "`n== $Name ==" -ForegroundColor Cyan
    & npm.cmd @Arguments
    if ($LASTEXITCODE -ne 0) {
        Write-Host "$Name failed." -ForegroundColor Red
        exit 1
    }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again.' -ForegroundColor Red
    exit 1
}

# Install the first time, and again whenever the package list has changed.
$installed = 'node_modules\.package-lock.json'
if (-not (Test-Path $installed) -or (Get-Item 'package-lock.json').LastWriteTime -gt (Get-Item $installed).LastWriteTime) {
    Invoke-Step 'Installing packages' @('install')
    # npm leaves this file alone when nothing changed, so note that it was checked.
    if (Test-Path $installed) { (Get-Item $installed).LastWriteTime = Get-Date }
}

if ($Check) {
    Invoke-Step 'Unit tests' @('test')
    # The browser tests make the production build themselves.
    Invoke-Step 'Build and browser tests' @('run', 'test:e2e')
    Write-Host "`nEverything passed." -ForegroundColor Green
    exit 0
}

# Vite allows one server per project, so reuse one that is already running.
$url = "http://localhost:$Port/"
$running = $false
try { $running = (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2).Content -match '<title>Woodhelper' } catch { }
if ($running) {
    Write-Host "Woodhelper is already running at $url" -ForegroundColor Green
    Start-Process $url
    exit 0
}

& node 'node_modules\vite\bin\vite.js' --port $Port --open
exit $LASTEXITCODE
