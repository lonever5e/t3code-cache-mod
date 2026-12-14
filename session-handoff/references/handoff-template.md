# Session Handoff Templates

Use the two templates below when executing the `session-handoff` skill.
Keep every heading intact; write `None` if a section has no entries.

---

## 1. Durable Handoff File Template (`.handoff/YYYY-MM-DD-HHMM-<slug>.md` and `.handoff/LATEST.md`)

```markdown
# Session Handoff: <Concise Task Title>

- **Generated:** <YYYY-MM-DD HH:MM TZ>
- **Workspace:** `<absolute workspace path>`
- **Git State:** branch `<branch>` @ `<short-sha>` | working tree: `<clean | N modified, M untracked>`
- **Handoff Reason:** `<cold cache | heavy context | phase boundary | provider switch | pause>`
- **Current Phase:** `<Research | Plan | Implement | Debug | Review | Verify>`

## 1. Mission & Hard Guardrails
- **Ultimate Goal:** <1-2 sentences defining exact end state & acceptance criteria>
- **Current Sub-Task:** <Exact slice in progress right now>
- **Hard Guardrails (DO NOT violate):**
  - <Explicit user constraint, e.g., "Do NOT change DB schema or public API contracts">
  - <Scope boundary, e.g., "Keep changes strictly inside apps/web; do not touch server.asar">

## 2. Current State & Artifact Ledger (Verified via Git)
- **Completed & Verified:**
  - [x] <Finished item + how it was verified>
- **In Progress / Partially Done:**
  - [ ] <Exact partial state — e.g., "Logic implemented in foo.ts, UI wiring pending">
- **Files Modified / Created / Deleted:**
  | Path | Status | Summary of Change / Role |
  | :--- | :--- | :--- |
  | `path/to/file.ts` | Modified | <1-line exact summary> |
- **Commits Made This Session:** `<sha> <subject>` (or `None`)

## 3. Load-Bearing Technical Findings
### Verified Facts (Directly Observed)
- `<path/to/file.ts:42-68>`: <Exact behavior, quirk, schema field, or invariant observed>

### Unverified Hypotheses / Open Questions
- **[Hypothesis]** <Suspicion not yet confirmed — state what would prove/disprove it>
- **[Needs User Decision]** <Any unresolved product/design choice> (or `None`)

## 4. Decisions Locked & Rejected Approaches
- **Decisions Locked (Do NOT Re-Litigate):**
  - <Decision> — *Why:* <concise rationale / user preference>
- **Rejected Approaches (Do NOT Repeat):**
  - <What was tried> — *Failed because:* <exact error, limitation, or constraint>

## 5. Verification & Test State
- **Commands Run & Last Known Result:**
  - `<exact command>` → `<PASS | FAIL (exact failing test / error line)>`
- **Verbatim Active Error / Stack Trace (if currently failing):**
  ```text
  <Exact concise error line(s) — omit noise, redact any secrets>
  ```
- **Target Verification Before Marking Done:**
  ```bash
  <exact test/build/lint commands the next session must pass>
  ```

## 6. Strictly Sequential Next Steps
1. **Immediate First Action:** <Exact edit/command/check with file path & symbol name; echo any critical guardrail>
2. <Next concrete step>
3. <Final verification & cleanup step>

## 7. Files to Read First (Minimal Ordered Reading List)
Read these first in the fresh session (skip broad repo scans unless needed):
1. `path/to/primary-file.ts` (lines X–Y) — <why>
2. `path/to/test-file.test.ts` — <why>
```

---

## 2. Copy-Paste Continuation Prompt (Output Directly in Chat)

Give the user a concise, self-contained starter block they can paste straight
into a brand-new thread on Claude Code, Codex, or Antigravity:

```text
Continue this task from the handoff at `<path/to/.handoff/LATEST.md>`.

1. Read `<path/to/.handoff/LATEST.md>` in full and verify `git status --short` matches the recorded state.
2. Read only the files listed under "Files to Read First" before making edits.
3. Respect all Hard Guardrails and Decisions Locked (especially: <echo #1 critical guardrail here>) and do not retry Rejected Approaches.
4. Immediate next step: <1-sentence concrete Step 1>.
```

---

## 3. Cross-Provider Notes (Why This Works Identically Everywhere)
- **Zero vendor lock-in:** Uses plain Markdown + standard git commands — no
  provider-specific tool names, memory formats, or slash commands.
- **Cache-friendly startup:** The new session loads one dense 1–2.5k token anchor
  plus 3–7 targeted files, creating a clean, high-signal prompt prefix from Turn 1
  that maximizes subsequent cache hit rates on Claude, Codex, and Antigravity.
- **Anti-drift:** Putting Hard Guardrails both at the top of the file and inside
  the Continuation Prompt prevents fresh models from silently reversing decisions.
