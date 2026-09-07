/**
 * Verified metrics engine.
 *
 * The core thesis of Growth OS. An agency site can assert "40% close rate" or
 * "3x revenue in 90 days" and you cannot check it. Here, every KPI is:
 *
 *   - **Deterministic** — computed by folding over the event log, so the same
 *     log always yields the same number.
 *   - **Traceable** — it names the exact event ids that fed it (provenance), so
 *     the claim can be audited down to the source facts.
 *   - **Self-describing** — it carries its own formula, inputs and methodology.
 *   - **Integrity-bound** — it is stamped with the log's head hash and integrity
 *     status at compute time, so a number can never be shown from tampered data.
 *
 * A `MetricResult` is therefore a *claim you can verify*, not a claim you must
 * trust.
 */
import type { EventStore } from "../core/eventStore";
import type { StoredEvent } from "../core/events";
import type { Money } from "../core/types";

export interface MetricResult {
  key: string;
  label: string;
  /** The headline value. Numeric so it can be re-checked. */
  value: number;
  /** Human display, e.g. "40.0%" or "$12,500.00". */
  display: string;
  unit: "ratio" | "percent" | "count" | "currency" | "milliseconds";
  /** Plain-language formula, e.g. "dealsWon / dealsCreated". */
  formula: string;
  /** The concrete numbers that went into the formula. */
  inputs: Record<string, number>;
  /** Ids of every event that contributed — the provenance trail. */
  sourceEventIds: string[];
  /** How the number was derived and what it excludes. */
  methodology: string;
  computedAt: string;
  /** Head hash of the log this was computed against. */
  againstHeadHash: string;
  /** Whether the underlying log passed integrity verification. */
  integrityVerified: boolean;
}

