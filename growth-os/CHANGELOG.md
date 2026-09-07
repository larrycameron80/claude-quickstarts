# Changelog

All notable changes to the Quantus Growth OS quickstart are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.0] — 2026-09-04

Production layer. Wraps the reference core with the pieces a real deployment
needs, keeping the zero-dependency (Node stdlib only), offline-testable posture.
Suite grows from 60 to 82 tests; the demo grows to 12 sections; adds `npm run serve`.

### Added

- **Durable persistence:** `core/persistence.ts` — `FileEventStore` appends every
  event as JSONL and reloads it on start with hashes preserved and integrity
  re-verified. `EventStore` internal fields are now `protected` to support it.
- **Asymmetric attestation:** `core/signing.ts` — Ed25519 checkpoint signing;
  anyone verifies with the public key alone (optional signer pinning).
- **Transparency log:** `core/transparency.ts` — append-only, chained, rollback-
  detecting record of signed checkpoints.
- **RBAC:** `security/rbac.ts` — actors, roles (admin/operator/analyst/viewer),
  permissions, `authorize`, and an `ApiKeyDirectory`. The orchestrator now takes
  an optional actor, authorizes `orchestration:run`, and stamps the identity onto
  the recorded decision.
- **Ingestion connectors:** `ingestion/connectors.ts` — normalizers for Meta lead
  ads, GA4, Vapi voice, and Stripe; `ingestion/ingest.ts` — idempotent ingestion
  registry (deterministic ids make webhook replay a no-op).
- **HTTP API + dashboard:** `server/` — zero-dependency Node `http` API
  (`/api/report`, `/api/metrics`, `/api/attribution`, `/api/economics`, `/api/slo`,
  `/api/identity`, `/api/checkpoint`, `/api/transparency`) and authenticated
  `POST /ingest/{meta|ga4|vapi|stripe}`, plus a self-contained dashboard page and
  the `npm run serve` entrypoint.
- New tests: `persistence`, `signing`, `rbac`, `ingestion`, `server`.

### Changed

- Demo adds section 12 (production layer); README and GAP_ANALYSIS document the
  production layer and mark the previously out-of-scope items as built.

## [0.2.0] — 2026-09-04

Second wave: closed real holes in the v0.1 gap claims and added six capabilities
(gaps 8–13) surfaced by an adversarial review of the build itself. Suite grows
from 25 to 60 tests; the demo grows to 11 sections.

### Added

- **Integrity hardening (Gap 3):** `core/crypto.ts` — Merkle root plus a keyed,
  HMAC-signed checkpoint (`signCheckpoint`/`verifyCheckpoint`) so even a fully
  re-hashed forgery is detected without the signing key.
- **Compliance policy engine (Gap 4):** `compliance/policy.ts` — consent TTL,
  FTC Telemarketing Sales Rule 8 a.m.–9 p.m. calling window, frequency caps, and
  suppression / Do-Not-Contact; optionally authoritative over the orchestrator.
- **Ingestion validation gate (Gap 11):** `core/validation.ts` + `EventStore`
  now reject malformed or duplicate events at append time (opt-out via options).
- **Portable, verifiable export (Gap 12):** `core/portability.ts` —
  `exportLog`/`importLog`/`roundTrip` preserve hashes and re-verify a checkpoint.
- **Identity resolution (Gap 8):** `domain/identity.ts` — union-find dedupe over
  shared, normalized email/phone.
- **Multi-touch attribution (Gap 9):** `metrics/attribution.ts` — first-touch,
  last-touch, linear, and time-decay models with provenance.
- **Unit economics (Gap 10):** `metrics/economics.ts` — ARPU, LTV, CAC, LTV:CAC,
  sales-cycle length, and acquisition cohorts (assumptions stated).
- **SLOs & error budgets (Gap 7):** `reliability/slo.ts` — p95 latency and
  resolution-rate objectives with attainment and remaining budget.
- **Orchestrator eval harness (Gap 13):** `orchestration/eval.ts` — asserts the
  no-un-consented-outbound safety invariant (proven against an adversarial
  provider), plus coverage, auditability, and scenario scoring.
- New tests: `crypto`, `validation`, `portability`, `identity`, `attribution`,
  `economics`, `policy`, `slo`, `eval`.

### Changed

- `EventStore` constructor takes an options object (`{ validate, maxFutureSkewMs }`,
  validation on by default) and gains `EventStore.fromSnapshot` and
  `EventStore.verifyChain`.
- `Orchestrator` accepts an optional `PolicyEngine`; decisions now carry the full
  policy ruling.
- `GAP_ANALYSIS.md` documents gaps 8–13 and the v0.2 hardening; README and the
  demo updated accordingly.

## [0.1.0] — 2026-09-03

### Added

- Initial release of Quantus Growth OS, built from a sourced competitive gap
  analysis of the TechInstance service catalog (`GAP_ANALYSIS.md`).
- **Core:** append-only, SHA-256 hash-chained event store with
  `verifyIntegrity()` / `verifyChain()` tamper detection (`src/core/`).
- **Domain:** 360° contact-profile and consent-ledger projections
  (`src/domain/`).
- **Metrics:** deterministic KPI engine — revenue, close rate, ROAS, CAC,
  appointments, voice AI resolution rate, and voice latency (p50) — each result
  carrying formula, inputs, methodology, source event ids, and integrity status
  (`src/metrics/`).
- **Reporting:** source-linked, audit-grade Markdown report (`src/reporting/`).
- **Governance:** PII redaction / data-minimization utility (`src/governance/`).
- **Orchestration:** provider-agnostic next-best-action orchestrator with an
  authoritative consent guard and deterministic-mock + live-Claude providers
  (`src/orchestration/`).
- **Demo & tests:** seeded five-journey dataset, end-to-end demo, tamper-evidence
  demonstration, report generator, and a 25-test offline suite (`src/demo/`,
  `test/`).
