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
// ── Core: the tamper-evident, validated, portable log ──────────────────────
export { EventStore } from "./core/eventStore";
export type { IntegrityResult, EventStoreOptions } from "./core/eventStore";
export type * from "./core/events";
export type * from "./core/types";
export { ALL_CHANNELS, CONSENT_GATED_CHANNELS } from "./core/types";
export { validateEvent, EventValidationError } from "./core/validation";
export type { ValidationResult, ValidationIssue } from "./core/validation";
export { merkleRoot, signCheckpoint, verifyCheckpoint } from "./core/crypto";
export type { SignedCheckpoint, CheckpointVerification } from "./core/crypto";
export { exportLog, importLog, roundTrip } from "./core/portability";
export type { LogExport, ImportResult } from "./core/portability";

// ── Domain projections ─────────────────────────────────────────────────────
export { projectContact, projectAllContacts } from "./domain/contacts";
export type { ContactProfile, JourneyStep } from "./domain/contacts";
export { projectConsent, canContact } from "./domain/consent";
export type { ConsentState, ConsentRecord, ConsentDecision } from "./domain/consent";
export { resolveIdentities } from "./domain/identity";
export type { IdentityGraph, IdentityCluster } from "./domain/identity";

// ── Metrics & analytics ────────────────────────────────────────────────────
export { MetricsEngine, reproduces } from "./metrics/engine";
export type { MetricResult } from "./metrics/engine";
export { attribute, attributionTable } from "./metrics/attribution";
export type { AttributionModel, AttributionResult, ChannelCredit } from "./metrics/attribution";
export { economics } from "./metrics/economics";
export type { EconomicsReport, EconomicsAssumptions, CohortRow } from "./metrics/economics";

// ── Reporting ──────────────────────────────────────────────────────────────
export { buildReport, renderReportMarkdown } from "./reporting/report";
export type { GrowthReport } from "./reporting/report";

// ── Governance & compliance ────────────────────────────────────────────────
export { redact, containsPii } from "./governance/pii";
export { PolicyEngine, DEFAULT_POLICY } from "./compliance/policy";
export type { PolicyConfig, PolicyDecision, PolicyInput, RuleResult } from "./compliance/policy";

// ── Reliability ────────────────────────────────────────────────────────────
export { evaluateSlos } from "./reliability/slo";
export type { SloRow, SloConfig } from "./reliability/slo";

// ── Orchestration ──────────────────────────────────────────────────────────
export { Orchestrator } from "./orchestration/orchestrator";
export type { OrchestrationDecision, OrchestratorOptions } from "./orchestration/orchestrator";
export { MockProvider } from "./orchestration/mockProvider";
export { AnthropicProvider, resolveProvider } from "./orchestration/anthropicProvider";
export type { ModelProvider, NextBestAction } from "./orchestration/provider";
export { runOrchestratorEval } from "./orchestration/eval";
export type { EvalReport, EvalCase, ScenarioExpectation } from "./orchestration/eval";
