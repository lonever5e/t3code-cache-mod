<#
.SYNOPSIS
  One-command installer & updater for T3 Code Context Cache Advisor Mod + session-handoff skill on Windows.
  Pulls latest git changes, syncs the cross-provider skill, downloads & SHA-256-verifies the latest
  pre-built frontend-dist from GitHub Releases, and swaps it in place (no Node.js or gh CLI needed).
#>
[CmdletBinding()]
param(
  [string]$Repo = "lonever5e/t3code-cache-mod",
  [string]$Tag = "",
  [switch]$Force,
  [switch]$NoPull,
  [switch]$NoProfile
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$rootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$frontendDir = Join-Path $rootDir "frontend-dist"
$versionFile = Join-Path $rootDir ".installed-version"
$tmpDir = Join-Path $rootDir ".tmp-update"

Write-Host ""
Write-Host "=== T3 Code Cache Advisor Mod Updater ===" -ForegroundColor Cyan

# 1. Pull latest scripts, docs, and session-handoff skill from git
if (-not $NoPull -and (Test-Path (Join-Path $rootDir ".git")) -and (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Host "[1/5] Pulling latest repo updates..." -ForegroundColor Cyan
  Push-Location $rootDir
  try {
    git pull --ff-only
    if ($LASTEXITCODE -ne 0) {
      Write-Host "[WARN] git pull returned exit code $LASTEXITCODE; continuing with local files." -ForegroundColor Yellow
    }
  } finally {
    Pop-Location
  }
} else {
  Write-Host "[1/5] Skipping git pull." -ForegroundColor DarkGray
}

# 2. Sync cross-provider session-handoff skill
$skillInstaller = Join-Path $rootDir "session-handoff\install-skill.ps1"
if (Test-Path $skillInstaller) {
  Write-Host "[2/5] Syncing session-handoff skill (Claude, Codex, Antigravity)..." -ForegroundColor Cyan
  & $skillInstaller
} else {
  Write-Host "[WARN] Missing $skillInstaller" -ForegroundColor Yellow
}

# 3. Query GitHub Releases for latest (or pinned) release metadata
Write-Host "[3/5] Checking GitHub Releases ($Repo)..." -ForegroundColor Cyan
$headers = @{ "User-Agent" = "t3code-cache-mod-updater" }
if (-not [string]::IsNullOrWhiteSpace($env:GITHUB_TOKEN)) {
  $headers["Authorization"] = "Bearer $($env:GITHUB_TOKEN)"
}

$apiUrl = if ([string]::IsNullOrWhiteSpace($Tag)) {
  "https://api.github.com/repos/$Repo/releases/latest"
} else {
  "https://api.github.com/repos/$Repo/releases/tags/$Tag"
}

$release = Invoke-RestMethod -Uri $apiUrl -Headers $headers -Method Get
$releaseTag = [string]$release.tag_name
$zipAsset = $release.assets | Where-Object { $_.name -eq "frontend-dist.zip" } | Select-Object -First 1
$manifestAsset = $release.assets | Where-Object { $_.name -eq "manifest.json" } | Select-Object -First 1

if (-not $zipAsset) {
  throw "Release '$releaseTag' does not contain a 'frontend-dist.zip' asset."
}

$manifest = $null
if ($manifestAsset) {
  $manifest = Invoke-RestMethod -Uri $manifestAsset.browser_download_url -Headers $headers -Method Get
}

# Check installed T3 Code Desktop version against baseT3Version if known
$candidateExes = @(
  (Join-Path $env:LOCALAPPDATA "Programs\T3 Code (Beta)\T3 Code (Beta).exe"),
  (Join-Path $env:LOCALAPPDATA "Programs\T3 Code\T3 Code.exe")
)
$foundExe = $candidateExes | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($foundExe) {
  $verStr = (Get-Item $foundExe).VersionInfo.ProductVersion
  $cleanVer = ($verStr -split '[-+]')[0]
  Write-Host "      T3 Code Desktop detected: v$cleanVer"
  if ($manifest -and $manifest.baseT3Version) {
    try {
      if ([version]$cleanVer -lt [version]$manifest.baseT3Version) {
        Write-Host "[WARN] This mod build targets T3 Code v$($manifest.baseT3Version), but v$cleanVer is installed." -ForegroundColor Yellow
        Write-Host "       Update T3 Code Desktop: https://github.com/pingdotgg/t3code/releases/tag/v$($manifest.baseT3Version)" -ForegroundColor Yellow
      }
    } catch {}
  }
}

# 4. Download & swap frontend-dist if version changed (or -Force)
$installedTag = if (Test-Path $versionFile) { (Get-Content $versionFile -Raw).Trim() } else { "" }
$hasFrontend = Test-Path (Join-Path $frontendDir "index.html")
$updatedBundle = $false

if (-not $Force -and $hasFrontend -and $installedTag -eq $releaseTag) {
  Write-Host "[4/5] Frontend bundle is already up to date ($releaseTag)." -ForegroundColor Green
} else {
  Write-Host "[4/5] Downloading frontend-dist.zip ($releaseTag)..." -ForegroundColor Cyan
  if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
  New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

  $zipPath = Join-Path $tmpDir "frontend-dist.zip"
  $extractDir = Join-Path $tmpDir "extracted"
  $backupDir = Join-Path $tmpDir "backup-old"

  try {
    Invoke-WebRequest -Uri $zipAsset.browser_download_url -Headers $headers -OutFile $zipPath -UseBasicParsing

    if ($manifest -and $manifest.sha256) {
      $actualHash = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
      $expectedHash = ([string]$manifest.sha256).ToLowerInvariant()
      if ($actualHash -ne $expectedHash) {
        throw "SHA-256 mismatch! Expected $expectedHash, got $actualHash."
      }
      Write-Host "      SHA-256 verified ($($actualHash.Substring(0, 12))...)" -ForegroundColor Green
    }

    Write-Host "      Extracting bundle..."
    Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force

    # Support either root index.html or frontend-dist/index.html inside the zip
    $stagedFrontend = if (Test-Path (Join-Path $extractDir "index.html")) {
      $extractDir
    } elseif (Test-Path (Join-Path $extractDir "frontend-dist\index.html")) {
      Join-Path $extractDir "frontend-dist"
    } else {
      throw "Downloaded zip does not contain index.html."
    }

    if (Test-Path $frontendDir) {
      Move-Item -Path $frontendDir -Destination $backupDir -Force
    }
    try {
      Move-Item -Path $stagedFrontend -Destination $frontendDir -Force
    } catch {
      if ((Test-Path $backupDir) -and -not (Test-Path $frontendDir)) {
        Move-Item -Path $backupDir -Destination $frontendDir -Force
      }
      throw
    }

    Set-Content -Path $versionFile -Value $releaseTag -NoNewline -Encoding UTF8
    $updatedBundle = $true
    Write-Host "[OK] Installed frontend-dist ($releaseTag)" -ForegroundColor Green
  } finally {
    if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue }
  }
}

# 5. Register `t3mod-update` command in PowerShell profile (idempotent)
if (-not $NoProfile) {
  Write-Host "[5/5] Ensuring 't3mod-update' shortcut in PowerShell profile..." -ForegroundColor Cyan
  $profilePath = $PROFILE.CurrentUserAllHosts
  if ([string]::IsNullOrWhiteSpace($profilePath)) { $profilePath = $PROFILE }
  $profileDir = Split-Path -Parent $profilePath
  if (-not (Test-Path $profileDir)) { New-Item -ItemType Directory -Force -Path $profileDir | Out-Null }
  if (-not (Test-Path $profilePath)) { New-Item -ItemType File -Force -Path $profilePath | Out-Null }

  $scriptPath = Join-Path $rootDir "update.ps1"
  $beginMarker = "# BEGIN T3CODE-CACHE-MOD"
  $endMarker = "# END T3CODE-CACHE-MOD"
  $block = @"
$beginMarker
function t3mod-update {
  powershell -ExecutionPolicy Bypass -File "$scriptPath" @args
}
$endMarker
"@
  $existing = Get-Content -Path $profilePath -Raw -ErrorAction SilentlyContinue
  if ($null -eq $existing) { $existing = "" }
  $pattern = "(?s)$([regex]::Escape($beginMarker)).*?$([regex]::Escape($endMarker))"
  if ($existing -match $pattern) {
    $updatedProfile = [regex]::Replace($existing, $pattern, $block)
  } else {
    $sep = if ($existing.Length -gt 0 -and -not $existing.EndsWith("`n")) { "`r`n`r`n" } elseif ($existing.Length -gt 0) { "`r`n" } else { "" }
    $updatedProfile = $existing + $sep + $block + "`r`n"
  }
  Set-Content -Path $profilePath -Value $updatedProfile -Encoding UTF8
  Write-Host "      Command 't3mod-update' ready (open a new terminal or reload profile to use it anywhere)."
} else {
  Write-Host "[5/5] Skipping PowerShell profile registration." -ForegroundColor DarkGray
}

# Check if T3 Code already points to this exact frontend-dist directory (read-only)
$settingsPath = Join-Path $env:USERPROFILE ".t3\userdata\desktop-settings.json"
$alreadyPointedHere = $false
if (Test-Path $settingsPath) {
  try {
    $settings = Get-Content $settingsPath -Raw | ConvertFrom-Json
    $configuredDir = [string]$settings.customFrontend.directory
    if (-not [string]::IsNullOrWhiteSpace($configuredDir)) {
      $normA = [System.IO.Path]::GetFullPath($configuredDir).TrimEnd('\', '/')
      $normB = [System.IO.Path]::GetFullPath($frontendDir).TrimEnd('\', '/')
      if ($normA.Equals($normB, [System.StringComparison]::OrdinalIgnoreCase)) {
        $alreadyPointedHere = $true
      }
    }
  } catch {}
}

Write-Host ""
if ($alreadyPointedHere) {
  Write-Host "[DONE] T3 Code is already pointed at this folder ($releaseTag)." -ForegroundColor Green
  if ($updatedBundle) {
    Write-Host "       Just press Ctrl+R (or Alt -> View -> Reload) in T3 Code to load the update!" -ForegroundColor Green
  } else {
    Write-Host "       Everything is up to date." -ForegroundColor Green
  }
} else {
  try { Set-Clipboard -Value $frontendDir } catch {}
  Write-Host "[DONE] Mod ready at: $frontendDir (copied to clipboard)" -ForegroundColor Green
  Write-Host "       One-time setup in T3 Code Desktop (v0.1.16+):"
  Write-Host "         1. Tap Alt -> View -> Use Custom Frontend..."
  Write-Host "         2. Press Ctrl+V"
  Write-Host "         3. Click 'Trust and Use'"
  Write-Host "       After this one-time step, future updates only need 't3mod-update' + Ctrl+R!"
}
Write-Host ""
