import { T, useGT, Var } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ClipboardCopyIcon,
  CornerDownLeftIcon,
  FlameIcon,
  RotateCcwIcon,
  ShieldCheckIcon,
  SnowflakeIcon,
  TimerIcon,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cn } from "../../lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  evaluatePromptCacheAdvisor,
  formatCacheDurationShort,
  formatCompactTokens,
  HANDOFF_SKILL_PROMPT,
  presetsForProvider,
  ZERO_COLD_READ_HANDOFF_PROMPT,
  type ContextLoadTier,
  type ModelContextProfileId,
  type PromptCacheAdvisorInput,
  type PromptCacheAdvisorResult,
  type ProviderTtlPreset,
} from "./PromptCacheAdvisor.logic";

const TTL_OVERRIDES_STORAGE_KEY = "t3code.mod.promptCacheTtlOverrides.v1";
const TTL_OVERRIDES_EVENT = "t3code-cache-ttl-overrides-changed";

export type PromptCacheAdvisorSignal = Omit<PromptCacheAdvisorInput, "nowMs" | "ttlOverrideMs">;

let cachedOverridesRaw: string | null | undefined;
let cachedOverridesValue: Readonly<Record<string, number>> = {};

function readTtlOverridesSnapshot(): Readonly<Record<string, number>> {
  if (typeof window === "undefined") return cachedOverridesValue;
  try {
    const raw = window.localStorage.getItem(TTL_OVERRIDES_STORAGE_KEY);
    if (raw === cachedOverridesRaw) return cachedOverridesValue;
    cachedOverridesRaw = raw;
    if (!raw) {
      cachedOverridesValue = {};
      return cachedOverridesValue;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedOverridesValue = {};
      return cachedOverridesValue;
    }
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        out[key] = value;
      }
    }
    cachedOverridesValue = out;
    return cachedOverridesValue;
  } catch {
    return cachedOverridesValue;
  }
}

function subscribeTtlOverrides(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(TTL_OVERRIDES_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(TTL_OVERRIDES_EVENT, onStoreChange);
  };
}

function writeTtlOverride(providerKey: string, ms: number | null): void {
  if (typeof window === "undefined") return;
  try {
    const next: Record<string, number> = { ...readTtlOverridesSnapshot() };
    if (ms === null) {
      delete next[providerKey];
    } else {
      next[providerKey] = ms;
    }
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(TTL_OVERRIDES_STORAGE_KEY, serialized);
    cachedOverridesRaw = serialized;
    cachedOverridesValue = next;
    window.dispatchEvent(new CustomEvent(TTL_OVERRIDES_EVENT));
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

function usePromptCacheEvaluation(
  signal: PromptCacheAdvisorSignal | null | undefined,
  fastTick: boolean,
): {
  readonly result: PromptCacheAdvisorResult | null;
  readonly overrideMs: number | null;
  readonly setOverrideMs: (ms: number | null) => void;
} {
  const overrides = useSyncExternalStore(
    subscribeTtlOverrides,
    readTtlOverridesSnapshot,
    () => cachedOverridesValue,
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const providerKey = signal?.provider ?? null;
  const overrideMs = providerKey !== null ? (overrides[providerKey] ?? null) : null;

  const result = signal
    ? evaluatePromptCacheAdvisor({
        ...signal,
        ttlOverrideMs: overrideMs,
        nowMs,
      })
    : null;

  const shouldTick = signal != null && result?.state !== "none" && result?.state !== "fresh";
  const tickIntervalMs =
    fastTick ||
    result?.state === "expiring" ||
    (result?.state === "warm" && (result.remainingMs ?? Infinity) <= 10 * 60_000)
      ? 1_000
      : 10_000;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives a wall-clock interval timer for the live cache expiry countdown
  useEffect(() => {
    if (!shouldTick) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
      }
    }, tickIntervalMs);
    return () => window.clearInterval(id);
  }, [shouldTick, tickIntervalMs]);

  const setOverrideMs = (ms: number | null) => {
    if (!providerKey) return;
    writeTtlOverride(providerKey, ms);
    setNowMs(Date.now());
  };

  return { result, overrideMs, setOverrideMs };
}

