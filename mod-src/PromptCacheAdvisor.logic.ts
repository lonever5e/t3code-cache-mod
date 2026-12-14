import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type {
  OrchestrationV2ProviderTurn,
  OrchestrationV2ProviderTurnTokenUsage,
  ProviderDriverKind,
} from "@t3tools/contracts";

export type CacheWarmthState =
  | "none"
  | "fresh"
  | "working"
  | "invalidated"
  | "warm"
  | "expiring"
  | "cold";

export type CacheConfidence = "exact" | "estimated";

export type ContextLoadTier = "light" | "smart" | "watch" | "heavy" | "critical";

export type AdvisorRecommendationKind =
  | "none"
  | "keep_going"
  | "compact_while_warm"
  | "handoff_after_compacts"
  | "handoff_before_expiry"
  | "handoff_cold"
  | "handoff_optional"
  | "handoff_on_switch"
  | "handoff_ready";

export type ModelContextProfileId =
  | "gpt6_astra_1m"
  | "gpt6_astra_272k"
  | "gpt6_sol_1m"
  | "gpt6_sol_272k"
  | "gpt6_terra_1m"
  | "gpt6_terra_272k"
  | "codex_1m"
  | "codex_272k"
  | "claude_opus_1m"
  | "claude_opus_200k"
  | "claude_sonnet_1m"
  | "claude_sonnet_200k"
  | "gemini4_carbon"
  | "gemini4_neon"
  | "gemini4_hydrogen"
  | "gemini_flash"
  | "fast_1m"
  | "fast_200k"
  | "default_1m"
  | "default_200k";

export interface ModelContextProfile {
  readonly id: ModelContextProfileId;
  /** Below this token count, cold-cache rebuild cost is tiny -> safe to keep going. */
  readonly coldQuotaWarnTokens: number;
  /** Upper bound of peak reasoning quality ("Smart Zone") for this model. */
  readonly smartMaxTokens: number;
  /** Token count where /compact (or warm Handoff on Antigravity) becomes recommended. */
  readonly compactAtTokens: number;
  /** Token count where context rot / auto-compact cliff makes Handoff strongly preferred. */
  readonly handoffAtTokens: number;
  /** Max /compact passes before recommending a clean Session Handoff instead of compacting again. */
  readonly maxCompactionsBeforeHandoff: number;
  /** Whether this profile assumes a >=500k context window. */
  readonly isLargeWindow: boolean;
}

export interface PromptCacheTurnSummary {
  readonly completedAt: string | null;
  readonly model: string | null;
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly promptCacheTtlMs: number | null;
  readonly promptCacheExpiresAt: string | null;
}

export interface ExtractedHandoffContinuation {
  readonly detected: boolean;
  readonly prompt: string;
}

export interface PromptCacheAdvisorInput {
  readonly provider: ProviderDriverKind | string | null;
  readonly providerLabel: string;
  readonly selectedModel: string | null;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly liveTokenUsage: OrchestrationV2ProviderTurnTokenUsage | null;
  readonly latestTurn: PromptCacheTurnSummary | null;
  readonly earlierPromptCacheTtlMs: number | null;
  /** Completed compaction count on the active provider thread. */
  readonly compactionCount?: number | undefined;
  /** Latest assistant message text (populated when idle) to detect generated handoff replies. */
  readonly latestAssistantText?: string | null | undefined;
  readonly isWorking: boolean;
  readonly pendingProviderSwitch: boolean;
  readonly freshSessionPending: boolean;
  readonly supportsNativeCompact: boolean;
  readonly ttlOverrideMs?: number | null;
  readonly nowMs: number;
}

export interface PromptCacheAdvisorResult {
  readonly state: CacheWarmthState;
  readonly confidence: CacheConfidence;
  readonly ttlMs: number;
  readonly ttlSource: "server_expires_at" | "server_ttl" | "user_override" | "provider_default";
  readonly lastActivityMs: number | null;
  readonly expiresAtMs: number | null;
  readonly remainingMs: number | null;
  readonly elapsedMs: number | null;
  readonly usedTokens: number;
  readonly maxTokens: number | null;
  readonly usedPercentage: number | null;
  readonly autoCompactThreshold: number | null;
  readonly lastCacheHitRatio: number | null;
  readonly lastCachedInputTokens: number | null;
  readonly lastInputTokens: number | null;
  readonly modelProfile: ModelContextProfile;
  readonly compactionCount: number;
  readonly compactionCapReached: boolean;
  readonly loadTier: ContextLoadTier;
  readonly invalidationReason: "provider_switch" | "model_switch" | null;
  readonly handoffReady: boolean;
  readonly continuationPrompt: string;
  readonly recommendation: {
    readonly kind: AdvisorRecommendationKind;
    readonly highlightCompact: boolean;
    readonly highlightHandoff: boolean;
    readonly suggestZeroColdRead: boolean;
  };
}

