# T3 Code Context Cache Advisor Mod + Cross-Provider `session-handoff` Skill (v0.1.16)

## 1. What Is Included

### A. Cross-Provider `session-handoff` Skill
Installed to all three subscription ecosystems from [`session-handoff/SKILL.md`](./session-handoff/SKILL.md):
- **Claude Code:** `~/.claude/skills/session-handoff/`
- **OpenAI Codex:** `~/.codex/skills/session-handoff/`
- **Google Antigravity (+ T3 Code Antigravity via junction):** `~/.gemini/config/skills/session-handoff/`

Re-sync anytime via [`session-handoff/install-skill.ps1`](./session-handoff/install-skill.ps1) (Windows) or [`session-handoff/install-skill.sh`](./session-handoff/install-skill.sh) (macOS / Linux).

**Three Modes:**
1. **Standard In-Session Handoff:** Run inside an active thread (ideally *while warm*, or as 1 final turn when verbal decisions/rejected dead ends matter). Verifies real repo changes via read-only `git status` / `git diff --stat` / `git log`, writes `.handoff/YYYY-MM-DD-HHMM-<slug>.md` + `.handoff/LATEST.md`, and prints a ready-to-paste Continuation Prompt.
2. **Cold-Start / Zero-Cold-Read Mode (`--from-git`):** If an old heavy thread is *already cold* and your progress lives in git, settle it and start a brand-new thread in Cold-Start mode — reconstructs `.handoff/LATEST.md` from git with **zero cold-cache read** on the old thread.
3. **Resume Protocol:** Paste the Continuation Prompt in a new thread (on Claude, Codex, or Antigravity) to verify git state, read only the 3–7 listed files, honor locked decisions & guardrails, and start Step 1 immediately.

### B. T3 Code Custom Frontend Mod (`t3code-cache-mod`)
Built cleanly on official `pingdotgg/t3code` tag `v0.1.16` (branch `mod/cache-warmth-advisor`) — zero ASAR binary patching, 100% compatible with T3 Code's official **View → Use Custom Frontend…** feature:
- **Composer Footer Pill (`PromptCacheAdvisorPill`):** Compact live status next to Attach (`Warm 42m`, `Warm 42m · Compact?`, `Warm ~3m · Handoff`, `Expiring 1m`, `Cold · 141k`, `Cold · Handoff`, `Cold · Switch`, `Handoff ready`, `Cache live`, `Fresh context`).
- **Model-Aware Threshold Engine:** Automatically detects your active model and window size (**Claude Opus 5.5 / 4.x**, **Claude Sonnet 5.5 / 4.x**, **Gemini 4 Carbon / Neon / Hydrogen**, **OpenAI GPT-6 Astra / Sol / Terra / Codex**, and **Haiku / Flash / mini**) instead of using one-size-fits-all 100k cutoffs.
- **Compaction-Count Drift Guard:** Tracks completed compactions on the active thread (`Compacts: 1/2` on Claude, `2/4` on Codex Astra) and automatically shifts from `/compact` to **Session Handoff** once the model's compaction cap is reached.
- **1-Click "Settle & Continue in New Thread" (Manual-Only, Preserves Thread Name):**
  - After generating a `session-handoff` reply, the pill automatically detects the Continuation Prompt and lights up **`Handoff ready`**.
  - Clicking **`Settle & Continue in New Thread`** leaves the old transcript intact (no `/clear` or `/exit` needed), marks the old thread **Settled**, opens a **new thread under the same project, branch/worktree, and model**, **preserves your thread title with a unique incrementing version suffix** (`My Thread` → `My Thread (v2)` → `My Thread (v3)`, skipping auto-title regeneration), and prefills the Continuation Prompt — ready for you to review and press **Enter**.
  - When a heavy thread is already cold, **`Settle & Cold-Start New Thread`** settles it and opens a fresh thread prefilled with `--from-git` for zero cold-cache penalty.
- **Thread Details Row (`ThreadDetailsCacheRow`):** Compact `Cache` row right under `Context`.

---

## 2. Model-Specific Thresholds (2026 Empirical Calibration)

Modern 1M-window models no longer rot at 100k tokens — but **Context Quality** and **Cold-Cache Quota Cost** scale differently across architectures:

