/**
 * Quantus Growth OS — public API surface.
 *
 * A unified, verifiable, model-agnostic growth platform:
 *   core        — tamper-evident event log (single source of truth)
 *   domain      — contact & consent read models projected from the log
 *   metrics     — deterministic KPIs with provenance
 *   reporting   — source-linked, audit-grade reports
 *   governance  — consent guard + PII redaction
 *   orchestration — cross-channel next-best-action with enforced governance
 */
export { EventStore } from "./core/eventStore";
export type { IntegrityResult } from "./core/eventStore";
export type * from "./core/events";
export type * from "./core/types";
export { ALL_CHANNELS, CONSENT_GATED_CHANNELS } from "./core/types";

export { projectContact, projectAllContacts } from "./domain/contacts";
export type { ContactProfile, JourneyStep } from "./domain/contacts";
export { projectConsent, canContact } from "./domain/consent";
export type { ConsentState, ConsentRecord, ConsentDecision } from "./domain/consent";

export { MetricsEngine, reproduces } from "./metrics/engine";
export type { MetricResult } from "./metrics/engine";

export { buildReport, renderReportMarkdown } from "./reporting/report";
export type { GrowthReport } from "./reporting/report";

export { redact, containsPii } from "./governance/pii";

export { Orchestrator } from "./orchestration/orchestrator";
export type { OrchestrationDecision } from "./orchestration/orchestrator";
export { MockProvider } from "./orchestration/mockProvider";
export { AnthropicProvider, resolveProvider } from "./orchestration/anthropicProvider";
export type { ModelProvider, NextBestAction } from "./orchestration/provider";