export interface ProviderTtlPreset {
  readonly id: string;
  readonly minutes: number;
  readonly ms: number;
  readonly hintKind?: "api" | "subscription";
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const PROVIDER_TTL_PRESETS: Record<string, ReadonlyArray<ProviderTtlPreset>> = {
  claudeAgent: [
    { id: "5m-api", minutes: 5, ms: 5 * MINUTE_MS, hintKind: "api" },
    { id: "1h-sub", minutes: 60, ms: HOUR_MS, hintKind: "subscription" },
  ],
  codex: [
    { id: "5m", minutes: 5, ms: 5 * MINUTE_MS },
    { id: "10m", minutes: 10, ms: 10 * MINUTE_MS },
    { id: "30m", minutes: 30, ms: 30 * MINUTE_MS },
    { id: "1h", minutes: 60, ms: HOUR_MS },
    { id: "24h", minutes: 24 * 60, ms: 24 * HOUR_MS },
  ],
  antigravity: [
    { id: "5m", minutes: 5, ms: 5 * MINUTE_MS },
    { id: "15m", minutes: 15, ms: 15 * MINUTE_MS },
    { id: "1h", minutes: 60, ms: HOUR_MS },
  ],
};

export const DEFAULT_TTL_PRESETS: ReadonlyArray<ProviderTtlPreset> = [
  { id: "5m", minutes: 5, ms: 5 * MINUTE_MS },
  { id: "15m", minutes: 15, ms: 15 * MINUTE_MS },
  { id: "1h", minutes: 60, ms: HOUR_MS },
];

export const HANDOFF_SKILL_PROMPT =
  "Use the session-handoff skill to generate a detailed, lossless handoff document in .handoff/LATEST.md and give me a copy-paste continuation prompt for a new session.";

export const ZERO_COLD_READ_HANDOFF_PROMPT =
  "Use the session-handoff skill in Cold-Start mode (--from-git) to inspect our current git status, diff, recent commits, and any existing .handoff/ files, write a clean .handoff/LATEST.md summary, and outline our next step.";

export const DEFAULT_CONTINUE_FROM_HANDOFF_PROMPT =
  "Continue this task from the handoff at `.handoff/LATEST.md`.\n\n" +
  "1. Read `.handoff/LATEST.md` in full and verify `git status --short` matches the recorded state.\n" +
  '2. Read only the files listed under "Files to Read First" before making edits.\n' +
  "3. Respect all Hard Guardrails and Decisions Locked, and do not retry Rejected Approaches.\n" +
  "4. Proceed directly to Step 1 of Strictly Sequential Next Steps (or ask if a blocking open question remains).";

/**
 * Resolves model-specific Smart Zone, Compact, Handoff, Cold-Quota, and Compaction-Cap
 * thresholds based on 2026 long-context (MRCR v2 / GraphWalks) and harness compaction behavior.
 */
export function resolveModelContextProfile(input: {
  readonly model: string | null | undefined;
  readonly provider: string | null | undefined;
  readonly maxTokens: number | null | undefined;
}): ModelContextProfile {
  const model = (input.model ?? "").trim().toLowerCase();
  const provider = (input.provider ?? "").trim().toLowerCase();
  const maxTokens = input.maxTokens ?? null;
  const hasExplicit1mTag = /\[1m\]|-1m\b|1m\b/.test(model);
  const isLargeWindow =
    hasExplicit1mTag ||
    (maxTokens !== null
      ? maxTokens >= 500_000
      : provider === "antigravity" || /gemini/.test(model));

  // OpenAI GPT-6 Astra (highest MRCR v2 recall + Codex server-side encrypted compaction)
  if (/astra/.test(model)) {
    return isLargeWindow
      ? {
          id: "gpt6_astra_1m",
          coldQuotaWarnTokens: 120_000,
          smartMaxTokens: 250_000,
          compactAtTokens: 320_000,
          handoffAtTokens: 480_000,
          maxCompactionsBeforeHandoff: 4,
          isLargeWindow: true,
        }
      : {
          id: "gpt6_astra_272k",
          coldQuotaWarnTokens: 80_000,
          smartMaxTokens: 130_000,
          compactAtTokens: 165_000,
          handoffAtTokens: 215_000,
          maxCompactionsBeforeHandoff: 4,
          isLargeWindow: false,
        };
  }

  // Google Gemini 4 Carbon (deep long-horizon flagship, 1M unified context)
  if (/carbon/.test(model)) {
    return {
      id: "gemini4_carbon",
      coldQuotaWarnTokens: 100_000,
      smartMaxTokens: 250_000,
      compactAtTokens: 320_000,
      handoffAtTokens: 450_000,
      maxCompactionsBeforeHandoff: 2,
      isLargeWindow: true,
    };
  }

  // Google Gemini 4 Neon (balanced coding flagship, 1M unified context, GraphWalks 95.2%)
  if (/neon/.test(model)) {
    return {
      id: "gemini4_neon",
      coldQuotaWarnTokens: 80_000,
      smartMaxTokens: 200_000,
      compactAtTokens: 260_000,
      handoffAtTokens: 380_000,
      maxCompactionsBeforeHandoff: 2,
      isLargeWindow: true,
    };
  }

  // Google Gemini 4 Hydrogen / Flash (high-velocity worker tier)
  if (/hydrogen|flash/.test(model)) {
    return {
      id: /hydrogen/.test(model) ? "gemini4_hydrogen" : "gemini_flash",
      coldQuotaWarnTokens: 65_000,
      smartMaxTokens: 120_000,
      compactAtTokens: 180_000,
      handoffAtTokens: 260_000,
      maxCompactionsBeforeHandoff: 2,
      isLargeWindow: true,
    };
  }

  // Anthropic Claude Opus (5.5 / 4.8 / 4.7 / 4.6 — 2-compact summary drift cap)
  if (/opus/.test(model)) {
    return isLargeWindow
      ? {
          id: "claude_opus_1m",
          coldQuotaWarnTokens: 100_000,
          smartMaxTokens: 200_000,
          compactAtTokens: 280_000,
          handoffAtTokens: 380_000,
          maxCompactionsBeforeHandoff: 2,
          isLargeWindow: true,
        }
      : {
          id: "claude_opus_200k",
          coldQuotaWarnTokens: 50_000,
          smartMaxTokens: 80_000,
          compactAtTokens: 120_000,
          handoffAtTokens: 155_000,
          maxCompactionsBeforeHandoff: 2,
          isLargeWindow: false,
        };
  }

  // Anthropic Claude Sonnet (5.5 / 4.7 / 4.6 — tighter effective attention floor than Opus)
  if (/sonnet/.test(model)) {
    return isLargeWindow
      ? {
          id: "claude_sonnet_1m",
          coldQuotaWarnTokens: 85_000,
          smartMaxTokens: 150_000,
          compactAtTokens: 220_000,
          handoffAtTokens: 320_000,
          maxCompactionsBeforeHandoff: 2,
          isLargeWindow: true,
        }
      : {
          id: "claude_sonnet_200k",
          coldQuotaWarnTokens: 45_000,
          smartMaxTokens: 70_000,
          compactAtTokens: 105_000,
          handoffAtTokens: 145_000,
          maxCompactionsBeforeHandoff: 2,
          isLargeWindow: false,
        };
  }

  // Lightweight / fast models (Claude Haiku, GPT mini / nano)
  if (/haiku|mini|nano/.test(model)) {
    return isLargeWindow
      ? {
          id: "fast_1m",
          coldQuotaWarnTokens: 60_000,
          smartMaxTokens: 100_000,
          compactAtTokens: 160_000,
          handoffAtTokens: 240_000,
          maxCompactionsBeforeHandoff: 1,
          isLargeWindow: true,
        }
      : {
          id: "fast_200k",
          coldQuotaWarnTokens: 40_000,
          smartMaxTokens: 60_000,
          compactAtTokens: 95_000,
          handoffAtTokens: 130_000,
          maxCompactionsBeforeHandoff: 1,
          isLargeWindow: false,
        };
  }

  // OpenAI GPT-6 Sol / Terra & GPT-5.x Codex (Codex encrypted compaction, tighter MRCR than Astra)
  if (/sol|terra|gpt-6|gpt-5|codex/.test(model) || provider === "codex") {
    const id: ModelContextProfileId = /sol/.test(model)
      ? isLargeWindow
        ? "gpt6_sol_1m"
        : "gpt6_sol_272k"
      : /terra/.test(model)
        ? isLargeWindow
          ? "gpt6_terra_1m"
          : "gpt6_terra_272k"
        : isLargeWindow
          ? "codex_1m"
          : "codex_272k";
    return isLargeWindow
      ? {
          id,
          coldQuotaWarnTokens: 100_000,
          smartMaxTokens: 180_000,
          compactAtTokens: 250_000,
          handoffAtTokens: 380_000,
          maxCompactionsBeforeHandoff: 3,
          isLargeWindow: true,
        }
      : {
          id,
          coldQuotaWarnTokens: 70_000,
          smartMaxTokens: 110_000,
          compactAtTokens: 145_000,
          handoffAtTokens: 195_000,
          maxCompactionsBeforeHandoff: 3,
          isLargeWindow: false,
        };
  }

  // Generic fallback scaled by context window size
  return isLargeWindow
    ? {
        id: "default_1m",
        coldQuotaWarnTokens: 80_000,
        smartMaxTokens: 160_000,
        compactAtTokens: 240_000,
        handoffAtTokens: 350_000,
        maxCompactionsBeforeHandoff: 2,
        isLargeWindow: true,
      }
    : {
        id: "default_200k",
        coldQuotaWarnTokens: 45_000,
        smartMaxTokens: 75_000,
        compactAtTokens: 110_000,
        handoffAtTokens: 150_000,
        maxCompactionsBeforeHandoff: 2,
        isLargeWindow: false,
      };
}

export function defaultPromptCacheTtlMs(provider: string | null): number {
  switch (provider) {
    case "claudeAgent":
      // Claude Pro/Max subscriptions report 1h TTL explicitly on cache writes;
      // fall back to conservative 5m only when server hasn't reported a TTL yet.
      return 5 * MINUTE_MS;
    case "codex":
      // OpenAI in-memory cache stays warm ~5-10m under load (up to ~30m-1h off-peak).
      return 10 * MINUTE_MS;
    case "antigravity":
      // Gemini implicit caching minimum guaranteed TTL is 5 minutes.
      return 5 * MINUTE_MS;
    default:
      return 5 * MINUTE_MS;
  }
}

export function expiringLeadMsForTtl(ttlMs: number): number {
  if (ttlMs >= 30 * MINUTE_MS) return 5 * MINUTE_MS;
  if (ttlMs >= 10 * MINUTE_MS) return 2 * MINUTE_MS;
  return 90_000;
}

export function presetsForProvider(provider: string | null): ReadonlyArray<ProviderTtlPreset> {
  if (provider && provider in PROVIDER_TTL_PRESETS) {
    return PROVIDER_TTL_PRESETS[provider]!;
  }
  return DEFAULT_TTL_PRESETS;
}

function parseTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Extracts the latest completed/usable turn summary and any prior explicit promptCacheTtlMs
 * on the active provider thread. Reading both `tokenUsage` and `turnTokenUsage` ensures
 * providers like Antigravity (which populate `turnTokenUsage` while leaving `tokenUsage` null)
 * still expose exact cache hit counts and turn completion timestamps.
 */
export function extractLatestTurnCacheSignals(
  turns: ReadonlyArray<
    Pick<
      OrchestrationV2ProviderTurn,
      | "providerThreadId"
      | "ordinal"
      | "status"
      | "completedAt"
      | "startedAt"
      | "model"
      | "tokenUsage"
      | "turnTokenUsage"
    >
  >,
  activeProviderThreadId: string | null | undefined,
): {
  readonly latestTurn: PromptCacheTurnSummary | null;
  readonly earlierPromptCacheTtlMs: number | null;
} {
  let latestTurn: PromptCacheTurnSummary | null = null;
  let latestOrder = -Infinity;
  let earlierPromptCacheTtlMs: number | null = null;
  let earlierTtlOrder = -Infinity;

  for (const turn of turns) {
    if (activeProviderThreadId != null && turn.providerThreadId !== activeProviderThreadId) {
      continue;
    }

    const ttl = turn.tokenUsage?.promptCacheTtlMs ?? null;
    if (ttl !== null && ttl > 0 && turn.ordinal >= earlierTtlOrder) {
      earlierPromptCacheTtlMs = ttl;
      earlierTtlOrder = turn.ordinal;
    }

    const completedAt =
      turn.completedAt != null ? String(turn.completedAt) : (turn.tokenUsage?.updatedAt ?? null);
    if (
      completedAt === null &&
      turn.tokenUsage === undefined &&
      turn.turnTokenUsage === undefined
    ) {
      continue;
    }

    if (turn.ordinal >= latestOrder) {
      latestOrder = turn.ordinal;
      latestTurn = {
        completedAt,
        model: turn.model ?? null,
        inputTokens: turn.tokenUsage?.inputTokens ?? turn.turnTokenUsage?.inputTokens ?? null,
        cachedInputTokens:
          turn.tokenUsage?.cachedInputTokens ?? turn.turnTokenUsage?.cachedInputTokens ?? null,
        promptCacheTtlMs: turn.tokenUsage?.promptCacheTtlMs ?? null,
        promptCacheExpiresAt: turn.tokenUsage?.promptCacheExpiresAt ?? null,
      };
    }
  }

  return { latestTurn, earlierPromptCacheTtlMs };
}

/** Counts completed compactions on the active provider thread so the advisor tracks summary drift. */
export function countActiveThreadCompactions(
  entries: ReadonlyArray<{
    readonly item: {
      readonly type: string;
      readonly status?: string | undefined;
      readonly providerThreadId?: string | null | undefined;
    };
  }>,
  activeProviderThreadId: string | null | undefined,
): number {
  let count = 0;
  for (const { item } of entries) {
    if (item.type !== "compaction" || item.status !== "completed") continue;
    if (
      activeProviderThreadId != null &&
      item.providerThreadId != null &&
      item.providerThreadId !== activeProviderThreadId
    ) {
      continue;
    }
    count += 1;
  }
  return count;
}

const FENCED_CODE_BLOCK_REGEX = /```(?:text|txt|markdown|md|prompt)?[ \t]*\r?\n([\s\S]*?)```/gi;
const CONTINUATION_TEMPLATE_PLACEHOLDER_REGEX =
  /<path\/to\/\.handoff|<echo #1 critical guardrail|<1-sentence concrete/i;

/**
 * Extracts a ready-to-paste Continuation Prompt from the latest assistant reply if it looks like
 * a completed `session-handoff` output; otherwise returns a clean `.handoff/LATEST.md` fallback.
 */
export function extractHandoffContinuationPrompt(
  latestAssistantText: string | null | undefined,
): ExtractedHandoffContinuation {
  if (!latestAssistantText || latestAssistantText.trim().length === 0) {
    return { detected: false, prompt: DEFAULT_CONTINUE_FROM_HANDOFF_PROMPT };
  }

  let matchedPrompt: string | null = null;
  for (const match of latestAssistantText.matchAll(FENCED_CODE_BLOCK_REGEX)) {
    const body = (match[1] ?? "").trim();
    if (body.length < 40 || body.length > 6_000) continue;
    if (CONTINUATION_TEMPLATE_PLACEHOLDER_REGEX.test(body)) continue;

    const startsLikeContinuation = /^(?:continue|resume)\b[\s\S]{0,160}(?:\.handoff|handoff)/i.test(
      body,
    );
    const hasHandoffFileAnchor = /\.handoff\/[^\s`"')]+/i.test(body);
    const hasProtocolCues =
      /files to read first|hard guardrails|decisions locked|strictly sequential next steps|git status/i.test(
        body,
      );

    if (startsLikeContinuation || (hasHandoffFileAnchor && hasProtocolCues)) {
      // Prefer the last matching block since the Continuation Prompt is printed at the end.
      matchedPrompt = body;
    }
  }

  if (matchedPrompt !== null) {
    return { detected: true, prompt: matchedPrompt };
  }
  return { detected: false, prompt: DEFAULT_CONTINUE_FROM_HANDOFF_PROMPT };
}

export function classifyContextLoad(input: {
  readonly usedTokens: number;
  readonly usedPercentage: number | null;
  readonly autoCompactThreshold: number | null;
  readonly profile: ModelContextProfile;
}): ContextLoadTier {
  const { usedTokens, usedPercentage, autoCompactThreshold, profile } = input;
  const nearAutoCompact =
    autoCompactThreshold !== null &&
    autoCompactThreshold > 0 &&
    usedTokens >= autoCompactThreshold * 0.85;
  const approachingAutoCompact =
    autoCompactThreshold !== null &&
    autoCompactThreshold > 0 &&
    usedTokens >= autoCompactThreshold * 0.72;

  const criticalPct = profile.isLargeWindow ? 60 : 78;
  const heavyPct = profile.isLargeWindow ? 45 : 60;
  const watchPct = profile.isLargeWindow ? 32 : 45;

  if (
    nearAutoCompact ||
    usedTokens >= profile.handoffAtTokens ||
    (usedPercentage !== null && usedPercentage >= criticalPct)
  ) {
    return "critical";
  }
  if (
    approachingAutoCompact ||
    usedTokens >= profile.compactAtTokens ||
    (usedPercentage !== null && usedPercentage >= heavyPct)
  ) {
    return "heavy";
  }
  if (
    usedTokens >= profile.smartMaxTokens ||
    (usedPercentage !== null && usedPercentage >= watchPct)
  ) {
    return "watch";
  }
  if (usedTokens >= profile.coldQuotaWarnTokens) {
    return "smart";
  }
  return "light";
}

function normalizeModelId(model: string | null | undefined): string | null {
  if (!model) return null;
  return model.trim().toLowerCase();
}

export function evaluatePromptCacheAdvisor(
  input: PromptCacheAdvisorInput,
): PromptCacheAdvisorResult {
  const usedTokens = Math.max(
    0,
    input.contextWindow?.usedTokens ?? input.liveTokenUsage?.usedTokens ?? 0,
  );
  const maxTokens = input.contextWindow?.maxTokens ?? input.liveTokenUsage?.maxTokens ?? null;
  const usedPercentage =
    input.contextWindow?.usedPercentage ??
    (maxTokens !== null && maxTokens > 0 ? Math.min(100, (usedTokens / maxTokens) * 100) : null);
  const autoCompactThreshold =
    input.contextWindow?.autoCompactThreshold ?? input.liveTokenUsage?.autoCompactThreshold ?? null;

  const lastInputTokens =
    input.latestTurn?.inputTokens ??
    input.liveTokenUsage?.inputTokens ??
    input.contextWindow?.inputTokens ??
    null;
  const lastCachedInputTokens =
    input.latestTurn?.cachedInputTokens ??
    input.liveTokenUsage?.cachedInputTokens ??
    input.contextWindow?.cachedInputTokens ??
    null;
  const lastCacheHitRatio =
    lastInputTokens !== null && lastInputTokens > 0 && lastCachedInputTokens !== null
      ? Math.max(0, Math.min(1, lastCachedInputTokens / lastInputTokens))
      : null;

  const modelProfile = resolveModelContextProfile({
    model: input.selectedModel ?? input.latestTurn?.model,
    provider: input.provider,
    maxTokens,
  });

  const compactionCount = Math.max(0, input.compactionCount ?? 0);
  const compactionCapReached = compactionCount >= modelProfile.maxCompactionsBeforeHandoff;

  const loadTier = classifyContextLoad({
    usedTokens,
    usedPercentage,
    autoCompactThreshold,
    profile: modelProfile,
  });

  const lastActivityMs =
    parseTimestampMs(input.latestTurn?.completedAt) ??
    parseTimestampMs(input.liveTokenUsage?.updatedAt) ??
    parseTimestampMs(input.contextWindow?.updatedAt);

  const userOverride =
    input.ttlOverrideMs != null && Number.isFinite(input.ttlOverrideMs) && input.ttlOverrideMs > 0
      ? input.ttlOverrideMs
      : null;
  const serverExpiresAtMs =
    parseTimestampMs(input.liveTokenUsage?.promptCacheExpiresAt) ??
    parseTimestampMs(input.latestTurn?.promptCacheExpiresAt);
  const serverTtlMs =
    input.liveTokenUsage?.promptCacheTtlMs ??
    input.latestTurn?.promptCacheTtlMs ??
    input.earlierPromptCacheTtlMs ??
    null;

  let ttlMs: number;
  let ttlSource: PromptCacheAdvisorResult["ttlSource"];
  let confidence: CacheConfidence;
  let expiresAtMs: number | null = null;

  if (userOverride !== null) {
    ttlMs = userOverride;
    ttlSource = "user_override";
    confidence = "estimated";
    expiresAtMs = lastActivityMs !== null ? lastActivityMs + ttlMs : null;
  } else if (serverExpiresAtMs !== null) {
    ttlMs = serverTtlMs ?? defaultPromptCacheTtlMs(input.provider);
    ttlSource = "server_expires_at";
    confidence = "exact";
    expiresAtMs = serverExpiresAtMs;
  } else if (serverTtlMs !== null && serverTtlMs > 0) {
    ttlMs = serverTtlMs;
    ttlSource = "server_ttl";
    confidence = "exact";
    expiresAtMs = lastActivityMs !== null ? lastActivityMs + ttlMs : null;
  } else {
    ttlMs = defaultPromptCacheTtlMs(input.provider);
    ttlSource = "provider_default";
    confidence = "estimated";
    expiresAtMs = lastActivityMs !== null ? lastActivityMs + ttlMs : null;
  }

  const elapsedMs = lastActivityMs !== null ? Math.max(0, input.nowMs - lastActivityMs) : null;
  const remainingMs = expiresAtMs !== null ? expiresAtMs - input.nowMs : null;

  const prevModel = normalizeModelId(input.latestTurn?.model);
  const nextModel = normalizeModelId(input.selectedModel);
  const modelChanged =
    prevModel !== null &&
    nextModel !== null &&
    prevModel !== nextModel &&
    !prevModel.startsWith(`${nextModel}-`) &&
    !nextModel.startsWith(`${prevModel}-`);

  const invalidationReason: PromptCacheAdvisorResult["invalidationReason"] =
    input.pendingProviderSwitch ? "provider_switch" : modelChanged ? "model_switch" : null;

  let state: CacheWarmthState;
  if (input.freshSessionPending) {
    state = "fresh";
  } else if (lastActivityMs === null && usedTokens === 0) {
    state = "none";
  } else if (input.isWorking) {
    state = "working";
  } else if (invalidationReason !== null) {
    state = "invalidated";
  } else if (remainingMs === null) {
    state = "none";
  } else if (remainingMs <= 0) {
    state = "cold";
  } else if (remainingMs <= expiringLeadMsForTtl(ttlMs)) {
    state = "expiring";
  } else {
    state = "warm";
  }

  const extractedHandoff =
    !input.isWorking && !input.freshSessionPending
      ? extractHandoffContinuationPrompt(input.latestAssistantText)
      : { detected: false, prompt: DEFAULT_CONTINUE_FROM_HANDOFF_PROMPT };
  const handoffReady =
    extractedHandoff.detected && state !== "none" && state !== "fresh" && state !== "working";

  const recommendation = resolveRecommendation({
    state,
    loadTier,
    supportsNativeCompact: input.supportsNativeCompact,
    compactionCapReached,
    handoffReady,
  });

  return {
    state,
    confidence,
    ttlMs,
    ttlSource,
    lastActivityMs,
    expiresAtMs,
    remainingMs,
    elapsedMs,
    usedTokens,
    maxTokens,
    usedPercentage,
    autoCompactThreshold,
    lastCacheHitRatio,
    lastCachedInputTokens,
    lastInputTokens,
    modelProfile,
    compactionCount,
    compactionCapReached,
    loadTier,
    invalidationReason,
    handoffReady,
    continuationPrompt: extractedHandoff.prompt,
    recommendation,
  };
}

function resolveRecommendation(input: {
  readonly state: CacheWarmthState;
  readonly loadTier: ContextLoadTier;
  readonly supportsNativeCompact: boolean;
  readonly compactionCapReached: boolean;
  readonly handoffReady: boolean;
}): PromptCacheAdvisorResult["recommendation"] {
  const { state, loadTier, supportsNativeCompact, compactionCapReached, handoffReady } = input;

  if (state === "none" || state === "fresh" || state === "working") {
    return {
      kind: "none",
      highlightCompact: false,
      highlightHandoff: false,
      suggestZeroColdRead: false,
    };
  }

  if (handoffReady) {
    return {
      kind: "handoff_ready",
      highlightCompact: false,
      highlightHandoff: true,
      suggestZeroColdRead: false,
    };
  }

  if (state === "invalidated") {
    if (loadTier === "light") {
      return {
        kind: "keep_going",
        highlightCompact: false,
        highlightHandoff: false,
        suggestZeroColdRead: false,
      };
    }
    return {
      kind: "handoff_on_switch",
      highlightCompact: false,
      highlightHandoff: true,
      suggestZeroColdRead: false,
    };
  }

  if (state === "warm") {
    if (loadTier === "light" || loadTier === "smart" || loadTier === "watch") {
      return {
        kind: "keep_going",
        highlightCompact: false,
        highlightHandoff: false,
        suggestZeroColdRead: false,
      };
    }
    if (supportsNativeCompact && compactionCapReached) {
      return {
        kind: "handoff_after_compacts",
        highlightCompact: false,
        highlightHandoff: true,
        suggestZeroColdRead: false,
      };
    }
    if (supportsNativeCompact) {
      return {
        kind: "compact_while_warm",
        highlightCompact: true,
        highlightHandoff: true,
        suggestZeroColdRead: false,
      };
    }
    return {
      kind: "handoff_before_expiry",
      highlightCompact: false,
      highlightHandoff: true,
      suggestZeroColdRead: false,
    };
  }

  if (state === "expiring") {
    if (loadTier === "heavy" || loadTier === "critical") {
      if (supportsNativeCompact && compactionCapReached) {
        return {
          kind: "handoff_after_compacts",
          highlightCompact: false,
          highlightHandoff: true,
          suggestZeroColdRead: false,
        };
      }
      return {
        kind: "handoff_before_expiry",
        highlightCompact: supportsNativeCompact,
        highlightHandoff: true,
        suggestZeroColdRead: false,
      };
    }
    if (loadTier === "watch") {
      return {
        kind: "handoff_before_expiry",
        highlightCompact: supportsNativeCompact && !compactionCapReached,
        highlightHandoff: true,
        suggestZeroColdRead: false,
      };
    }
    return {
      kind: "keep_going",
      highlightCompact: false,
      highlightHandoff: false,
      suggestZeroColdRead: false,
    };
  }

  // state === "cold"
  if (loadTier === "light") {
    return {
      kind: "keep_going",
      highlightCompact: false,
      highlightHandoff: false,
      suggestZeroColdRead: false,
    };
  }
  if (loadTier === "smart" || loadTier === "watch") {
    return {
      kind: "handoff_optional",
      highlightCompact: false,
      highlightHandoff: loadTier === "watch",
      suggestZeroColdRead: false,
    };
  }
  return {
    kind: "handoff_cold",
    highlightCompact: false,
    highlightHandoff: true,
    suggestZeroColdRead: true,
  };
}

export function formatCacheDurationShort(ms: number): string {
  const clamped = Math.max(0, Math.round(ms / 1000));
  if (clamped < 60) return `${clamped}s`;
  const totalMinutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  if (totalMinutes < 60) {
    return totalMinutes < 10 && seconds > 0 ? `${totalMinutes}m ${seconds}s` : `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(tokens);
}

const VERSIONED_THREAD_TITLE_SUFFIX_REGEX = /\s*\(v(\d+)\)\s*$/i;

function parseVersionedThreadTitle(rawTitle: string): {
  readonly base: string;
  readonly version: number;
} {
  const trimmed = rawTitle.trim();
  const match = VERSIONED_THREAD_TITLE_SUFFIX_REGEX.exec(trimmed);
  if (!match) {
    return { base: trimmed, version: 1 };
  }
  const base = trimmed.slice(0, match.index).trim();
  const parsedVersion = Number.parseInt(match[1] ?? "1", 10);
  if (base.length === 0 || !Number.isFinite(parsedVersion) || parsedVersion < 1) {
    return { base: trimmed, version: 1 };
  }
  return { base, version: parsedVersion };
}

/**
 * Builds the next unique versioned title when continuing a settled thread (e.g.
 * "Fix OAuth race" -> "Fix OAuth race (v2)" -> "Fix OAuth race (v3)").
 * Returns null if the source thread has no real title yet (blank or "New thread").
 */
export function buildNextVersionedThreadTitle(
  sourceTitle: string | null | undefined,
  existingProjectTitles: ReadonlyArray<string> = [],
): string | null {
  const trimmed = (sourceTitle ?? "").trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === "new thread") {
    return null;
  }

  const { base, version } = parseVersionedThreadTitle(trimmed);
  if (base.length === 0 || base.toLowerCase() === "new thread") {
    return null;
  }

  const normalizedBase = base.toLowerCase();
  let highestVersion = version;
  for (const existing of existingProjectTitles) {
    const candidate = parseVersionedThreadTitle(existing);
    if (candidate.base.toLowerCase() === normalizedBase) {
      highestVersion = Math.max(highestVersion, candidate.version);
    }
  }

  return `${base} (v${highestVersion + 1})`;
}
