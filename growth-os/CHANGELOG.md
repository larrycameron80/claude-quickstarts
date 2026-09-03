# Changelog

All notable changes to the Quantus Growth OS quickstart are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
