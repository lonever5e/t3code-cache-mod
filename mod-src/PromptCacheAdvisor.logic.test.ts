import { describe, expect, it } from "vite-plus/test";
import {
  buildNextVersionedThreadTitle,
  classifyContextLoad,
  countActiveThreadCompactions,
  DEFAULT_CONTINUE_FROM_HANDOFF_PROMPT,
  evaluatePromptCacheAdvisor,
  extractHandoffContinuationPrompt,
  extractLatestTurnCacheSignals,
  formatCacheDurationShort,
  resolveModelContextProfile,
  type PromptCacheAdvisorInput,
} from "./PromptCacheAdvisor.logic";

const BASE_NOW = Date.parse("2026-12-13T10:30:00.000Z");

function makeInput(overrides: Partial<PromptCacheAdvisorInput> = {}): PromptCacheAdvisorInput {
  return {
    provider: "claudeAgent",
    providerLabel: "Claude",
    selectedModel: "claude-opus-4-6",
    contextWindow: {
      usedTokens: 50_000,
      totalProcessedTokens: null,
      maxTokens: 200_000,
      remainingTokens: 150_000,
      usedPercentage: 25,
      remainingPercentage: 75,
      inputTokens: 48_000,
      cachedInputTokens: 42_000,
      outputTokens: 2_000,
      reasoningOutputTokens: 0,
      lastUsedTokens: null,
      lastInputTokens: null,
      lastCachedInputTokens: null,
      lastOutputTokens: null,
      lastReasoningOutputTokens: null,
      toolUses: null,
      durationMs: null,
      compactsAutomatically: true,
      autoCompactThreshold: 170_000,
      cost: null,
      updatedAt: "2026-12-13T10:28:00.000Z",
    },
    liveTokenUsage: {
      usedTokens: 50_000,
      maxTokens: 200_000,
      inputTokens: 48_000,
      cachedInputTokens: 42_000,
      outputTokens: 2_000,
      reasoningOutputTokens: 0,
      promptCacheTtlMs: 3_600_000,
      promptCacheExpiresAt: "2026-12-13T11:28:00.000Z",
      updatedAt: "2026-12-13T10:28:00.000Z",
    },
    latestTurn: {
      completedAt: "2026-12-13T10:28:00.000Z",
      model: "claude-opus-4-6",
      inputTokens: 48_000,
      cachedInputTokens: 42_000,
      promptCacheTtlMs: 3_600_000,
      promptCacheExpiresAt: "2026-12-13T11:28:00.000Z",
    },
    earlierPromptCacheTtlMs: 3_600_000,
    compactionCount: 0,
    latestAssistantText: null,
    isWorking: false,
    pendingProviderSwitch: false,
    freshSessionPending: false,
    supportsNativeCompact: true,
    nowMs: BASE_NOW,
    ...overrides,
  };
}