function useModelProfileLabel(id: ModelContextProfileId | undefined): string {
  const gt = useGT();
  switch (id) {
    case "gpt6_astra_1m":
      return gt`GPT-6 Astra (1M)`;
    case "gpt6_astra_272k":
      return gt`GPT-6 Astra (272k)`;
    case "gpt6_sol_1m":
      return gt`GPT-6 Sol (1M)`;
    case "gpt6_sol_272k":
      return gt`GPT-6 Sol (272k)`;
    case "gpt6_terra_1m":
      return gt`GPT-6 Terra (1M)`;
    case "gpt6_terra_272k":
      return gt`GPT-6 Terra (272k)`;
    case "codex_1m":
      return gt`Codex (1M)`;
    case "codex_272k":
      return gt`Codex (272k)`;
    case "claude_opus_1m":
      return gt`Claude Opus (1M)`;
    case "claude_opus_200k":
      return gt`Claude Opus (200k)`;
    case "claude_sonnet_1m":
      return gt`Claude Sonnet (1M)`;
    case "claude_sonnet_200k":
      return gt`Claude Sonnet (200k)`;
    case "gemini4_carbon":
      return gt`Gemini 4 Carbon`;
    case "gemini4_neon":
      return gt`Gemini 4 Neon`;
    case "gemini4_hydrogen":
      return gt`Gemini 4 Hydrogen`;
    case "gemini_flash":
      return gt`Gemini Flash`;
    case "fast_1m":
      return gt`Fast Model (1M)`;
    case "fast_200k":
      return gt`Fast Model`;
    case "default_1m":
      return gt`1M Context Model`;
    case "default_200k":
    default:
      return gt`Standard Context Model`;
  }
}

function useLoadTierLabel(tier: ContextLoadTier): string {
  const gt = useGT();
  switch (tier) {
    case "light":
      return gt`Light`;
    case "smart":
      return gt`Smart Zone`;
    case "watch":
      return gt`Watch`;
    case "heavy":
      return gt`Heavy`;
    case "critical":
      return gt`Rot / Critical`;
  }
}

function usePillPresentation(result: PromptCacheAdvisorResult | null): {
  readonly label: string;
  readonly dotClass: string;
  readonly buttonClass: string;
  readonly icon: "warm" | "expiring" | "cold" | "fresh" | "ready";
} {
  const gt = useGT();
  if (!result) {
    return {
      label: "",
      dotClass: "bg-muted-foreground",
      buttonClass: "text-muted-foreground",
      icon: "cold",
    };
  }

  if (result.handoffReady) {
    return {
      label: gt`Handoff ready`,
      dotClass: "bg-success",
      buttonClass: "text-success bg-success/12 hover:bg-success/20 border-success/30",
      icon: "ready",
    };
  }

  const prefix = result.confidence === "estimated" ? "~" : "";

  switch (result.state) {
    case "working":
      return {
        label: gt`Cache live`,
        dotClass: "bg-success animate-pulse",
        buttonClass: "text-muted-foreground hover:text-foreground",
        icon: "warm",
      };
    case "fresh":
      return {
        label: gt`Fresh context`,
        dotClass: "bg-info",
        buttonClass: "text-info",
        icon: "fresh",
      };
    case "warm": {
      const duration =
        result.remainingMs !== null
          ? `${prefix}${formatCacheDurationShort(result.remainingMs)}`
          : "";
      const compactWarm = result.recommendation.kind === "compact_while_warm";
      const handoffWarm =
        result.recommendation.kind === "handoff_after_compacts" ||
        result.recommendation.kind === "handoff_before_expiry";

      if (handoffWarm) {
        return {
          label: duration ? gt`Warm ${{ duration }} · Handoff` : gt`Warm · Handoff`,
          dotClass: "bg-warning",
          buttonClass: "text-warning bg-warning-surface hover:bg-warning/15 border-warning/25",
          icon: "warm",
        };
      }
      if (compactWarm) {
        return {
          label: duration ? gt`Warm ${{ duration }} · Compact?` : gt`Warm · Compact?`,
          dotClass: "bg-warning",
          buttonClass: "text-warning bg-warning-surface hover:bg-warning/15",
          icon: "warm",
        };
      }
      return {
        label: duration ? gt`Warm ${{ duration }}` : gt`Warm`,
        dotClass: "bg-success",
        buttonClass: "text-success bg-success/10 hover:bg-success/15",
        icon: "warm",
      };
    }
    case "expiring": {
      const duration =
        result.remainingMs !== null
          ? `${prefix}${formatCacheDurationShort(result.remainingMs)}`
          : "";
      return {
        label: duration ? gt`Expiring ${{ duration }}` : gt`Expiring`,
        dotClass: "bg-warning animate-pulse",
        buttonClass: "text-warning bg-warning-surface hover:bg-warning/20 border-warning/30",
        icon: "expiring",
      };
    }
    case "invalidated":
      return {
        label: gt`Cold · Switch`,
        dotClass: "bg-info",
        buttonClass: "text-info bg-info/10 hover:bg-info/15 border-info/25",
        icon: "cold",
      };
    case "cold": {
      const needsHandoff = result.recommendation.kind === "handoff_cold";
      const tokens = result.usedTokens > 0 ? formatCompactTokens(result.usedTokens) : "";
      return {
        label: needsHandoff ? gt`Cold · Handoff` : tokens ? gt`Cold · ${{ tokens }}` : gt`Cold`,
        dotClass: needsHandoff ? "bg-error" : "bg-info/80",
        buttonClass: needsHandoff
          ? "text-error bg-error-surface hover:bg-error/15 border-error/25"
          : "text-muted-foreground bg-muted/40 hover:bg-muted/70 hover:text-foreground",
        icon: "cold",
      };
    }
    default:
      return {
        label: "",
        dotClass: "bg-muted-foreground",
        buttonClass: "text-muted-foreground",
        icon: "cold",
      };
  }
}

