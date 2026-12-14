# T3 Code Context Cache Advisor Mod + Cross-Provider `session-handoff` Skill

A **100% read-only, subscription-safe** Custom Frontend mod for [T3 Code](https://github.com/pingdotgg/t3code) (`v0.1.16+`) paired with a cross-provider `session-handoff` skill for **Claude Code**, **OpenAI Codex**, and **Google Antigravity**.

> **Zero ASAR patching · Zero extra provider API calls · Zero OAuth access · Never auto-sends prompts**

---

## Features

- **Live Context Cache Warm / Expiring / Cold Pill** right in the composer footer + a **Cache** row in Thread Details.
  - **Claude:** Reads exact server `promptCacheExpiresAt` / `promptCacheTtlMs` (1h on Pro/Max, 5m on API/overage/subagents), carrying forward prior TTL on 100% cache-hit turns.
  - **OpenAI Codex:** Calibratable estimated TTL (`10m` conservative default, presets `5m / 10m / 30m / 1h / 24h`) + real last-turn cache hit %.
  - **Google Antigravity (Gemini 4):** `5m` implicit-cache TTL default + real `cachedInputTokens / inputTokens` read from `turnTokenUsage`.
- **Model-Aware Smart Zone & Compaction-Drift Guard:**
  - Automatically adapts thresholds for **GPT-6 Astra**, **GPT-6 Sol / Terra / Codex**, **Claude Opus**, **Claude Sonnet**, **Gemini 4 Carbon / Neon / Hydrogen**, and **Haiku / mini** (distinguishing 1M vs 200k/272k windows).
  - Tracks completed `/compact` count on the active thread (`Compacts: 1/2` on Claude, `2/4` on Codex Astra) and shifts from `/compact` to **Session Handoff** once the model's summary-drift cap is reached.
- **1-Click "Settle & Continue in New Thread" (Manual-Only, Preserves Thread Name):**
  1. Click the pill → **`1. Draft Handoff`** → press **Enter** to write `.handoff/LATEST.md` and generate a Continuation Prompt.
  2. When the reply finishes, the pill lights up **`Handoff ready`**. Click **`Settle & Continue in New Thread`**:
     - Leaves the old transcript searchable (no `/clear` or `/exit` needed) and marks it **Settled**.
     - Opens a brand-new thread in the **same project, branch/worktree, and model**.
     - **Preserves your thread title with an incrementing unique version suffix** (e.g., `Fix OAuth race` → `Fix OAuth race (v2)` → `Fix OAuth race (v3)`) without letting auto-title generation overwrite it.
     - Prefills the Continuation Prompt — **never auto-sends**, so you review and press **Enter**.
  3. On cold heavy threads, **`Settle & Cold-Start New Thread`** skips paying a cold read on the old thread by reconstructing `.handoff/LATEST.md` directly from git (`--from-git`).

---

## 1-Command Setup (Windows, macOS, Linux — No Node.js Needed)

Requires **T3 Code Desktop `v0.1.16+`** (for official `View → Use Custom Frontend…`).

### Windows (PowerShell)
```powershell
git clone https://github.com/lonever5e/t3code-cache-mod.git "$HOME\t3code-cache-mod"; powershell -ExecutionPolicy Bypass -File "$HOME\t3code-cache-mod\update.ps1"
```

### macOS / Linux (Terminal)
```bash
git clone https://github.com/lonever5e/t3code-cache-mod.git ~/t3code-cache-mod && ~/t3code-cache-mod/update.sh
```

Then **one time only** in T3 Code Desktop:
1. Open **View → Use Custom Frontend…** *(tap **Alt** first on Windows/Linux)*
2. Press **`Ctrl+V`** / **`Cmd+V`** *(the `frontend-dist` path was copied to your clipboard automatically)*
3. Click **Trust and Use**

---

## 1-Command Future Updates

The first install registers the **`t3mod-update`** shortcut in your shell profile. Anytime a new mod update is published, just run:

```bash
t3mod-update
```

It automatically pulls the latest scripts & `session-handoff` skill from Git, checks your T3 Code version, downloads and SHA-256-verifies the latest pre-built `frontend-dist` from GitHub Releases, and swaps it in place. **Because the folder path stays the same, you never need to re-trust it** — just press **`Ctrl+R`** in T3 Code!

---

## Model-Specific Thresholds

| Model Profile | Smart Zone *(Keep Going)* | Compact / Warm Handoff | Critical / Rot Cliff | Cold Quota Notice | Max `/compact` Cycles |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **GPT-6 Astra (272k / 1M)** | `< 130k` / `< 250k` | `165k` / `320k` | `215k+` / `480k+` | `80k+` / `120k+` | **4×** *(encrypted)* |
| **GPT-6 Sol / Terra / Codex (272k / 1M)** | `< 110k` / `< 180k` | `145k` / `250k` | `195k+` / `380k+` | `70k+` / `100k+` | **3×** |
| **Claude Opus (1M / 200k)** | `< 200k` / `< 80k` | `280k` / `120k` | `380k+` / `155k+` | `100k+` / `50k+` | **2×** *(summary cap)* |
| **Claude Sonnet (1M / 200k)** | `< 150k` / `< 70k` | `220k` / `105k` | `320k+` / `145k+` | `85k+` / `45k+` | **2×** |
| **Gemini 4 Carbon / Neon / Hydrogen (1M)** | `< 250k` / `< 200k` / `< 120k` | `320k` / `260k` / `180k` | `450k+` / `380k+` / `260k+` | `100k+` / `80k+` / `65k+` | *Handoff (no `/compact`)* |
| **Haiku / mini (200k / 1M)** | `< 60k` / `< 100k` | `95k` / `160k` | `130k+` / `240k+` | `40k+` / `60k+` | **1×** |

---

## Source Transparency & Reverting

- Full mod source files and the exact diff against upstream `pingdotgg/t3code` live in [`mod-src/`](./mod-src/).
- Full decision matrix & ban-safety notes live in [`GUIDE.md`](./GUIDE.md).
- **Revert anytime (1 click):** **View → Restore Bundled Frontend** in T3 Code.