describe("PromptCacheAdvisor.logic", () => {
  it("reports warm + keep_going for an active Claude session with exact server expiry", () => {
    const res = evaluatePromptCacheAdvisor(makeInput());
    expect(res.state).toBe("warm");
    expect(res.confidence).toBe("exact");
    expect(res.ttlSource).toBe("server_expires_at");
    expect(res.modelProfile.id).toBe("claude_opus_200k");
    expect(res.recommendation.kind).toBe("keep_going");
    expect(res.lastCacheHitRatio).toBeCloseTo(42_000 / 48_000, 3);
  });

  it("uses model-specific thresholds for Opus (1M) vs Sonnet (1M) vs Astra vs Neon", () => {
    const opus1m = resolveModelContextProfile({
      model: "claude-opus-5-5",
      provider: "claudeAgent",
      maxTokens: 1_000_000,
    });
    const sonnet1m = resolveModelContextProfile({
      model: "claude-sonnet-5-5",
      provider: "claudeAgent",
      maxTokens: 1_000_000,
    });
    const astra272 = resolveModelContextProfile({
      model: "gpt-6.3-astra",
      provider: "codex",
      maxTokens: 272_000,
    });
    const astra1m = resolveModelContextProfile({
      model: "gpt-6.3-astra",
      provider: "codex",
      maxTokens: 1_050_000,
    });
    const sol272 = resolveModelContextProfile({
      model: "gpt-6.2-sol",
      provider: "codex",
      maxTokens: 272_000,
    });
    const neon = resolveModelContextProfile({
      model: "gemini-4-neon",
      provider: "antigravity",
      maxTokens: 1_048_576,
    });

    expect(opus1m.smartMaxTokens).toBeGreaterThan(sonnet1m.smartMaxTokens);
    expect(opus1m.maxCompactionsBeforeHandoff).toBe(2);
    expect(astra272.maxCompactionsBeforeHandoff).toBe(4);
    expect(astra1m.smartMaxTokens).toBe(250_000);
    expect(astra272.compactAtTokens).toBeGreaterThan(sol272.compactAtTokens);
    expect(neon.smartMaxTokens).toBe(200_000);
    expect(neon.compactAtTokens).toBe(260_000);
  });

  it("keeps Gemini 4 Neon in Smart Zone at 120k-141k (13%) instead of firing red Cold Handoff", () => {
    const warmNeon = evaluatePromptCacheAdvisor(
      makeInput({
        provider: "antigravity",
        providerLabel: "Antigravity",
        selectedModel: "gemini-4-neon",
        liveTokenUsage: null,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 141_000,
          maxTokens: 1_048_576,
          usedPercentage: 13.4,
          autoCompactThreshold: null,
          updatedAt: "2026-12-13T10:27:00.000Z",
        },
        latestTurn: {
          completedAt: "2026-12-13T10:27:00.000Z",
          model: "gemini-4-neon",
          inputTokens: 140_000,
          cachedInputTokens: 118_000,
          promptCacheTtlMs: null,
          promptCacheExpiresAt: null,
        },
        earlierPromptCacheTtlMs: null,
        supportsNativeCompact: false,
      }),
    );

    expect(warmNeon.state).toBe("warm");
    expect(warmNeon.loadTier).toBe("smart");
    expect(warmNeon.recommendation.kind).toBe("keep_going");

    // Once Neon's 5m cache expires at 141k, show calm optional quota notice (not red handoff_cold)
    const coldNeon = evaluatePromptCacheAdvisor(
      makeInput({
        provider: "antigravity",
        providerLabel: "Antigravity",
        selectedModel: "gemini-4-neon",
        liveTokenUsage: null,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 141_000,
          maxTokens: 1_048_576,
          usedPercentage: 13.4,
          autoCompactThreshold: null,
          updatedAt: "2026-12-13T10:18:00.000Z",
        },
        latestTurn: {
          completedAt: "2026-12-13T10:18:00.000Z",
          model: "gemini-4-neon",
          inputTokens: 140_000,
          cachedInputTokens: 118_000,
          promptCacheTtlMs: null,
          promptCacheExpiresAt: null,
        },
        earlierPromptCacheTtlMs: null,
        supportsNativeCompact: false,
      }),
    );

    expect(coldNeon.state).toBe("cold");
    expect(coldNeon.loadTier).toBe("smart");
    expect(coldNeon.recommendation.kind).toBe("handoff_optional");
    expect(coldNeon.recommendation.suggestZeroColdRead).toBe(false);
  });

  it("escalates Claude Opus from compact_while_warm to handoff_after_compacts at 2 compactions", () => {
    const opus55Turn = { ...makeInput().latestTurn!, model: "claude-opus-5-5" };
    const firstCompact = evaluatePromptCacheAdvisor(
      makeInput({
        selectedModel: "claude-opus-5-5",
        latestTurn: opus55Turn,
        compactionCount: 1,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 290_000,
          maxTokens: 1_000_000,
          usedPercentage: 29,
          autoCompactThreshold: 400_000,
        },
      }),
    );
    expect(firstCompact.loadTier).toBe("heavy");
    expect(firstCompact.compactionCapReached).toBe(false);
    expect(firstCompact.recommendation.kind).toBe("compact_while_warm");
    expect(firstCompact.recommendation.highlightCompact).toBe(true);

    const afterTwoCompacts = evaluatePromptCacheAdvisor(
      makeInput({
        selectedModel: "claude-opus-5-5",
        latestTurn: opus55Turn,
        compactionCount: 2,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 290_000,
          maxTokens: 1_000_000,
          usedPercentage: 29,
          autoCompactThreshold: 400_000,
        },
      }),
    );
    expect(afterTwoCompacts.compactionCapReached).toBe(true);
    expect(afterTwoCompacts.recommendation.kind).toBe("handoff_after_compacts");
    expect(afterTwoCompacts.recommendation.highlightCompact).toBe(false);
    expect(afterTwoCompacts.recommendation.highlightHandoff).toBe(true);
  });

  it("allows up to 4 compactions on Codex GPT-6 Astra before escalating to handoff", () => {
    const threeCompacts = evaluatePromptCacheAdvisor(
      makeInput({
        provider: "codex",
        providerLabel: "Codex",
        selectedModel: "gpt-6.3-astra",
        compactionCount: 3,
        liveTokenUsage: null,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 175_000,
          maxTokens: 272_000,
          usedPercentage: 64.3,
          autoCompactThreshold: 244_800,
          updatedAt: "2026-12-13T10:27:00.000Z",
        },
        latestTurn: {
          completedAt: "2026-12-13T10:27:00.000Z",
          model: "gpt-6.3-astra",
          inputTokens: 175_000,
          cachedInputTokens: 150_000,
          promptCacheTtlMs: null,
          promptCacheExpiresAt: null,
        },
        earlierPromptCacheTtlMs: null,
        supportsNativeCompact: true,
      }),
    );
    expect(threeCompacts.compactionCapReached).toBe(false);
    expect(threeCompacts.recommendation.kind).toBe("compact_while_warm");

    const fourCompacts = evaluatePromptCacheAdvisor(
      makeInput({
        provider: "codex",
        providerLabel: "Codex",
        selectedModel: "gpt-6.3-astra",
        compactionCount: 4,
        liveTokenUsage: null,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 175_000,
          maxTokens: 272_000,
          usedPercentage: 64.3,
          autoCompactThreshold: 244_800,
          updatedAt: "2026-12-13T10:27:00.000Z",
        },
        latestTurn: {
          completedAt: "2026-12-13T10:27:00.000Z",
          model: "gpt-6.3-astra",
          inputTokens: 175_000,
          cachedInputTokens: 150_000,
          promptCacheTtlMs: null,
          promptCacheExpiresAt: null,
        },
        earlierPromptCacheTtlMs: null,
        supportsNativeCompact: true,
      }),
    );
    expect(fourCompacts.compactionCapReached).toBe(true);
    expect(fourCompacts.recommendation.kind).toBe("handoff_after_compacts");
  });

  it("recommends compact_while_warm near autoCompactThreshold and warns expiring before TTL hits zero", () => {
    const nearAutoCompact = evaluatePromptCacheAdvisor(
      makeInput({
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 145_000,
          usedPercentage: 72.5,
        },
      }),
    );
    expect(nearAutoCompact.loadTier).toBe("critical");
    expect(nearAutoCompact.recommendation.kind).toBe("compact_while_warm");

    const expiring = evaluatePromptCacheAdvisor(
      makeInput({
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 150_000,
          usedPercentage: 75,
        },
        liveTokenUsage: {
          ...makeInput().liveTokenUsage!,
          promptCacheExpiresAt: "2026-12-13T10:33:00.000Z", // 3 min left on 1h TTL (<5m lead)
        },
      }),
    );
    expect(expiring.state).toBe("expiring");
    expect(expiring.recommendation.kind).toBe("handoff_before_expiry");
    expect(expiring.recommendation.highlightHandoff).toBe(true);
  });

  it("recommends handoff_cold and zero-cold-read option when cold + heavy context", () => {
    const res = evaluatePromptCacheAdvisor(
      makeInput({
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 156_000,
          usedPercentage: 78,
        },
        liveTokenUsage: {
          ...makeInput().liveTokenUsage!,
          promptCacheExpiresAt: "2026-12-13T10:15:00.000Z", // expired 15m ago
        },
      }),
    );
    expect(res.state).toBe("cold");
    expect(res.recommendation.kind).toBe("handoff_cold");
    expect(res.recommendation.highlightCompact).toBe(false);
    expect(res.recommendation.highlightHandoff).toBe(true);
    expect(res.recommendation.suggestZeroColdRead).toBe(true);
  });

  it("recommends keep_going when cold but context is light", () => {
    const res = evaluatePromptCacheAdvisor(
      makeInput({
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 18_000,
          usedPercentage: 9,
        },
        liveTokenUsage: {
          ...makeInput().liveTokenUsage!,
          usedTokens: 18_000,
          promptCacheExpiresAt: "2026-12-13T10:15:00.000Z",
        },
      }),
    );
    expect(res.state).toBe("cold");
    expect(res.loadTier).toBe("light");
    expect(res.recommendation.kind).toBe("keep_going");
  });

  it("handles Antigravity turns where tokenUsage is null and flags heavy Neon context at 270k", () => {
    const signals = extractLatestTurnCacheSignals(
      [
        {
          providerThreadId: "pt-1" as never,
          ordinal: 1,
          status: "completed",
          completedAt: "2026-12-13T10:27:00.000Z" as never,
          startedAt: "2026-12-13T10:26:30.000Z" as never,
          model: "gemini-4-neon-medium",
          tokenUsage: undefined,
          turnTokenUsage: {
            inputTokens: 74_166,
            cachedInputTokens: 62_063,
            cacheCreationTokens: 0,
            outputTokens: 2_071,
            reasoningTokens: 1_175,
            models: ["gemini-4-neon-medium"],
            usageScope: "main_agent",
            usageStatus: "complete",
            hasSubagents: false,
          } as never,
        },
      ],
      "pt-1",
    );

    const res = evaluatePromptCacheAdvisor(
      makeInput({
        provider: "antigravity",
        providerLabel: "Antigravity",
        selectedModel: "gemini-4-neon",
        liveTokenUsage: null,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 270_000,
          maxTokens: 1_048_576,
          usedPercentage: 25.7,
          autoCompactThreshold: null,
          updatedAt: "2026-12-13T10:27:00.000Z",
        },
        latestTurn: signals.latestTurn,
        earlierPromptCacheTtlMs: signals.earlierPromptCacheTtlMs,
        supportsNativeCompact: false,
      }),
    );

    expect(res.state).toBe("warm");
    expect(res.confidence).toBe("estimated");
    expect(res.loadTier).toBe("heavy");
    expect(res.lastCacheHitRatio).toBeCloseTo(62_063 / 74_166, 3);
    expect(res.recommendation.kind).toBe("handoff_before_expiry");
  });

  it("counts only completed compactions belonging to the active provider thread", () => {
    const count = countActiveThreadCompactions(
      [
        { item: { type: "compaction", status: "completed", providerThreadId: "pt-1" } },
        { item: { type: "compaction", status: "failed", providerThreadId: "pt-1" } },
        { item: { type: "compaction", status: "completed", providerThreadId: "pt-old" } },
        { item: { type: "compaction", status: "completed", providerThreadId: "pt-1" } },
        { item: { type: "assistant_message", status: "completed", providerThreadId: "pt-1" } },
      ],
      "pt-1",
    );
    expect(count).toBe(2);
  });

  it("extracts generated session-handoff Continuation Prompts and sets handoffReady", () => {
    const assistantReply = [
      "Wrote `.handoff/2026-12-13-1230-auth-fix.md` and `.handoff/LATEST.md`.",
      "",
      "```text",
      "Continue this task from the handoff at `.handoff/LATEST.md`.",
      "",
      "1. Read `.handoff/LATEST.md` in full and verify `git status --short` matches.",
      '2. Read only the files listed under "Files to Read First" before making edits.',
      "3. Respect all Hard Guardrails (especially: do not modify public API contracts).",
      "4. Immediate next step: update token validation in src/auth.ts.",
      "```",
    ].join("\n");

    const extracted = extractHandoffContinuationPrompt(assistantReply);
    expect(extracted.detected).toBe(true);
    expect(extracted.prompt).toContain("Continue this task from the handoff");

    // Ignores placeholder template text
    const templateOnly = [
      "```text",
      "Continue this task from the handoff at `<path/to/.handoff/LATEST.md>`.",
      "3. Respect all Hard Guardrails (especially: <echo #1 critical guardrail here>).",
      "```",
    ].join("\n");
    expect(extractHandoffContinuationPrompt(templateOnly).detected).toBe(false);
    expect(extractHandoffContinuationPrompt("Normal assistant message").prompt).toBe(
      DEFAULT_CONTINUE_FROM_HANDOFF_PROMPT,
    );

    const res = evaluatePromptCacheAdvisor(
      makeInput({
        latestAssistantText: assistantReply,
      }),
    );
    expect(res.handoffReady).toBe(true);
    expect(res.recommendation.kind).toBe("handoff_ready");
    expect(res.continuationPrompt).toBe(extracted.prompt);
  });

  it("flags invalidated cache when switching providers or models", () => {
    const res = evaluatePromptCacheAdvisor(
      makeInput({
        pendingProviderSwitch: true,
        contextWindow: {
          ...makeInput().contextWindow!,
          usedTokens: 90_000,
          usedPercentage: 45,
        },
      }),
    );
    expect(res.state).toBe("invalidated");
    expect(res.invalidationReason).toBe("provider_switch");
    expect(res.recommendation.kind).toBe("handoff_on_switch");
  });

  it("classifies context load according to the supplied model profile", () => {
    const neon = resolveModelContextProfile({
      model: "gemini-4-neon",
      provider: "antigravity",
      maxTokens: 1_048_576,
    });
    expect(
      classifyContextLoad({
        usedTokens: 120_000,
        usedPercentage: 11.4,
        autoCompactThreshold: null,
        profile: neon,
      }),
    ).toBe("smart");
    expect(
      classifyContextLoad({
        usedTokens: 210_000,
        usedPercentage: 20,
        autoCompactThreshold: null,
        profile: neon,
      }),
    ).toBe("watch");
    expect(
      classifyContextLoad({
        usedTokens: 270_000,
        usedPercentage: 25.7,
        autoCompactThreshold: null,
        profile: neon,
      }),
    ).toBe("heavy");
    expect(
      classifyContextLoad({
        usedTokens: 390_000,
        usedPercentage: 37.2,
        autoCompactThreshold: null,
        profile: neon,
      }),
    ).toBe("critical");
  });

  it("formats durations concisely", () => {
    expect(formatCacheDurationShort(45_000)).toBe("45s");
    expect(formatCacheDurationShort(258_000)).toBe("4m 18s");
    expect(formatCacheDurationShort(900_000)).toBe("15m");
    expect(formatCacheDurationShort(4_200_000)).toBe("1h 10m");
  });

  it("preserves thread title prefix with unique incrementing version suffix", () => {
    expect(buildNextVersionedThreadTitle("Fix OAuth refresh race")).toBe(
      "Fix OAuth refresh race (v2)",
    );
    expect(buildNextVersionedThreadTitle("Fix OAuth refresh race (v2)")).toBe(
      "Fix OAuth refresh race (v3)",
    );
    // Avoids colliding with existing versions in the same project
    expect(
      buildNextVersionedThreadTitle("Fix OAuth refresh race", [
        "Fix OAuth refresh race",
        "Fix OAuth refresh race (v2)",
        "Fix OAuth refresh race (v3)",
      ]),
    ).toBe("Fix OAuth refresh race (v4)");
    // Preserves legitimate version strings inside the prefix itself
    expect(buildNextVersionedThreadTitle("Add OAuth v2 flow")).toBe("Add OAuth v2 flow (v2)");
    expect(buildNextVersionedThreadTitle("Add OAuth v2 flow (v2)")).toBe("Add OAuth v2 flow (v3)");
    // Does not version untitled placeholder threads
    expect(buildNextVersionedThreadTitle("New thread")).toBeNull();
    expect(buildNextVersionedThreadTitle("   ")).toBeNull();
    expect(buildNextVersionedThreadTitle(null)).toBeNull();
  });
});
