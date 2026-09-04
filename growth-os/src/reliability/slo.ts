/**
 * Service Level Objectives & error budgets — reliability as a measured
 * distribution, not a marketing constant.
 *
 * TechInstance advertises "sub-500ms latency" and "90%+ resolution" as fixed
 * facts. Google's SRE practice is explicit that SLOs are about distributions
 * (percentiles) and that the gap between an objective and 100% is an *error
 * budget* you track and spend. Here both voice claims become SLOs computed from
 * the log, each with attainment and remaining error budget.
 *
 * @see https://sre.google/sre-book/service-level-objectives/
 */
import type { EventStore } from "../core/eventStore";

export interface SloRow {
  name: string;
  objective: string;
  /** Measured value in the SLI's native unit. */
  actual: number;
  actualDisplay: string;
  targetDisplay: string;
  met: boolean;
  /**
   * Fraction of the error budget still available (1 = untouched, 0 = exhausted,
   * negative = over budget). For a "≥ target" ratio SLO this is
   * 1 − (missed / allowedToMiss).
   */
  errorBudgetRemaining: number;
  errorBudgetDisplay: string;
  sampleSize: number;
  sourceEventIds: string[];
}

export interface SloConfig {
  /** Max acceptable p95 voice latency, ms. Default 500. */
  latencyP95TargetMs: number;
  /** Min acceptable voice AI resolution rate. Default 0.90. */
  resolutionRateTarget: number;
}

const DEFAULT_SLO: SloConfig = { latencyP95TargetMs: 500, resolutionRateTarget: 0.9 };

function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedAsc.length) - 1;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, rank));
  return sortedAsc[idx] as number;
}

export function evaluateSlos(store: EventStore, config: SloConfig = DEFAULT_SLO): SloRow[] {
  const calls = store.byType("CallCompleted");
  const ids = calls.map((c) => c.id);

  // Latency p95 SLO (lower is better).
  const latencies = calls.map((c) => c.latencyMsP50).sort((a, b) => a - b);
  const p95 = percentile(latencies, 95);
  const latencyMet = calls.length > 0 && p95 <= config.latencyP95TargetMs;
  // Error budget for a threshold SLO: how much headroom under the target remains.
  const latencyBudget =
    config.latencyP95TargetMs === 0 ? 0 : 1 - p95 / config.latencyP95TargetMs;

  // Resolution-rate SLO (higher is better).
  const resolved = calls.filter((c) => c.resolvedByAi).length;
  const rate = calls.length === 0 ? 0 : resolved / calls.length;
  const allowedMissRate = 1 - config.resolutionRateTarget;
  const actualMissRate = 1 - rate;
  const resolutionBudget =
    allowedMissRate === 0 ? (actualMissRate === 0 ? 1 : -Infinity) : 1 - actualMissRate / allowedMissRate;
  const resolutionMet = calls.length > 0 && rate >= config.resolutionRateTarget;

  return [
    {
      name: "voice_latency_p95",
      objective: `p95 latency ≤ ${config.latencyP95TargetMs}ms`,
      actual: p95,
      actualDisplay: `${Math.round(p95)}ms`,
      targetDisplay: `${config.latencyP95TargetMs}ms`,
      met: latencyMet,
      errorBudgetRemaining: latencyBudget,
      errorBudgetDisplay: `${(latencyBudget * 100).toFixed(0)}% headroom under target`,
      sampleSize: calls.length,
      sourceEventIds: ids,
    },
    {
      name: "voice_ai_resolution_rate",
      objective: `resolution rate ≥ ${(config.resolutionRateTarget * 100).toFixed(0)}%`,
      actual: rate,
      actualDisplay: `${(rate * 100).toFixed(1)}%`,
      targetDisplay: `${(config.resolutionRateTarget * 100).toFixed(0)}%`,
      met: resolutionMet,
      errorBudgetRemaining: resolutionBudget,
      errorBudgetDisplay: Number.isFinite(resolutionBudget)
        ? `${(resolutionBudget * 100).toFixed(0)}% of error budget remaining`
        : "n/a",
      sampleSize: calls.length,
      sourceEventIds: ids,
    },
  ];
}
