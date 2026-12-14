#!/usr/bin/env bash
set -euo pipefail

# Installs the cross-provider `session-handoff` skill for Claude Code,
# OpenAI Codex, and Google Antigravity on macOS / Linux.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_MD="$SCRIPT_DIR/SKILL.md"
REF_FILE="$SCRIPT_DIR/references/handoff-template.md"

if [[ ! -f "$SKILL_MD" || ! -f "$REF_FILE" ]]; then
  echo "Error: Missing SKILL.md or references/handoff-template.md in $SCRIPT_DIR" >&2
  exit 1
fi

install_target() {
  local name="$1"
  local dest="$2"
  mkdir -p "$dest/references"
  cp -f "$SKILL_MD" "$dest/SKILL.md"
  cp -f "$REF_FILE" "$dest/references/handoff-template.md"
  echo "[OK] Installed $name skill -> $dest"
}

install_target "Claude Code"        "$HOME/.claude/skills/session-handoff"
install_target "OpenAI Codex"       "$HOME/.codex/skills/session-handoff"
install_target "Google Antigravity" "$HOME/.gemini/config/skills/session-handoff"