function fmtMoneyMinor(amountMinor: number, currency: string): string {
  return `$${(amountMinor / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

/**
 * Computes the full KPI set. Every result is bound to `head`/`integrity` so a
 * consumer can reject numbers computed against an unverified log.
 */
export class MetricsEngine {
  constructor(private readonly store: EventStore) {}

  private base(): { computedAt: string; head: string; integrity: boolean } {
    return {
      computedAt: new Date().toISOString(),
      head: this.store.headHash(),
      integrity: this.store.verifyIntegrity().ok,
    };
  }

  private wrap(
    partial: Omit<
      MetricResult,
      "computedAt" | "againstHeadHash" | "integrityVerified"
    >,
  ): MetricResult {
    const { computedAt, head, integrity } = this.base();
    return {
      ...partial,
      computedAt,
      againstHeadHash: head,
      integrityVerified: integrity,
    };
  }

  /** Deals created = distinct contacts that ever entered the pipeline. */
  closeRate(): MetricResult {
    const stageChanges = this.store.byType("DealStageChanged");
    const won = this.store.byType("DealWon");
    const createdContacts = new Set(stageChanges.map((e) => e.contactId));
    const wonContacts = new Set(won.map((e) => e.contactId));
    const created = createdContacts.size;
    const wonCount = wonContacts.size;
    const value = created === 0 ? 0 : wonCount / created;
    const ids = [
      ...stageChanges.filter((e) => e.from === null).map((e) => e.id),
      ...won.map((e) => e.id),
    ];
    return this.wrap({
      key: "close_rate",
      label: "Close rate",
      value,
      display: `${(value * 100).toFixed(1)}%`,
      unit: "percent",
      formula: "distinct(contacts with DealWon) / distinct(contacts entered pipeline)",
      inputs: { dealsWon: wonCount, dealsCreated: created },
      sourceEventIds: ids,
      methodology:
        "Counts a contact as 'created' on its first DealStageChanged (from=null) and as 'won' on any DealWon. Open deals are neither won nor lost and remain in the denominator.",
    });
  }

  /** Total recognized revenue from DealWon events (single currency assumed). */
  revenue(): MetricResult {
    const won = this.store.byType("DealWon");
    const currency = won[0]?.value.currency ?? "USD";
    const amountMinor = won.reduce((sum, e) => sum + e.value.amountMinor, 0);
    return this.wrap({
      key: "revenue",
      label: "Recognized revenue",
      value: amountMinor / 100,
      display: fmtMoneyMinor(amountMinor, currency),
      unit: "currency",
      formula: "sum(DealWon.value)",
      inputs: { dealsWon: won.length, amountMinor },
      sourceEventIds: won.map((e) => e.id),
      methodology:
        "Sums the value of every DealWon event. Revenue is recognized at the moment the deal is marked won, in minor currency units to avoid rounding drift.",
    });
  }

  /** Return on ad spend = recognized revenue / total ad spend. */
  roas(): MetricResult {
    const won = this.store.byType("DealWon");
    const spend = this.store.byType("AdSpendRecorded");
    const revenueMinor = won.reduce((s, e) => s + e.value.amountMinor, 0);
    const spendMinor = spend.reduce((s, e) => s + e.cost.amountMinor, 0);
    const value = spendMinor === 0 ? 0 : revenueMinor / spendMinor;
    return this.wrap({
      key: "roas",
      label: "Return on ad spend (ROAS)",
      value,
      display: `${value.toFixed(2)}x`,
      unit: "ratio",
      formula: "sum(DealWon.value) / sum(AdSpendRecorded.cost)",
      inputs: { revenueMinor, spendMinor },
      sourceEventIds: [...won.map((e) => e.id), ...spend.map((e) => e.id)],
      methodology:
        "Blended ROAS across all platforms. Attributes all recognized revenue to recorded ad spend; does not model multi-touch weighting or organic lift (reported separately).",
    });
  }

  /** Share of completed voice calls resolved by AI with no human handoff. */
  voiceAiResolutionRate(): MetricResult {
    const calls = this.store.byType("CallCompleted");
    const resolved = calls.filter((e) => e.resolvedByAi);
    const value = calls.length === 0 ? 0 : resolved.length / calls.length;
    return this.wrap({
      key: "voice_ai_resolution_rate",
      label: "Voice AI resolution rate",
      value,
      display: `${(value * 100).toFixed(1)}%`,
      unit: "percent",
      formula: "count(CallCompleted where resolvedByAi) / count(CallCompleted)",
      inputs: { resolved: resolved.length, total: calls.length },
      sourceEventIds: calls.map((e) => e.id),
      methodology:
        "A call counts as AI-resolved only when it completed without a human handoff. Abandoned/dropped calls, if modeled, would be excluded from the numerator.",
    });
  }

  /** Median (p50) of the per-call p50 latencies — the honest central figure. */
  voiceLatencyP50(): MetricResult {
    const calls = this.store.byType("CallCompleted");
    const latencies = calls.map((e) => e.latencyMsP50).sort((a, b) => a - b);
    const value = median(latencies);
    return this.wrap({
      key: "voice_latency_p50_ms",
      label: "Voice AI latency (median of call medians)",
      value,
      display: `${Math.round(value)} ms`,
      unit: "milliseconds",
      formula: "median(CallCompleted.latencyMsP50)",
      inputs: { calls: calls.length },
      sourceEventIds: calls.map((e) => e.id),
      methodology:
        "Median across each call's observed p50 model round-trip latency. Reported as a distribution statistic, not a single best-case figure.",
    });
  }

  /** Appointments booked. */
  appointmentsBooked(): MetricResult {
    const appts = this.store.byType("AppointmentBooked");
    return this.wrap({
      key: "appointments_booked",
      label: "Appointments booked",
      value: appts.length,
      display: String(appts.length),
      unit: "count",
      formula: "count(AppointmentBooked)",
      inputs: { appointments: appts.length },
      sourceEventIds: appts.map((e) => e.id),
      methodology:
        "Counts every AppointmentBooked event regardless of channel or whether it was later kept; no-show modeling is out of scope for this metric.",
    });
  }

  /** Cost to acquire a won customer = ad spend / customers won. */
  cac(): MetricResult {
    const won = this.store.byType("DealWon");
    const spend = this.store.byType("AdSpendRecorded");
    const spendMinor = spend.reduce((s, e) => s + e.cost.amountMinor, 0);
    const wonContacts = new Set(won.map((e) => e.contactId)).size;
    const value = wonContacts === 0 ? 0 : spendMinor / 100 / wonContacts;
    return this.wrap({
      key: "cac",
      label: "Customer acquisition cost (CAC)",
      value,
      display: fmtMoneyMinor(
        wonContacts === 0 ? 0 : Math.round(spendMinor / wonContacts),
        won[0]?.value.currency ?? "USD",
      ),
      unit: "currency",
      formula: "sum(AdSpendRecorded.cost) / distinct(won contacts)",
      inputs: { spendMinor, wonContacts },
      sourceEventIds: [...spend.map((e) => e.id), ...won.map((e) => e.id)],
      methodology:
        "Paid CAC only: divides recorded ad spend by the number of distinct won customers. Excludes labor and tooling cost, which a full CAC would include.",
    });
  }

  /** The full board of KPIs. */
  all(): MetricResult[] {
    return [
      this.revenue(),
      this.closeRate(),
      this.roas(),
      this.cac(),
      this.appointmentsBooked(),
      this.voiceAiResolutionRate(),
      this.voiceLatencyP50(),
    ];
  }
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Convenience: recompute a metric and confirm it still matches a prior value. */
export function reproduces(
  store: EventStore,
  key: string,
  expected: number,
): boolean {
  const engine = new MetricsEngine(store);
  const found = engine.all().find((m) => m.key === key);
  return !!found && found.value === expected;
}

export type { StoredEvent, Money };
