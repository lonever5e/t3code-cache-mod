<#
.SYNOPSIS
  Installs the cross-provider `session-handoff` skill for Claude Code, OpenAI Codex,
  and Google Antigravity (which T3 Code also mounts automatically via its config junction).
#>
[CmdletBinding()]
param(
  [string]$SourceDir = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($SourceDir)) {
  $SourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}

$targets = @(
  @{ Name = "Claude Code";        Path = Join-Path $env:USERPROFILE ".claude\skills\session-handoff" },
  @{ Name = "OpenAI Codex";       Path = Join-Path $env:USERPROFILE ".codex\skills\session-handoff" },
  @{ Name = "Google Antigravity"; Path = Join-Path $env:USERPROFILE ".gemini\config\skills\session-handoff" }
)

$skillMd = Join-Path $SourceDir "SKILL.md"
$refFile = Join-Path $SourceDir "references\handoff-template.md"

if (-not (Test-Path $skillMd)) { throw "Missing $skillMd" }
if (-not (Test-Path $refFile)) { throw "Missing $refFile" }

foreach ($target in $targets) {
  $destDir = $target.Path
  $destRefDir = Join-Path $destDir "references"
  New-Item -ItemType Directory -Force -Path $destRefDir | Out-Null
  Copy-Item -Force -Path $skillMd -Destination (Join-Path $destDir "SKILL.md")
  Copy-Item -Force -Path $refFile -Destination (Join-Path $destRefDir "handoff-template.md")
  Write-Host "[OK] Installed $($target.Name) skill -> $destDir"
}
