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

npm run demo        # end-to-end: ledger → metrics → governed orchestration → tamper check
npm test            # 25 tests, fully offline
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
| 1 | No single system of record — data spread across many tools | `src/core/eventStore.ts`, `src/domain/contacts.ts` |
| 2 | Outcome claims ("40% close rate") are unverifiable | `src/metrics/engine.ts`, `src/reporting/report.ts` |
| 3 | No data-integrity / audit guarantee | Hash chain in `src/core/eventStore.ts` |
| 4 | Consent / TCPA & GDPR governance absent | `src/domain/consent.ts`, `src/orchestration/orchestrator.ts` |
| 5 | AI sold as isolated bots, no cross-channel orchestration | `src/orchestration/orchestrator.ts` |
| 6 | Vendor & single-model lock-in | `src/orchestration/provider.ts` (+ providers) |
| 7 | No reliability engineering / AI evaluation | Distribution KPIs in `src/metrics/engine.ts` |

Full rationale and citations for every row are in
[GAP_ANALYSIS.md](GAP_ANALYSIS.md).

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
├── GAP_ANALYSIS.md              # sourced competitive gap analysis
├── src/
│   ├── core/
│   │   ├── types.ts             # channels, provenance, money
│   │   ├── events.ts            # the event vocabulary (domain facts)
│   │   └── eventStore.ts        # append-only, hash-chained store + verifier
│   ├── domain/
│   │   ├── contacts.ts          # 360° contact profile projection
│   │   └── consent.ts           # consent ledger + canContact() guard
│   ├── metrics/
│   │   └── engine.ts            # deterministic KPIs with provenance
│   ├── reporting/
│   │   └── report.ts            # source-linked, audit-grade report
│   ├── governance/
│   │   └── pii.ts               # PII redaction (data minimization)
│   ├── orchestration/
│   │   ├── provider.ts          # ModelProvider interface (no lock-in)
│   │   ├── mockProvider.ts      # deterministic offline provider
│   │   ├── anthropicProvider.ts # live Claude provider
│   │   └── orchestrator.ts      # governed cross-channel next-best-action
│   ├── demo/
│   │   ├── seed.ts              # five realistic cross-channel journeys
│   │   ├── run.ts               # end-to-end demo
│   │   ├── report.ts            # report generator
│   │   └── tamper.ts            # tamper-evidence demonstration
│   └── index.ts                 # public API surface
└── test/                        # node:test suite (25 tests, offline)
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

This is a **reference implementation and design artifact**, not a hosted
product. The event store is in-memory (the `EventStore` shape is the seam where
a durable log — Postgres, Kafka, EventStoreDB — would be substituted without
touching any downstream code). The seed data is synthetic and clearly labeled;
no outcome number here is presented as a real client result. That restraint is
itself the point of Gap 2: **every figure this system shows can be reproduced
from its source events, or it is not shown at all.**

## License

MIT — see the repository root `LICENSE`.
