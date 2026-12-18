<#
.SYNOPSIS
  Maintainer 1-command publisher: verifies & builds the T3 Code Custom Frontend mod,
  syncs mod-src/ & patch into this repo, updates local frontend-dist, commits & pushes to GitHub,
  and publishes a GitHub Release with frontend-dist.zip + SHA-256 manifest.json.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$Tag,
  [string]$BaseT3Version = "0.1.16",
  [string]$ModCheckoutPath = "",
  [string]$Notes = "",
  [switch]$SkipBuild,
  [switch]$SkipChecks
)

$ErrorActionPreference = "Stop"

$distRepoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($ModCheckoutPath)) {
  if (-not [string]::IsNullOrWhiteSpace($env:T3CODE_MOD_CHECKOUT)) {
    $ModCheckoutPath = $env:T3CODE_MOD_CHECKOUT
  } else {
    throw "Pass -ModCheckoutPath <path-to-pingdotgg-t3code-mod-checkout> or set `$env:T3CODE_MOD_CHECKOUT."
  }
}

if (-not (Test-Path (Join-Path $ModCheckoutPath "apps\web\package.json"))) {
  throw "Invalid -ModCheckoutPath: $ModCheckoutPath"
}

$vpEnv = Join-Path $env:APPDATA "vite-plus\env.ps1"
if (Test-Path $vpEnv) { . $vpEnv }

Push-Location $ModCheckoutPath
try {
  if (-not $SkipChecks) {
    Write-Host "=== [1/5] Running unit tests & typecheck ===" -ForegroundColor Cyan
    vp env exec --node 26.14.0 vp exec effect-tsgo tsc -p apps/web/tsconfig.json --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript typecheck failed." }
    Push-Location "apps\web"
    try {
      vp env exec --node 26.14.0 vp test run src/components/chat/PromptCacheAdvisor.logic.test.ts --project unit
      if ($LASTEXITCODE -ne 0) { throw "Unit tests failed." }
    } finally {
      Pop-Location
    }
  }

  if (-not $SkipBuild) {
    Write-Host "=== [2/5] Building apps/web/dist ===" -ForegroundColor Cyan
    Push-Location "apps\web"
    try {
      vp env exec --node 26.14.0 vp build
      if ($LASTEXITCODE -ne 0) { throw "vp build failed." }
    } finally {
      Pop-Location
    }
  }

  $modCommit = (git rev-parse --short HEAD).Trim()
  $baseTag = "v$BaseT3Version"

  Write-Host "=== [3/5] Exporting mod-src/ and upstream diff patch ===" -ForegroundColor Cyan
  $modSrcDir = Join-Path $distRepoDir "mod-src"
  New-Item -ItemType Directory -Force -Path $modSrcDir | Out-Null
  foreach ($rel in @(
    "apps\web\src\components\chat\PromptCacheAdvisor.logic.ts",
    "apps\web\src\components\chat\PromptCacheAdvisor.tsx",
    "apps\web\src\components\chat\PromptCacheAdvisor.logic.test.ts"
  )) {
    Copy-Item -Force (Join-Path $ModCheckoutPath $rel) (Join-Path $modSrcDir (Split-Path -Leaf $rel))
  }
  $patchPath = Join-Path $modSrcDir "t3code-$baseTag.patch"
  git diff $baseTag --output="$patchPath" -- apps/web/ packages/
} finally {
  Pop-Location
}

Write-Host "=== [4/5] Packaging sourcemap-free frontend-dist.zip & manifest.json ===" -ForegroundColor Cyan
$srcDist = Join-Path $ModCheckoutPath "apps\web\dist"
$localFrontend = Join-Path $distRepoDir "frontend-dist"
$releaseDir = Join-Path $distRepoDir "dist-release"
if (Test-Path $releaseDir) { Remove-Item -Recurse -Force $releaseDir }
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

$zipPath = Join-Path $releaseDir "frontend-dist.zip"
$manifestPath = Join-Path $releaseDir "manifest.json"

$packScript = @'
import datetime, hashlib, json, os, shutil, sys, zipfile
from pathlib import Path

src_dist = Path(sys.argv[1])
local_frontend = Path(sys.argv[2])
zip_path = Path(sys.argv[3])
manifest_path = Path(sys.argv[4])
tag = sys.argv[5]
base_t3 = sys.argv[6]
mod_commit = sys.argv[7]

def ignore_maps(_d, names):
    return [n for n in names if n.endswith(".map")]

if local_frontend.exists():
    shutil.rmtree(local_frontend)
shutil.copytree(src_dist, local_frontend, ignore=ignore_maps)

file_count = 0
with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for dirpath, _, filenames in os.walk(local_frontend):
        for fn in filenames:
            full = Path(dirpath) / fn
            arc = (Path("frontend-dist") / full.relative_to(local_frontend)).as_posix()
            zf.write(full, arc)
            file_count += 1

sha = hashlib.sha256(zip_path.read_bytes()).hexdigest()
manifest = {
    "tag": tag,
    "baseT3Version": base_t3,
    "modCommit": mod_commit,
    "sha256": sha,
    "fileCount": file_count,
    "sizeBytes": zip_path.stat().st_size,
    "builtAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
}
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print(f"Packaged {file_count} files -> {zip_path.name} ({zip_path.stat().st_size / (1024*1024):.2f} MB), sha256={sha[:12]}...")
'@
$packScript | python - $srcDist $localFrontend $zipPath $manifestPath $Tag $BaseT3Version $modCommit
if ($LASTEXITCODE -ne 0) { throw "Packaging failed." }

Set-Content -Path (Join-Path $distRepoDir ".installed-version") -Value $Tag -NoNewline -Encoding UTF8

Write-Host "=== [5/5] Pushing repo & publishing GitHub Release ($Tag) ===" -ForegroundColor Cyan
Push-Location $distRepoDir
try {
  git add -A
  $status = git status --porcelain
  if (-not [string]::IsNullOrWhiteSpace($status)) {
    $commitMsg = if ([string]::IsNullOrWhiteSpace($Notes)) { "release: $Tag" } else { "release: $Tag - $Notes" }
    git commit -m $commitMsg
    if ($LASTEXITCODE -ne 0) { throw "git commit failed." }
  }
  git push origin HEAD
  if ($LASTEXITCODE -ne 0) { throw "git push failed." }

  $releaseNotes = if ([string]::IsNullOrWhiteSpace($Notes)) {
    "T3 Code Context Cache Advisor Mod $Tag (built for T3 Code v$BaseT3Version)."
  } else {
    "$Notes`n`nBuilt for T3 Code v$BaseT3Version. Run ``t3mod-update`` on any device to install."
  }

  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  gh release view $Tag *> $null
  $releaseExists = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = $prevEap

  if ($releaseExists) {
    Write-Host "Updating existing GitHub Release $Tag..."
    gh release upload $Tag $zipPath $manifestPath --clobber
  } else {
    gh release create $Tag $zipPath $manifestPath --title "T3 Code Cache Advisor Mod $Tag" --notes $releaseNotes
  }
  if ($LASTEXITCODE -ne 0) { throw "gh release publish failed." }
} finally {
  Pop-Location
}

Write-Host ""
Write-Host "[OK] Published $Tag! Other devices can now run: t3mod-update" -ForegroundColor Green
Write-Host ""