function useRecommendationCopy(
  result: PromptCacheAdvisorResult | null,
  signal: PromptCacheAdvisorSignal | null | undefined,
): {
  readonly badge: string;
  readonly headline: string;
  readonly reason: string;
  readonly secondaryNote: string | null;
} {
  const gt = useGT();
  const modelLabel = useModelProfileLabel(result?.modelProfile.id);
  if (!result || !signal) {
    return { badge: "", headline: "", reason: "", secondaryNote: null };
  }

  const { state, loadTier, invalidationReason, recommendation, modelProfile, compactionCount } =
    result;
  const providerLabel = signal.providerLabel;
  const smartLimit = formatCompactTokens(modelProfile.smartMaxTokens);
  const compactLimit = formatCompactTokens(modelProfile.compactAtTokens);
  const coldWarnLimit = formatCompactTokens(modelProfile.coldQuotaWarnTokens);
  const maxCompacts = modelProfile.maxCompactionsBeforeHandoff;
  const usedText = formatCompactTokens(result.usedTokens);

  if (state === "fresh") {
    return {
      badge: gt`Fresh session armed`,
      headline: gt`Next message starts with a clean context`,
      reason: gt`Your next send clears conversation history and starts building a brand-new prompt cache.`,
      secondaryNote: null,
    };
  }
  if (state === "working") {
    return {
      badge: gt`Turn active`,
      headline: gt`Prompt cache is actively being used`,
      reason: gt`Cache status updates automatically once this turn finishes.`,
      secondaryNote: null,
    };
  }
  if (state === "none") {
    return {
      badge: gt`Ready`,
      headline: gt`No prior turn context yet`,
      reason: gt`Send a message to start tracking context cache warmth.`,
      secondaryNote: null,
    };
  }

  switch (recommendation.kind) {
    case "handoff_ready":
      return {
        badge: gt`Ready to continue`,
        headline: gt`Continuation Prompt detected in the latest reply`,
        reason: gt`Click "Settle & Continue in New Thread" below to settle this thread (leaving its transcript searchable, with no /clear or /exit needed) and open a fresh thread in the same project, branch/worktree, and model with the prompt prefilled.`,
        secondaryNote: gt`Nothing is auto-sent. Review the prefilled prompt in the new thread and press Enter when ready.`,
      };
    case "handoff_on_switch":
      return {
        badge: gt`Handoff before switch`,
        headline:
          invalidationReason === "provider_switch"
            ? gt`Switching providers invalidates the cached prefix`
            : gt`Switching models invalidates the cached prefix`,
        reason: gt`Sending into a different model or provider pays an uncached read on the current ${{ usedText }} context. Writing a structured session handoff transfers locked decisions cleanly without raw noise.`,
        secondaryNote: gt`Run session-handoff on the original model while still warm, then use "Settle & Continue in New Thread".`,
      };
    case "handoff_after_compacts":
      return {
        badge: gt`Compaction limit (${{ count: compactionCount }}/${{ max: maxCompacts }})`,
        headline: gt`Prefer Session Handoff over another /compact on ${{ modelLabel }}`,
        reason: gt`This thread has already compacted ${{ count: compactionCount }} times (the recommended cap of ${{ max: maxCompacts }} for ${{ modelLabel }}). Repeated lossy summaries compound drift and forget rejected dead ends.`,
        secondaryNote: gt`Generate .handoff/LATEST.md now while cache is still warm (~90% off), then click "Settle & Continue in New Thread".`,
      };
    case "compact_while_warm":
      return {
        badge: gt`Compact while warm (${{ count: compactionCount }}/${{ max: maxCompacts }})`,
        headline:
          loadTier === "critical"
            ? gt`Near context-rot / auto-compact cliff: compact or hand off while warm`
            : gt`Ideal point to /compact ${{ modelLabel }} while cache is warm`,
        reason: gt`Context (${{ usedText }}) crossed ${{ modelLabel }}'s ${{ compactLimit }} compact zone. Running /compact while warm reads history at ~90% off instead of paying a cold re-read later.`,
        secondaryNote: gt`Tip: guide it (e.g. "/compact keep file paths, locked decisions, and active errors"). Choose Session Handoff instead if pivoting tasks, stuck in debug loops, or switching models.`,
      };
    case "handoff_before_expiry":
      if (state === "warm") {
        return {
          badge: gt`Handoff while warm`,
          headline: gt`Context is heavy for ${{ modelLabel }}: hand off while cache is warm`,
          reason: gt`${{ providerLabel }} does not expose manual /compact here, and ${{ usedText }} crossed ${{ modelLabel }}'s ${{ compactLimit }} heavy zone. Generating a handoff while warm reads at ~90% off and drops your next session to ~5k tokens.`,
          secondaryNote: gt`After the handoff finishes, click "Settle & Continue in New Thread" to move seamlessly.`,
        };
      }
      return {
        badge:
          signal.supportsNativeCompact && !result.compactionCapReached
            ? gt`Compact or Handoff soon`
            : gt`Handoff before expiry`,
        headline: gt`Cache expires soon at ${{ usedText }}: act before 0 to save ~90%`,
        reason:
          signal.supportsNativeCompact && !result.compactionCapReached
            ? gt`Before the timer hits 0, either run /compact (${{ count: compactionCount }}/${{ max: maxCompacts }} used, best if staying on this sub-task) or run session-handoff (best if pausing, switching tasks, or clearing debug noise).`
            : gt`Before the timer hits 0, run session-handoff so the summary reads ${{ usedText }} at cached rates instead of paying a cold rebuild later.`,
        secondaryNote: gt`Never use automatic keep-alive pings. Only act if you genuinely plan to continue.`,
      };
    case "handoff_optional":
      if (loadTier === "smart") {
        return {
          badge: gt`Cold · Smart Zone`,
          headline: gt`${{ modelLabel }} is still sharp at ${{ usedText }}: resume or hand off for quota`,
          reason: gt`Quality-wise, ${{ usedText }} is still inside ${{ modelLabel }}'s Smart Zone (under ${{ smartLimit }}). However, because the cache is cold, the next message will pay an uncached ${{ usedText }} rebuild.`,
          secondaryNote: gt`Resume normally for 1–2 quick follow-ups. Use Session Handoff only if starting a bigger new phase or to avoid repeated cold rebuilds on short TTLs.`,
        };
      }
      return {
        badge: gt`Cold · Handoff optional`,
        headline: gt`Cache is cold and approaching ${{ modelLabel }}'s heavy zone (${{ compactLimit }})`,
        reason: gt`The next message pays an uncached ${{ usedText }} read and context is leaving the Smart Zone (${{ smartLimit }}). Resume for a quick wrap-up, or hand off now to start lean.`,
        secondaryNote: gt`Avoid running /compact on a cold thread, because it still pays the full uncached read first.`,
      };
    case "handoff_cold":
      return {
        badge: gt`Cold · Handoff recommended`,
        headline: gt`Avoid /compact on a cold ${{ usedText }} thread: prefer Session Handoff`,
        reason: gt`${{ usedText }} is past ${{ modelLabel }}'s ${{ compactLimit }} threshold and cache is cold. Running /compact pays a full uncached read AND produces a lossy summary; a fresh handoff resets future turns to ~5k tokens.`,
        secondaryNote: gt`Fastest zero-cold-read option: click "Settle & Cold-Start New Thread" if git holds your work, or run session-handoff here once to preserve verbal decisions and rejected dead ends.`,
      };
    case "keep_going":
    default:
      if (state === "invalidated") {
        return {
          badge: gt`Cold on switch (small)`,
          headline:
            invalidationReason === "provider_switch"
              ? gt`Switching providers resets the cache, but context is light`
              : gt`Switching models resets the cache, but context is light`,
          reason: gt`Because context is under ${{ coldWarnLimit }} for ${{ modelLabel }}, continuing directly is cheap and keeps full fidelity.`,
          secondaryNote: null,
        };
      }
      if (state === "cold") {
        return {
          badge: gt`Cold · Safe to resume`,
          headline: gt`Cache is cold, but ${{ usedText }} is light for ${{ modelLabel }}: keep going`,
          reason: gt`Re-warming under ${{ coldWarnLimit }} is inexpensive and preserves 100% conversational nuance. Compacting or handing off right now is not worth the detail loss.`,
          secondaryNote: null,
        };
      }
      if (state === "expiring") {
        return {
          badge: gt`Expiring (Smart Zone)`,
          headline: gt`Cache expires soon, but ${{ modelLabel }} is comfortably inside its Smart Zone`,
          reason: gt`If you send within the countdown, your cache refreshes automatically. If you step away, ${{ usedText }} is still well below the ${{ compactLimit }} heavy threshold.`,
          secondaryNote: null,
        };
      }
      return {
        badge: loadTier === "watch" ? gt`Keep going · Watch` : gt`Keep going`,
        headline:
          loadTier === "watch"
            ? gt`Cache is warm; approaching ${{ modelLabel }}'s ${{ compactLimit }} compact zone`
            : gt`Cache is warm and ${{ modelLabel }} is in its Smart Zone`,
        reason:
          loadTier === "watch"
            ? gt`Your prompt prefix is cached (~90% off). Keep going if mid-step, or use a natural milestone between ${{ smartLimit }} and ${{ compactLimit }} to compact or hand off cleanly.`
            : gt`Your prompt prefix is cached (~90% input discount) and ${{ usedText }} is well inside ${{ modelLabel }}'s Smart Zone (under ${{ smartLimit }}). Continue working normally.`,
        secondaryNote:
          loadTier === "smart" || loadTier === "watch"
            ? gt`Tip: if you are pivoting to an unrelated task or stuck in a debug loop, a Session Handoff while warm is cheap and gives a clean slate.`
            : null,
      };
  }
}

