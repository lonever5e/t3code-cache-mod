#!/usr/bin/env bash
set -euo pipefail

# One-command installer & updater for T3 Code Context Cache Advisor Mod + session-handoff skill on macOS / Linux.
# Pulls latest git changes, syncs the cross-provider skill, downloads & SHA-256-verifies the latest
# pre-built frontend-dist from GitHub Releases, and swaps it in place (no Node.js or gh CLI needed).

REPO="lonever5e/t3code-cache-mod"
PIN_TAG=""
FORCE=0
NO_PULL=0
NO_PROFILE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --tag) PIN_TAG="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --no-pull) NO_PULL=1; shift ;;
    --no-profile) NO_PROFILE=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend-dist"
VERSION_FILE="$ROOT_DIR/.installed-version"
TMP_DIR="$ROOT_DIR/.tmp-update"

echo ""
echo "=== T3 Code Cache Advisor Mod Updater ==="

# 1. Pull latest scripts, docs, and session-handoff skill from git
if [[ "$NO_PULL" -eq 0 && -d "$ROOT_DIR/.git" ]] && command -v git >/dev/null 2>&1; then
  echo "[1/5] Pulling latest repo updates..."
  git -C "$ROOT_DIR" pull --ff-only || echo "[WARN] git pull failed; continuing with local files."
else
  echo "[1/5] Skipping git pull."
fi

# 2. Sync cross-provider session-handoff skill
SKILL_INSTALLER="$ROOT_DIR/session-handoff/install-skill.sh"
if [[ -f "$SKILL_INSTALLER" ]]; then
  echo "[2/5] Syncing session-handoff skill (Claude, Codex, Antigravity)..."
  bash "$SKILL_INSTALLER"
else
  echo "[WARN] Missing $SKILL_INSTALLER" >&2
fi

# 3. Query GitHub Releases metadata
echo "[3/5] Checking GitHub Releases ($REPO)..."
API_URL="https://api.github.com/repos/$REPO/releases/latest"
if [[ -n "$PIN_TAG" ]]; then
  API_URL="https://api.github.com/repos/$REPO/releases/tags/$PIN_TAG"
fi

CURL_ARGS=(-fsSL -H "User-Agent: t3code-cache-mod-updater")
if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  CURL_ARGS+=(-H "Authorization: Bearer $GITHUB_TOKEN")
fi

RELEASE_JSON="$(curl "${CURL_ARGS[@]}" "$API_URL")"
PARSED="$(python3 -c '
import json, sys
data = json.load(sys.stdin)
tag = data.get("tag_name", "")
zip_url = ""
manifest_url = ""
for a in data.get("assets", []):
    if a.get("name") == "frontend-dist.zip":
        zip_url = a.get("browser_download_url", "")
    elif a.get("name") == "manifest.json":
        manifest_url = a.get("browser_download_url", "")
print(tag)
print(zip_url)
print(manifest_url)
' <<< "$RELEASE_JSON")"

RELEASE_TAG="$(echo "$PARSED" | sed -n '1p')"
ZIP_URL="$(echo "$PARSED" | sed -n '2p')"
MANIFEST_URL="$(echo "$PARSED" | sed -n '3p')"

if [[ -z "$ZIP_URL" ]]; then
  echo "Error: Release '$RELEASE_TAG' does not contain frontend-dist.zip." >&2
  exit 1
fi

EXPECTED_SHA=""
BASE_T3_VER=""
if [[ -n "$MANIFEST_URL" ]]; then
  MANIFEST_JSON="$(curl "${CURL_ARGS[@]}" "$MANIFEST_URL")"
  MANIFEST_PARSED="$(python3 -c '
import json, sys
m = json.load(sys.stdin)
print(m.get("sha256", ""))
print(m.get("baseT3Version", ""))
' <<< "$MANIFEST_JSON")"
  EXPECTED_SHA="$(echo "$MANIFEST_PARSED" | sed -n '1p')"
  BASE_T3_VER="$(echo "$MANIFEST_PARSED" | sed -n '2p')"
fi

# 4. Download & swap frontend-dist if version changed
INSTALLED_TAG=""
if [[ -f "$VERSION_FILE" ]]; then
  INSTALLED_TAG="$(tr -d '[:space:]' < "$VERSION_FILE")"
fi

UPDATED_BUNDLE=0
if [[ "$FORCE" -eq 0 && -f "$FRONTEND_DIR/index.html" && "$INSTALLED_TAG" == "$RELEASE_TAG" ]]; then
  echo "[4/5] Frontend bundle is already up to date ($RELEASE_TAG)."
