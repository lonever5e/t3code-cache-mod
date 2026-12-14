---
name: session-handoff
description: >-
  Generate or resume a high-fidelity, lossless session handoff summary when a
  conversation's prompt cache goes cold, context usage becomes heavy, or work is
  continuing in a fresh session or another coding agent (Claude Code, Codex,
  Antigravity). Use when the user asks to create a session handoff, cold-cache
  handoff, continuation prompt, or resume from a handoff file.
---

# Session Handoff (Cross-Agent)

Create a structured, high-fidelity handoff document and a concise copy-paste
continuation prompt so a fresh session (on the same or a different provider)
continues with virtually zero loss of intent, decisions, or technical precision.

## Detect the Mode First

1. **Standard Handoff (default):** Run inside an active thread whose cache is
   expiring/cold or whose context is getting heavy. Synthesize from the current
   conversation plus a fast, read-only git ground-truth check.
2. **Cold-Start / Zero-Cold-Read Handoff (`--from-git` or run inside a brand-new thread):**
   When the previous thread is *already cold* with massive context and the user
   opened a fresh thread to avoid paying a cold uncached read on the old thread.
   Reconstruct the handoff from the repository state (`git status`, `git diff`,
   `git log`), existing `.handoff/` files, and any notes or thread references
   the user provides.
3. **Resume Mode (receiving a handoff):** When the user starts a fresh session
   pointing to a handoff file (e.g., `.handoff/LATEST.md`). Follow
   [Resume Protocol](#resume-protocol-for-the-new-session) below.

---

## Non-Negotiable Rules (Standard & Cold-Start Modes)

1. **Verify Repo Ground Truth (Never Guess File Changes):**
   Artifact tracking is the #1 failure mode in session summaries. If inside a
   git repository, run *only* fast, read-only status checks:
   - Current branch / worktree / HEAD commit (`git branch --show-current`, `git rev-parse --short HEAD`)
   - Working tree status (`git status --short`)
   - Diff summary (`git diff --stat` and `git diff --cached --stat`)
   - Recent commits (`git log -n 5 --oneline`)
   Do **not** re-read large files, scan the whole repo, or run slow test suites
   just to write the handoff (unless in Cold-Start mode where reading the diff
   of uncommitted changes is necessary to understand current progress).
2. **Use Every Anchored Section (Zero Silent Omissions):**
   Read [references/handoff-template.md](./references/handoff-template.md) and
   populate every required section. If a section genuinely has nothing to report,
   write `None` — never silently drop a section.
3. **Separate Verified Facts from Hypotheses:**
   Tag key technical findings as **Verified** (directly observed via tool output,
   code read, or test run) vs. **Hypothesis / Open** (inferred or untested). Never
   let an incoming agent treat an unverified guess as fact.
4. **Capture Negative Knowledge (Dead Ends & Guardrails):**
   Explicitly record:
   - Every approach tried and abandoned (with the exact reason it failed) so the
     next agent does not repeat wasted work.
   - Every explicit user constraint or "do NOT touch / do NOT do X" rule. Repeat
     the most critical guardrails in both the top section and the Next Action to
     counteract LLM recency bias.
5. **High Signal, Tight Token Budget (600–1,600 words):**
   - No raw chat transcripts, conversational fluff, or generic coding advice.
   - Use exact anchors: `path/to/file.ts:42-68`, exact symbol names, exact CLI
     commands, exact error strings/exit codes.
   - Reference file paths instead of pasting large code blocks.
6. **Mandatory Secret & PII Redaction:**
   Never write API keys, OAuth tokens, passwords, session cookies, private keys,
   or raw `.env` secrets into a handoff file or continuation prompt. Replace any
   sensitive value with `<REDACTED:NAME>`.
7. **Git Hygiene (Don't Pollute Commits):**
   - When inside a project workspace, write to:
     - `.handoff/YYYY-MM-DD-HHMM-<short-slug>.md` (timestamped archive)
     - `.handoff/LATEST.md` (always points to the newest handoff)
   - If outside a git repo (or in a scratch folder), write to `./.handoff/` in
     the current working directory unless the user specified another path.
   - Check if `.handoff` is ignored (`git check-ignore -q .handoff`). If not
     ignored, note in your reply that the user can keep it local via
     `.git/info/exclude` (do not silently modify tracked `.gitignore` unless asked).
8. **Write and Stop:**
   After writing the handoff files and outputting the copy-paste Continuation
   Prompt in chat, stop immediately. Do **not** edit project code or start the
   next implementation step.

---

## Step-by-Step Procedure (Generating a Handoff)

1. Read [references/handoff-template.md](./references/handoff-template.md).
2. Run the fast read-only git ground-truth check (if inside a git repo).
3. Draft the anchored handoff covering all required sections:
   - Metadata & Repo Anchor (branch, HEAD, dirty state, workspace path)
   - Mission & Hard Guardrails (goal, scope boundary, "Do NOT" rules)
   - Current State & Artifact Ledger (verified completed work, exact file table
     matching `git status`, commits made)
   - Load-Bearing Technical Findings (Verified vs. Unverified Hypotheses)
   - Decisions Locked & Rejected Approaches (avoid re-litigating or repeating dead ends)
   - Exact Verification State (commands run, exact pass/fail results, verbatim
     failing error lines)
   - Strictly Sequential Next Steps (concrete Step 1 ready to execute immediately)
   - Files to Read First (minimal ordered reading list — max 3–7 files with line
     ranges so the new agent warms its cache cleanly without bloating context)
4. Scrub the draft to ensure zero secrets/credentials are present.
5. Write both `.handoff/YYYY-MM-DD-HHMM-<short-slug>.md` and `.handoff/LATEST.md`.
6. Reply to the user with:
   - Clickable paths to the written handoff files.
   - Any gitignore reminder (if `.handoff/` is untracked and not ignored).
   - A short, ready-to-paste **Continuation Prompt** inside a fenced `text` code
     block (following the starter template in
     [references/handoff-template.md](./references/handoff-template.md)) that the
     user can paste straight into a brand-new thread on Claude, Codex, or
     Antigravity.

---

## Resume Protocol (For the New Session)

When the user starts a fresh thread and points you to a handoff file (or pastes
a continuation prompt):

1. Read the referenced handoff file (`.handoff/LATEST.md` or specified path) in full.
2. Run `git status --short` and `git rev-parse --short HEAD` (if in a git repo)
   to confirm the working tree still matches the handoff snapshot. If anything
   diverged, flag the delta clearly before editing code.
3. Read **only** the files listed in **Files to Read First** (progressive
   disclosure — do not broad-scan the repository unless needed).
4. Respect all **Hard Guardrails** and **Decisions Locked** — do not re-debate
   settled choices or retry **Rejected Approaches** unless new evidence invalidates
   them (in which case ask the user first).
5. If there are blocking **Open Questions**, ask the user concisely; otherwise
   proceed directly into **Step 1** of **Strictly Sequential Next Steps**.