function usePresetLabel(preset: ProviderTtlPreset): string {
  const gt = useGT();
  const base = formatCacheDurationShort(preset.ms);
  if (preset.hintKind === "api") return gt`${{ base }} (API)`;
  if (preset.hintKind === "subscription") return gt`${{ base }} (Sub)`;
  return base;
}

function TtlPresetButton({
  preset,
  active,
  onSelect,
}: {
  readonly preset: ProviderTtlPreset;
  readonly active: boolean;
  readonly onSelect: (ms: number) => void;
}) {
  const label = usePresetLabel(preset);
  return (
    <button
      type="button"
      onClick={() => onSelect(preset.ms)}
      className={cn(
        "cursor-pointer rounded border px-1.5 py-0.5 text-3xs font-medium transition-colors",
        active
          ? "border-foreground/30 bg-foreground/10 text-foreground"
          : "border-border/60 bg-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

export function PromptCacheAdvisorPill({
  signal,
  onInsertPrompt,
  onSettleAndContinueInNewThread,
}: {
  readonly signal: PromptCacheAdvisorSignal | null | undefined;
  /** Prefills the composer draft ONLY and never submits automatically. */
  readonly onInsertPrompt?: ((text: string) => void) | undefined;
  /** Settles this thread and opens a new draft thread in the same project/worktree with prefilled prompt (never auto-sends). */
  readonly onSettleAndContinueInNewThread?:
    | ((continuationPrompt: string) => Promise<void> | void)
    | undefined;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSettling, setIsSettling] = useState(false);
  const { result, overrideMs, setOverrideMs } = usePromptCacheEvaluation(signal, open);
  const pill = usePillPresentation(result);
  const copy = useRecommendationCopy(result, signal);
  const modelProfileLabel = useModelProfileLabel(result?.modelProfile.id);
  const loadTierLabel = useLoadTierLabel(result?.loadTier ?? "light");

  if (!signal || !result || result.state === "none") return null;

  const presets = presetsForProvider(signal.provider);
  const cacheHitPct =
    result.lastCacheHitRatio !== null ? Math.round(result.lastCacheHitRatio * 100) : null;
  const usedPct = result.usedPercentage !== null ? Math.round(result.usedPercentage) : null;
  const remainingText = formatCacheDurationShort(result.remainingMs ?? 0);
  const expiredAgoText = formatCacheDurationShort(Math.abs(result.remainingMs ?? 0));
  const ttlText = formatCacheDurationShort(result.ttlMs);
  const usedTokensText = result.usedTokens > 0 ? formatCompactTokens(result.usedTokens) : null;
  const smartLimitText = formatCompactTokens(result.modelProfile.smartMaxTokens);
  const compactLimitText = formatCompactTokens(result.modelProfile.compactAtTokens);
  const handoffLimitText = formatCompactTokens(result.modelProfile.handoffAtTokens);
  const coldWarnText = formatCompactTokens(result.modelProfile.coldQuotaWarnTokens);
  const maxCompacts = result.modelProfile.maxCompactionsBeforeHandoff;
  const canSettleAndContinue = onSettleAndContinueInNewThread !== undefined && !signal.isWorking;

  const copyText = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1600);
    });
  };

  const insertDraft = (text: string) => {
    if (!onInsertPrompt) return;
    onInsertPrompt(text);
    setOpen(false);
  };

  const triggerSettleAndContinue = (promptText: string) => {
    if (!onSettleAndContinueInNewThread || isSettling) return;
    setIsSettling(true);
    setOpen(false);
    void Promise.resolve(onSettleAndContinueInNewThread(promptText)).finally(() => {
      setIsSettling(false);
    });
  };

  const recToneClass =
    result.recommendation.kind === "handoff_cold"
      ? "border-error/25 bg-error-surface"
      : result.recommendation.kind === "compact_while_warm" ||
          result.recommendation.kind === "handoff_after_compacts" ||
          result.recommendation.kind === "handoff_before_expiry" ||
          result.recommendation.kind === "handoff_on_switch"
        ? "border-warning/30 bg-warning-surface"
        : result.recommendation.kind === "handoff_optional"
          ? "border-info/25 bg-info/10"
          : "border-success/25 bg-success/10";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-slot="prompt-cache-advisor-pill"
            aria-label={gt`Prompt cache status: ${{ label: pill.label }}. Click for compact vs handoff advice.`}
            className={cn(
              "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-transparent px-2 text-2xs font-medium whitespace-nowrap transition-colors select-none",
              pill.buttonClass,
            )}
          >
            <span className={cn("size-1.5 shrink-0 rounded-full", pill.dotClass)} aria-hidden />
            <span className="tabular-nums">{pill.label}</span>
          </button>
        }
      />

      <PopoverPopup side="top" align="start" sideOffset={8} padding="none" width="md">
        <div className="flex flex-col gap-3 p-3 text-xs">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {pill.icon === "ready" ? (
                <ArrowUpRightIcon className="size-4 shrink-0 text-success" aria-hidden />
              ) : pill.icon === "warm" ? (
                <FlameIcon className="size-4 shrink-0 text-success" aria-hidden />
              ) : pill.icon === "expiring" ? (
                <TimerIcon className="size-4 shrink-0 text-warning" aria-hidden />
              ) : pill.icon === "fresh" ? (
                <RotateCcwIcon className="size-4 shrink-0 text-info" aria-hidden />
              ) : (
                <SnowflakeIcon className="size-4 shrink-0 text-info" aria-hidden />
              )}
              <div className="min-w-0">
                <div className="truncate leading-tight font-semibold text-foreground">
                  <T>
                    Context Cache · <Var>{modelProfileLabel}</Var>
                  </T>
                </div>
                <div className="text-2xs text-muted-foreground tabular-nums">
                  {result.state === "warm" || result.state === "expiring" ? (
                    result.confidence === "exact" ? (
                      <T>
                        Expires in{" "}
                        <span className="font-medium text-foreground">
                          <Var>{remainingText}</Var>
                        </span>
                      </T>
                    ) : (
                      <T>
                        Est. expires in{" "}
                        <span className="font-medium text-foreground">
                          <Var>{remainingText}</Var>
                        </span>
                      </T>
                    )
                  ) : result.state === "cold" ? (
                    <T>
                      Expired{" "}
                      <span className="font-medium text-foreground">
                        <Var>{expiredAgoText}</Var>
                      </span>{" "}
                      ago
                    </T>
                  ) : result.state === "invalidated" ? (
                    <T>Prefix invalidated by model or provider change</T>
                  ) : result.state === "working" ? (
                    <T>Turn currently running</T>
                  ) : (
                    <T>Fresh session armed</T>
                  )}
                </div>
              </div>
            </div>

            <span className="shrink-0 rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 text-3xs font-medium text-muted-foreground">
              {result.confidence === "exact" ? <T>Exact TTL</T> : <T>Est. TTL</T>}
            </span>
          </div>

          {/* Metrics Grid + Model Threshold Guide */}
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/25 p-2">
            <div className="grid grid-cols-4 gap-1.5">
              <div>
                <div className="text-3xs text-muted-foreground">
                  <T>Context</T>
                </div>
                <div className="font-medium text-foreground tabular-nums">
                  {usedTokensText ?? "-"}
                  {usedPct !== null ? (
                    <span className="text-muted-foreground"> ({usedPct}%)</span>
                  ) : null}
                </div>
              </div>
              <div>
                <div className="text-3xs text-muted-foreground">
                  <T>Zone</T>
                </div>
                <div
                  className={cn(
                    "font-medium",
                    result.loadTier === "critical"
                      ? "text-error"
                      : result.loadTier === "heavy"
                        ? "text-warning"
                        : result.loadTier === "watch"
                          ? "text-info"
                          : "text-success",
                  )}
                >
                  {loadTierLabel}
                </div>
              </div>
              <div>
                <div className="text-3xs text-muted-foreground">
                  <T>Cache Hit</T>
                </div>
                <div className="font-medium text-foreground tabular-nums">
                  {cacheHitPct !== null ? `${cacheHitPct}%` : "-"}
                </div>
              </div>
              <div>
                <div className="text-3xs text-muted-foreground">
                  {signal.supportsNativeCompact ? <T>Compacts</T> : <T>TTL</T>}
                </div>
                <div
                  className={cn(
                    "font-medium tabular-nums",
                    signal.supportsNativeCompact && result.compactionCapReached
                      ? "text-warning"
                      : "text-foreground",
                  )}
                >
                  {signal.supportsNativeCompact
                    ? `${result.compactionCount}/${maxCompacts}`
                    : ttlText}
                </div>
              </div>
            </div>

            <div className="border-t border-border/40 pt-1 text-3xs text-muted-foreground tabular-nums">
              {signal.supportsNativeCompact ? (
                <T>
                  <Var>{modelProfileLabel}</Var>: Smart &lt;<Var>{smartLimitText}</Var> · Compact{" "}
                  <Var>{compactLimitText}</Var> (≤<Var>{maxCompacts}</Var>×) · Handoff{" "}
                  <Var>{handoffLimitText}</Var>+ · TTL <Var>{ttlText}</Var>
                </T>
              ) : (
                <T>
                  <Var>{modelProfileLabel}</Var>: Smart &lt;<Var>{smartLimitText}</Var> · Handoff{" "}
                  <Var>{compactLimitText}</Var>+ · Cold notice <Var>{coldWarnText}</Var>+
                </T>
              )}
            </div>
          </div>

          {/* Recommendation Card */}
          <div className={cn("flex flex-col gap-1.5 rounded-md border p-2.5", recToneClass)}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-3xs font-semibold tracking-wide text-muted-foreground uppercase">
                <T>Recommendation</T>
              </span>
              <span className="rounded-full bg-background/70 px-2 py-0.5 text-3xs font-semibold text-foreground">
                {copy.badge}
              </span>
            </div>
            <div className="leading-snug font-medium text-foreground">{copy.headline}</div>
            <p className="text-2xs leading-relaxed text-muted-foreground">{copy.reason}</p>
            {copy.secondaryNote ? (
              <p className="border-t border-border/40 pt-1.5 text-2xs leading-relaxed text-muted-foreground/90">
                {copy.secondaryNote}
              </p>
            ) : null}
          </div>

          {/* Manual-only Action Helpers */}
          <div className="flex flex-col gap-1.5">
            <div className="text-3xs font-medium tracking-wide text-muted-foreground uppercase">
              <T>Guided actions (never auto-sends)</T>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {result.handoffReady && canSettleAndContinue ? (
                <>
                  <button
                    type="button"
                    disabled={isSettling}
                    onClick={() => triggerSettleAndContinue(result.continuationPrompt)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-success/40 bg-success/15 px-2.5 py-1 text-2xs font-semibold text-foreground transition-colors hover:bg-success/25 disabled:opacity-50"
                  >
                    <ArrowUpRightIcon className="size-3.5 text-success" aria-hidden />
                    <T>Settle &amp; Continue in New Thread</T>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("continuation", result.continuationPrompt)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted/70"
                  >
                    {copiedId === "continuation" ? (
                      <CheckIcon className="size-3 text-success" aria-hidden />
                    ) : (
                      <ClipboardCopyIcon className="size-3" aria-hidden />
                    )}
                    {copiedId === "continuation" ? <T>Copied</T> : <T>Copy Continuation Prompt</T>}
                  </button>
                </>
              ) : null}

              {result.recommendation.highlightCompact && signal.supportsNativeCompact ? (
                <>
                  {onInsertPrompt ? (
                    <button
                      type="button"
                      onClick={() => insertDraft("/compact")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-warning/30 bg-warning-surface px-2 py-1 text-2xs font-medium text-foreground hover:bg-warning/20"
                    >
                      <CornerDownLeftIcon className="size-3" aria-hidden />
                      <T>Draft /compact</T>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => copyText("compact", "/compact")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted/70"
                  >
                    {copiedId === "compact" ? (
                      <CheckIcon className="size-3 text-success" aria-hidden />
                    ) : (
                      <ClipboardCopyIcon className="size-3" aria-hidden />
                    )}
                    {copiedId === "compact" ? <T>Copied</T> : <T>Copy /compact</T>}
                  </button>
                </>
              ) : null}

              {onInsertPrompt ? (
                <button
                  type="button"
                  onClick={() => insertDraft(HANDOFF_SKILL_PROMPT)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-2xs font-medium text-foreground transition-colors",
                    !result.handoffReady && result.recommendation.highlightHandoff
                      ? "border-primary/35 bg-primary/12 hover:bg-primary/20"
                      : "border-border/70 bg-muted/40 hover:bg-muted/70",
                  )}
                >
                  <CornerDownLeftIcon className="size-3" aria-hidden />
                  <T>1. Draft Handoff</T>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => copyText("handoff", HANDOFF_SKILL_PROMPT)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted/70"
              >
                {copiedId === "handoff" ? (
                  <CheckIcon className="size-3 text-success" aria-hidden />
                ) : (
                  <ClipboardCopyIcon className="size-3" aria-hidden />
                )}
                {copiedId === "handoff" ? <T>Copied</T> : <T>Copy Handoff Prompt</T>}
              </button>

              {!result.handoffReady && canSettleAndContinue ? (
                <button
                  type="button"
                  disabled={isSettling}
                  onClick={() => triggerSettleAndContinue(result.continuationPrompt)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted/70 disabled:opacity-50"
                >
                  <ArrowUpRightIcon className="size-3" aria-hidden />
                  <T>2. Settle &amp; New Thread</T>
                </button>
              ) : null}

              {result.recommendation.suggestZeroColdRead ? (
                canSettleAndContinue ? (
                  <button
                    type="button"
                    disabled={isSettling}
                    onClick={() => triggerSettleAndContinue(ZERO_COLD_READ_HANDOFF_PROMPT)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-info/35 bg-info/12 px-2 py-1 text-2xs font-medium text-foreground hover:bg-info/20 disabled:opacity-50"
                  >
                    <ArrowUpRightIcon className="size-3 text-info" aria-hidden />
                    <T>Settle &amp; Cold-Start New Thread</T>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => copyText("cold-start", ZERO_COLD_READ_HANDOFF_PROMPT)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-info/30 bg-info/12 px-2 py-1 text-2xs font-medium text-foreground hover:bg-info/20"
                  >
                    {copiedId === "cold-start" ? (
                      <CheckIcon className="size-3 text-success" aria-hidden />
                    ) : (
                      <ClipboardCopyIcon className="size-3" aria-hidden />
                    )}
                    {copiedId === "cold-start" ? (
                      <T>Copied for New Thread</T>
                    ) : (
                      <T>Copy Zero-Cold-Read (New Thread)</T>
                    )}
                  </button>
                )
              ) : null}
            </div>
          </div>

          {/* TTL Calibration Controls */}
          <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-3xs font-medium text-muted-foreground">
                <T>
                  <Var>{signal.providerLabel}</Var> TTL calibration
                </T>
              </span>
              <span className="text-3xs text-muted-foreground">
                {result.ttlSource === "server_expires_at" || result.ttlSource === "server_ttl" ? (
                  <T>Using server TTL</T>
                ) : result.ttlSource === "user_override" ? (
                  <T>Custom override</T>
                ) : (
                  <T>Default estimate</T>
                )}
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setOverrideMs(null)}
                className={cn(
                  "cursor-pointer rounded border px-1.5 py-0.5 text-3xs font-medium transition-colors",
                  overrideMs === null
                    ? "border-foreground/30 bg-foreground/10 text-foreground"
                    : "border-border/60 bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <T>Auto</T>
              </button>
              {presets.map((preset) => (
                <TtlPresetButton
                  key={preset.id}
                  preset={preset}
                  active={overrideMs === preset.ms}
                  onSelect={setOverrideMs}
                />
              ))}
            </div>
          </div>

          {/* Ban-Safety Footer */}
          <div className="flex items-center gap-1.5 border-t border-border/50 pt-2 text-3xs text-muted-foreground">
            <ShieldCheckIcon className="size-3 shrink-0 text-success" aria-hidden />
            <span>
              <T>Read-only local state · Zero extra provider calls · Subscription-safe</T>
            </span>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

/** Compact cache status row rendered inside ThreadDetailsContext right under Context. */
export function ThreadDetailsCacheRow({
  signal,
}: {
  readonly signal: PromptCacheAdvisorSignal | null | undefined;
}) {
  const gt = useGT();
  const { result } = usePromptCacheEvaluation(signal, false);
  const pill = usePillPresentation(result);
  const copy = useRecommendationCopy(result, signal);

  if (!signal || !result || result.state === "none") return null;

  const hitPct =
    result.lastCacheHitRatio !== null ? Math.round(result.lastCacheHitRatio * 100) : null;

  return (
    <div className="col-span-3 grid h-6 grid-cols-subgrid items-center px-2.5 text-xs">
      <span className="text-muted-foreground">
        <T>Cache</T>
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={cn("size-1.5 shrink-0 rounded-full", pill.dotClass)} aria-hidden />
        <span className="truncate text-foreground/90">{pill.label}</span>
      </span>
      <span className="text-end whitespace-nowrap text-muted-foreground tabular-nums">
        {hitPct !== null ? gt`${{ badge: copy.badge }} · ${{ hitPct }}% hit` : copy.badge}
      </span>
    </div>
  );
}