else
  echo "[4/5] Downloading frontend-dist.zip ($RELEASE_TAG)..."
  rm -rf "$TMP_DIR"
  mkdir -p "$TMP_DIR/extracted"
  trap 'rm -rf "$TMP_DIR"' EXIT

  ZIP_PATH="$TMP_DIR/frontend-dist.zip"
  curl "${CURL_ARGS[@]}" -o "$ZIP_PATH" "$ZIP_URL"

  if [[ -n "$EXPECTED_SHA" ]]; then
    if command -v shasum >/dev/null 2>&1; then
      ACTUAL_SHA="$(shasum -a 256 "$ZIP_PATH" | awk '{print $1}')"
    else
      ACTUAL_SHA="$(sha256sum "$ZIP_PATH" | awk '{print $1}')"
    fi
    if [[ "${ACTUAL_SHA,,}" != "${EXPECTED_SHA,,}" ]]; then
      echo "Error: SHA-256 mismatch! Expected $EXPECTED_SHA, got $ACTUAL_SHA." >&2
      exit 1
    fi
    echo "      SHA-256 verified (${ACTUAL_SHA:0:12}...)"
  fi

  echo "      Extracting bundle..."
  unzip -q "$ZIP_PATH" -d "$TMP_DIR/extracted"

  STAGED="$TMP_DIR/extracted"
  if [[ -f "$TMP_DIR/extracted/frontend-dist/index.html" ]]; then
    STAGED="$TMP_DIR/extracted/frontend-dist"
  elif [[ ! -f "$TMP_DIR/extracted/index.html" ]]; then
    echo "Error: Downloaded zip does not contain index.html." >&2
    exit 1
  fi

  if [[ -d "$FRONTEND_DIR" ]]; then
    mv "$FRONTEND_DIR" "$TMP_DIR/backup-old"
  fi
  if ! mv "$STAGED" "$FRONTEND_DIR"; then
    [[ -d "$TMP_DIR/backup-old" ]] && mv "$TMP_DIR/backup-old" "$FRONTEND_DIR"
    exit 1
  fi

  printf "%s" "$RELEASE_TAG" > "$VERSION_FILE"
  UPDATED_BUNDLE=1
  echo "[OK] Installed frontend-dist ($RELEASE_TAG)"
fi

# 5. Register `t3mod-update` command in shell rc file (idempotent)
if [[ "$NO_PROFILE" -eq 0 ]]; then
  echo "[5/5] Ensuring 't3mod-update' shortcut in shell profile..."
  TARGET_RC="$HOME/.bashrc"
  if [[ "${SHELL:-}" == *"zsh"* || "$(uname -s)" == "Darwin" ]]; then
    TARGET_RC="$HOME/.zshrc"
  fi
  touch "$TARGET_RC"
  python3 - "$TARGET_RC" "$ROOT_DIR/update.sh" <<'PYEOF'
import re, sys
from pathlib import Path

rc_path = Path(sys.argv[1])
script_path = sys.argv[2]
begin = "# BEGIN T3CODE-CACHE-MOD"
end = "# END T3CODE-CACHE-MOD"
block = f'{begin}\nt3mod-update() {{\n  bash "{script_path}" "$@"\n}}\n{end}'
text = rc_path.read_text(encoding="utf-8") if rc_path.exists() else ""
pattern = re.compile(re.escape(begin) + r".*?" + re.escape(end), re.DOTALL)
if pattern.search(text):
    text = pattern.sub(block, text)
else:
    sep = "\n\n" if text and not text.endswith("\n") else ("\n" if text else "")
    text = text + sep + block + "\n"
rc_path.write_text(text, encoding="utf-8")
PYEOF
  echo "      Command 't3mod-update' registered in $TARGET_RC."
else
  echo "[5/5] Skipping shell profile registration."
fi

# Check if T3 Code already points to this folder (read-only)
ALREADY_POINTED=0
SETTINGS_PATH="$HOME/.t3/userdata/desktop-settings.json"
if [[ -f "$SETTINGS_PATH" ]]; then
  ALREADY_POINTED="$(python3 - "$SETTINGS_PATH" "$FRONTEND_DIR" <<'PYEOF'
import json, os, sys
try:
    cfg = json.load(open(sys.argv[1], encoding="utf-8"))
    d = (cfg.get("customFrontend") or {}).get("directory") or ""
    print("1" if d and os.path.realpath(d) == os.path.realpath(sys.argv[2]) else "0")
except Exception:
    print("0")
PYEOF
)"
fi

echo ""
if [[ -n "$BASE_T3_VER" ]]; then
  echo "      (Built for T3 Code Desktop v$BASE_T3_VER)"
fi

if [[ "$ALREADY_POINTED" == "1" ]]; then
  echo "[DONE] T3 Code is already pointed at this folder ($RELEASE_TAG)."
  if [[ "$UPDATED_BUNDLE" -eq 1 ]]; then
    echo "       Just press Cmd+R / Ctrl+R (View -> Reload) in T3 Code to load the update!"
  else
    echo "       Everything is up to date."
  fi
else
  if command -v pbcopy >/dev/null 2>&1; then
    printf "%s" "$FRONTEND_DIR" | pbcopy
    echo "[DONE] Mod ready at: $FRONTEND_DIR (copied to clipboard)"
  elif command -v wl-copy >/dev/null 2>&1; then
    printf "%s" "$FRONTEND_DIR" | wl-copy
    echo "[DONE] Mod ready at: $FRONTEND_DIR (copied to clipboard)"
  elif command -v xclip >/dev/null 2>&1; then
    printf "%s" "$FRONTEND_DIR" | xclip -selection clipboard
    echo "[DONE] Mod ready at: $FRONTEND_DIR (copied to clipboard)"
  else
    echo "[DONE] Mod ready at: $FRONTEND_DIR"
  fi
  echo "       One-time setup in T3 Code Desktop (v0.1.16+):"
  echo "         1. Open View -> Use Custom Frontend... (tap Alt first on Linux)"
  echo "         2. Paste the path above (or Browse... -> select frontend-dist)"
  echo "         3. Click 'Trust and Use'"
  echo "       After this one-time step, future updates only need 't3mod-update' + Reload!"
fi
echo ""
