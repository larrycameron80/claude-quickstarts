# Quantus Growth OS

**A unified, verifiable, model-agnostic AI Growth Operating System — the
productized answer to the fragmented "AI-automation agency" stack.**

This quickstart began as a competitive gap analysis of a typical AI-automation
agency ([TechInstance](https://techinstance.com/services)) and turned the gaps
into a working system. Where an agency assembles point tools (GoHighLevel, Vapi,
OpenAI, Twilio, separate ad and SEO tooling) and reports headline numbers you
cannot check, Growth OS is one **append-only, tamper-evident event log** from
which everything else — 360° contact views, **provenanced metrics**, **governed
AI orchestration**, and **audit-grade reports** — is deterministically derived.

Read the full, sourced analysis in **[GAP_ANALYSIS.md](GAP_ANALYSIS.md)**.

> **Runs with zero setup and zero API keys.** A deterministic offline provider
> powers the demo, tests, and reports. Add an `ANTHROPIC_API_KEY` and the exact
> same pipeline runs on a live Claude model — the only thing that changes is one
> provider.

---

## Quickstart

```bash
cd growth-os
npm install

npm run demo        # end-to-end: ledger → metrics → governed orchestration → tamper check → production layer
npm run serve       # live dashboard + JSON API + webhook ingestion at http://localhost:8787
npm test            # 82 tests, fully offline
npm run report      # audit-grade Markdown report (npm run report > report.md to save)
npm run typecheck   # strict TypeScript, no emit

# Optional: run the orchestration layer on a live Claude model instead of the mock
cp .env.example .env   # then set ANTHROPIC_API_KEY
ANTHROPIC_API_KEY=sk-ant-... npm run demo
```

Requires Node ≥ 20.6 (uses the built-in test runner and `--import`).

---

## What the gaps were, and where each is closed

| # | Gap in the agency model | Closed by |
| --- | --- | --- |
| 1 | No single system of record — data spread across many tools | `core/eventStore.ts`, `domain/contacts.ts` |
| 2 | Outcome claims ("40% close rate") are unverifiable | `metrics/engine.ts`, `reporting/report.ts` |
| 3 | No data-integrity / audit guarantee | Hash chain in `core/eventStore.ts` + signed Merkle checkpoint in `core/crypto.ts` |
| 4 | Consent / TCPA & GDPR governance absent | `domain/consent.ts`, `compliance/policy.ts`, `orchestration/orchestrator.ts` |
| 5 | AI sold as isolated bots, no cross-channel orchestration | `orchestration/orchestrator.ts` |
| 6 | Vendor & single-model lock-in | `orchestration/provider.ts` + `core/portability.ts` |
| 7 | No reliability engineering / AI evaluation | `metrics/engine.ts`, `reliability/slo.ts`, `orchestration/eval.ts` |
| 8 | No identity resolution / dedupe → fractured 360° view | `domain/identity.ts` |
| 9 | No attribution modeling (only blended ROAS) | `metrics/attribution.ts` |
| 10 | No unit economics (LTV, LTV:CAC, payback, cohorts) | `metrics/economics.ts` |
| 11 | No ingestion data-validation gate | `core/validation.ts` |
| 12 | No portable, verifiable data export | `core/portability.ts` |
| 13 | No evaluation of the AI orchestrator | `orchestration/eval.ts` |

Full rationale and citations for every row are in
[GAP_ANALYSIS.md](GAP_ANALYSIS.md). Gaps 1–7 were the initial analysis of
TechInstance; 8–13 surfaced from an adversarial review of the v0.1 build itself.

---

## Production layer (v0.3)

The reference core is wrapped in the pieces a real deployment needs — still
zero-dependency (Node stdlib only), still offline-testable:

- **Durable persistence** — `FileEventStore` (`core/persistence.ts`) appends every
  event as JSONL and reloads it on start, hashes preserved, integrity re-verified.
- **Asymmetric attestation** — `core/signing.ts` signs a checkpoint with
  **Ed25519**, so anyone verifies with the **public key alone** (no shared
  secret). `core/transparency.ts` keeps an append-only, rollback-detecting log of
  those checkpoints (the Certificate-Transparency idea).
- **RBAC** — `security/rbac.ts` gives every privileged action an actor, a role,
  and a permission check; the orchestrator stamps the acting identity onto the
  audit event it writes.
- **Live ingestion** — `ingestion/connectors.ts` normalizes **Meta lead ads,
  GA4, Vapi voice, and Stripe** webhooks into validated events; `ingest()` is
  idempotent on replay (deterministic ids → at-least-once delivery becomes
  exactly-once effect).
- **HTTP API + dashboard** — `server/` serves a self-contained dashboard plus
  JSON APIs (`/api/report`, `/api/attribution`, `/api/economics`, `/api/slo`,
  `/api/identity`, `/api/checkpoint`, `/api/transparency`) and authenticated
  webhook endpoints (`POST /ingest/{meta|ga4|vapi|stripe}`).

```bash
npm run serve
# → dashboard at http://localhost:8787/ ; ingest with:
curl -s -XPOST http://localhost:8787/ingest/stripe -H 'x-api-key: demo-ingest-key' \
  -d '{"type":"payment_intent.succeeded","data":{"object":{"id":"pi_9","amount":250000,"currency":"usd","metadata":{"contact_id":"apex-realty"}}}}'
```

---

## Architecture

Everything is derived from one immutable log. This is the
[event-sourcing pattern](https://martinfowler.com/eaaDev/EventSourcing.html):
state changes are captured as events, and read models and metrics are computed
by folding over them — which is also what gives the system its audit trail for
free.

```
                       ┌─────────────────────────────────────────┐
   voice · chat · ads  │           EventStore (core)              │
   email · web · crm ─▶│  append-only, SHA-256 hash-chained log   │  ← single source of truth
                       │  verifyIntegrity() / verifyChain()       │
                       └───────────────┬─────────────────────────┘
                                       │ fold (project)
          ┌────────────────────────────┼─────────────────────────────┐
          ▼                            ▼                              ▼
   domain/contacts.ts          domain/consent.ts               metrics/engine.ts
   360° journey profile        consent ledger + guard          provenanced KPIs
          │                            │                              │
          └──────────────┬─────────────┘                              ▼
                         ▼                                     reporting/report.ts
             orchestration/orchestrator.ts                    source-linked report
             next-best-action across channels
             • redacts PII (governance/pii.ts) before the model sees data
             • model RECOMMENDS via ModelProvider (provider.ts)
             •   ├─ mockProvider.ts      (deterministic, offline, default)
             •   └─ anthropicProvider.ts (live Claude; swap = one file)
             • consent guard DECIDES (authoritative over the model)
             • writes the decision back to the log as an auditable fact
```

### Design principles

1. **One log, many views.** Contacts, consent, and metrics are *projections*,
   never separate databases to keep in sync.
2. **Every number is a verifiable claim.** A `MetricResult` carries its formula,
   inputs, methodology, source event ids, and the ledger head hash it was
   computed against. Recompute → identical, or the integrity check fails.
3. **Tamper-evidence, not trust.** The hash chain lets a third party verify an
   exported ledger without access to your systems.
4. **Governance is authoritative over the model.** The orchestrator's model can
   *recommend* an outbound touch, but the consent guard decides whether it
   happens — the model cannot route around the law.
5. **No lock-in.** The orchestrator depends on a `ModelProvider` interface;
   data is a portable, independently verifiable event log.

---

## Repository layout

```
growth-os/
├── GAP_ANALYSIS.md              # sourced competitive gap analysis (gaps 1–13)
├── src/
│   ├── core/
│   │   ├── types.ts             # channels, provenance, money
│   │   ├── events.ts            # the event vocabulary (domain facts)
│   │   ├── eventStore.ts        # append-only, hash-chained store + validation gate
│   │   ├── validation.ts        # ingestion invariants (Gap 11)
│   │   ├── crypto.ts            # Merkle + HMAC signed checkpoints (Gap 3)
│   │   ├── signing.ts          # Ed25519 asymmetric attestation (v0.3)
│   │   ├── transparency.ts      # append-only checkpoint log (v0.3)
│   │   ├── persistence.ts       # FileEventStore — durable JSONL log (v0.3)
│   │   └── portability.ts       # verifiable export / import (Gap 12)
│   ├── domain/
│   │   ├── contacts.ts          # 360° contact profile projection
│   │   ├── consent.ts           # consent ledger + canContact() guard
│   │   └── identity.ts          # identity resolution / dedupe (Gap 8)
│   ├── metrics/
│   │   ├── engine.ts            # deterministic KPIs with provenance
│   │   ├── attribution.ts       # multi-touch attribution models (Gap 9)
│   │   └── economics.ts         # LTV / LTV:CAC / cohorts (Gap 10)
│   ├── reporting/
│   │   └── report.ts            # source-linked, audit-grade report
│   ├── governance/
│   │   └── pii.ts               # PII redaction (data minimization)
│   ├── compliance/
│   │   └── policy.ts            # consent TTL, quiet hours, freq cap, DNC (Gap 4+)
│   ├── reliability/
│   │   └── slo.ts               # SLOs + error budgets (Gap 7)
│   ├── orchestration/
│   │   ├── provider.ts          # ModelProvider interface (no lock-in)
│   │   ├── mockProvider.ts      # deterministic offline provider
│   │   ├── anthropicProvider.ts # live Claude provider
│   │   ├── orchestrator.ts      # governed cross-channel next-best-action
│   │   └── eval.ts              # orchestrator eval harness (Gap 13)
│   ├── security/
│   │   └── rbac.ts             # actors, roles, permissions, API keys (v0.3)
│   ├── ingestion/
│   │   ├── connectors.ts        # Meta / GA4 / Vapi / Stripe normalizers (v0.3)
│   │   └── ingest.ts           # idempotent ingestion registry (v0.3)
│   ├── server/
│   │   ├── api.ts              # zero-dep HTTP request handler (v0.3)
│   │   ├── dashboard.ts         # self-contained dashboard HTML (v0.3)
│   │   ├── server.ts           # bootstrap + key directory (v0.3)
│   │   └── serve.ts            # `npm run serve` entrypoint (v0.3)
│   ├── demo/
│   │   ├── seed.ts              # realistic cross-channel journeys
│   │   ├── run.ts               # end-to-end demo (12 sections)
│   │   ├── report.ts            # report generator
│   │   └── tamper.ts            # tamper-evidence demonstration
│   └── index.ts                 # public API surface
└── test/                        # node:test suite (82 tests, offline)
```

---

## Using it as a library

```ts
import {
  EventStore,
  MetricsEngine,
  Orchestrator,
  MockProvider,
  buildReport,
  renderReportMarkdown,
} from "./src/index";

const store = new EventStore();
store.append({
  id: "evt-1",
  type: "ContactIdentified",
  contactId: "acme",
  occurredAt: new Date().toISOString(),
  channel: "ads",
  traits: { name: "Acme", email: "ops@acme.example" },
  source: { system: "meta-ads", externalId: "lead_1" },
});

// Verifiable metrics
const metrics = new MetricsEngine(store).all();

// Governed orchestration (swap MockProvider for AnthropicProvider in prod)
const decision = await new Orchestrator(store, new MockProvider()).decideFor("acme");

// Audit-grade report
console.log(renderReportMarkdown(buildReport(store)));

// Prove the ledger has not been tampered with
console.log(store.verifyIntegrity()); // { ok: true, checked: N }
```

Swapping to a live model is the whole point of the provider seam:

```ts
import { AnthropicProvider } from "./src/orchestration/anthropicProvider";
const orch = new Orchestrator(store, new AnthropicProvider()); // reads ANTHROPIC_API_KEY
```

---

## Scope & honesty

This is a **reference implementation**, hardened toward production but not a
hosted service. What is real and runnable: the durable JSONL event store, the
Ed25519 attestation + transparency log, RBAC, the webhook normalizers, and the
HTTP API + dashboard. What a real deployment would still swap in: a distributed
durable log (the `FileEventStore` proves the seam; Postgres/Kafka/EventStoreDB
go behind the same class), keys from a real secret store rather than an env var,
an identity provider behind RBAC, and live webhook subscriptions feeding
`ingest()` (the normalizers are exercised here with sample payloads, offline).
The seed data is synthetic and clearly labeled; no outcome number is presented
as a real client result — which is itself the point of Gap 2: **every figure
this system shows can be reproduced from its source events, or it is not shown
at all.**

## License

MIT — see the repository root `LICENSE`.