| Model Profile | Smart Zone (Keep Going) | Compact / Warm Handoff | Critical / Rot Cliff | Cold Quota Notice | Max `/compact` Cycles |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **GPT-6 Astra (1M)** | `< 250k` | `320k` | `480k+` | `120k+` | **4×** (server-side encrypted compaction) |
| **GPT-6 Astra (272k Codex default)** | `< 130k` | `165k` | `215k+` | `80k+` | **4×** |
| **GPT-6 Sol / Terra / Codex (1M)** | `< 180k` | `250k` | `380k+` | `100k+` | **3×** |
| **GPT-6 Sol / Terra / Codex (272k)** | `< 110k` | `145k` | `195k+` | `70k+` | **3×** |
| **Claude Opus (1M)** | `< 200k` | `280k` | `380k+` | `100k+` | **2×** (LLM summary drift cap) |
| **Claude Opus (200k)** | `< 80k` | `120k` | `155k+` | `50k+` | **2×** |
| **Claude Sonnet (1M)** | `< 150k` | `220k` | `320k+` | `85k+` | **2×** |
| **Claude Sonnet (200k)** | `< 70k` | `105k` | `145k+` | `45k+` | **2×** |
| **Gemini 4 Carbon (1M)** | `< 250k` | `320k` | `450k+` | `100k+` | *Handoff (no `/compact` on Antigravity)* |
| **Gemini 4 Neon (1M)** | `< 200k` | `260k` | `380k+` | `80k+` | *Handoff (no `/compact` on Antigravity)* |
| **Gemini 4 Hydrogen / Flash (1M)** | `< 120k` | `180k` | `260k+` | `65k+` | *Handoff* |
| **Fast Models (Haiku / mini)** | `< 60k` / `< 100k` | `95k` / `160k` | `130k+` / `240k+` | `40k+` / `60k+` | **1×** |

*(The advisor also respects any server-reported `autoCompactThreshold` — flagging Heavy at 72% and Critical at 85% of auto-compact.)*

---

## 3. Compact vs. Session Handoff Decision Matrix

| Cache State | Context Zone | Compacts Used | Recommended Action | Why |
| :--- | :--- | :---: | :--- | :--- |
| **Warm** | Light / Smart / Watch | Any | **Keep Going** | ~90% cache discount active and model is still sharp. |
| **Warm** | Heavy / Critical | `< Cap` (Claude/Codex) | **Guided `/compact` Now (while Warm)** | Reads heavy history at ~90% off instead of paying a cold rebuild later. |
| **Warm** | Heavy / Critical | `>= Cap` (e.g. `2/2` Claude, `4/4` Astra) | **Session Handoff (while Warm)** | Further lossy compactions compound drift ("compaction amnesia"). Hand off cleanly while ~90% cached. |
| **Warm** | Heavy / Critical | Antigravity (no `/compact`) | **Session Handoff (while Warm)** | Reads history at ~90% off and drops new session from ~260k+ down to ~5k tokens. |
| **Expiring Soon** | Watch / Heavy / Critical | Any | **Compact or Handoff Before Timer Hits 0** | Saves ~90% read cost if you plan to continue. |
| **Cold** | Light (`< Cold Notice`) | Any | **Keep Going** | Tiny re-warm cost; keeps 100% fidelity. |
| **Cold** | Smart / Watch (e.g. Neon at `120k–141k`) | Any | **Resume (quick) or Optional Handoff (long phase)** | Quality is still crisp, but next turn pays a cold rebuild. Resume for 1–2 quick follow-ups; hand off if starting a big phase. |
| **Cold** | Heavy / Critical | Any | **Session Handoff (Avoid Cold `/compact`)** | Cold `/compact` pays a full uncached read AND produces a lossy summary. Use **Settle & Cold-Start New Thread** (`--from-git`) or 1 final `session-handoff` turn. |
| **Invalidated** | Smart+ (Model / Provider Switch) | Any | **Session Handoff Before Switch** | Switching models/providers breaks the cached prefix immediately. |

---

## 4. Safety, Ban Risks & Reverting

- **Zero Ban Risk:** Strictly read-only local UI via T3 Code's official Custom Frontend feature. Makes zero extra provider network calls, touches zero OAuth tokens, and **never auto-sends prompts** (settling and opening a draft thread are 100% local UI actions; nothing hits Claude/Codex/Google until you press Enter).
- **Red Lines to Avoid Yourself:**
  1. Never use handoffs to rotate across multiple consumer accounts to evade 5h/weekly quota caps.
  2. Never automate background cache keep-alive pings.
- **Revert anytime (1 click):** Tap **Alt** → **View → Restore Bundled Frontend**.
- **1-Command Updates Across All Devices:** Run `t3mod-update` (or `.\update.ps1` / `./update.sh`) and press **`Ctrl+R`** in T3 Code.
