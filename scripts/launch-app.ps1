# FORMA 3D — True Standalone Windows Desktop App Launcher
# Starts the local FORMA 3D server silently (building dist/ if needed)
# and launches FORMA 3D in a dedicated, isolated, chromeless standalone app window
# (zero tabs, zero address bar, zero sidebar — completely separate from your regular browser!).

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$Port = 3001
$AppUrl = "http://localhost:$Port"
$HealthUrl = "$AppUrl/api/health"

function Test-FormaServer {
  try {
    $resp = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    return ($resp.StatusCode -eq 200)
  } catch {
    return $false
  }
}

# Build frontend bundle if dist/index.html is missing
if (-not (Test-Path (Join-Path $ProjectRoot 'dist\index.html'))) {
  Write-Host 'Building FORMA 3D bundle (first launch)...'
  & npm run build
  if ($LASTEXITCODE -ne 0) {
    Write-Error 'Failed to build FORMA 3D. Run npm install and try again.'
    exit 1
  }
}

# Start FORMA 3D backend + static server silently if not already running
if (-not (Test-FormaServer)) {
  $TsxBin = Join-Path $ProjectRoot 'node_modules\.bin\tsx.cmd'
  if (Test-Path $TsxBin) {
    Start-Process -FilePath $TsxBin `
      -ArgumentList 'server/index.ts' `
      -WorkingDirectory $ProjectRoot `
      -WindowStyle Hidden
  } else {
    Start-Process -FilePath 'cmd.exe' `
      -ArgumentList '/c', 'npm run start' `
      -WorkingDirectory $ProjectRoot `
      -WindowStyle Hidden
  }

  $ready = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-FormaServer) {
      $ready = $true
      break
    }
  }
  if (-not $ready) {
    Write-Error "FORMA 3D server did not start on $AppUrl. Run 'npm run start' in a terminal to check logs."
    exit 1
  }
}

# Locate Chromium/Edge app runtime (note: curly braces required for ProgramFiles(x86) in PowerShell!)
$BrowserCandidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "${env:LOCALAPPDATA}\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles}\BraveSoftware\Brave-Browser\Application\brave.exe",
  "${env:LOCALAPPDATA}\BraveSoftware\Brave-Browser\Application\brave.exe"
)

$BrowserExe = $BrowserCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

# Registry fallback if installed in a custom path
if (-not $BrowserExe) {
  foreach ($exeName in @('msedge.exe', 'chrome.exe', 'brave.exe')) {
    $regPath = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exeName"
    if (Test-Path $regPath) {
      $val = (Get-ItemProperty -Path $regPath -ErrorAction SilentlyContinue).'(default)'
      if ($val -and (Test-Path $val)) {
        $BrowserExe = $val
        break
      }
    }
  }
}

if ($BrowserExe) {
  # Dedicated isolated profile guarantees a TRUE standalone app window
  # (never merges into your open browser tabs, no URL bar, no Edge sidebar, no extensions!)
  $ProfileDir = Join-Path $env:LOCALAPPDATA 'FORMA3D\DesktopProfile'
  if (-not (Test-Path $ProfileDir)) {
    New-Item -ItemType Directory -Path $ProfileDir -Force | Out-Null
  }

  $AppArgs = @(
    "--user-data-dir=$ProfileDir",
    "--app=$AppUrl",
    '--new-window',
    '--window-size=1440,920',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-features=msEdgeSidebarV2,msEdgeMiniMenu,EdgeDiscover',
    '--force-dark-mode'
  )

  Start-Process -FilePath $BrowserExe -ArgumentList $AppArgs
} else {
  Start-Process $AppUrl
}
