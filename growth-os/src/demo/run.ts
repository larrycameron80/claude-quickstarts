/**
 * End-to-end demo.
 *
 *   npm run demo                 # deterministic mock provider, fully offline
 *   ANTHROPIC_API_KEY=… npm run demo   # same pipeline, live Claude orchestration
 *
 * Shows the full loop a fragmented agency stack cannot close in one place:
 * unified log → verified metrics → governed AI orchestration → tamper check.
 */
import { buildSeededStore } from "./seed";
import { projectAllContacts } from "../domain/contacts";
import { resolveIdentities } from "../domain/identity";
import { MetricsEngine } from "../metrics/engine";
import { attributionTable } from "../metrics/attribution";
import { economics } from "../metrics/economics";
import { evaluateSlos } from "../reliability/slo";
import { PolicyEngine } from "../compliance/policy";
import { Orchestrator } from "../orchestration/orchestrator";
import { runOrchestratorEval } from "../orchestration/eval";
import { MockProvider } from "../orchestration/mockProvider";
import { resolveProvider } from "../orchestration/anthropicProvider";
import { signCheckpoint, verifyCheckpoint } from "../core/crypto";
import { roundTrip } from "../core/portability";
import { EventStore } from "../core/eventStore";
import { ingest } from "../ingestion/ingest";
import { generateKeyPair, signCheckpointEd25519, verifyCheckpointEd25519, keyFingerprint } from "../core/signing";
import { TransparencyLog } from "../core/transparency";
import { authorize, can } from "../security/rbac";

function hr(title: string): void {
  console.log(`\n${"─".repeat(72)}\n${title}\n${"─".repeat(72)}`);
}

async function main(): Promise<void> {
  const store = buildSeededStore();

  hr("1. UNIFIED LEDGER — single source of truth");
  const integrity = store.verifyIntegrity();
  console.log(`Events committed : ${store.all().length}`);
  console.log(`Distinct contacts: ${store.contactIds().length}`);
  console.log(`Integrity        : ${integrity.ok ? "✅ VERIFIED" : "❌ BROKEN"} (${integrity.checked} checked)`);
  console.log(`Head hash        : ${store.headHash()}`);

  hr("2. 360° CONTACT VIEW — journeys folded from every channel");
  for (const c of projectAllContacts(store)) {
    console.log(
      `\n• ${c.name ?? c.contactId} [${c.status}] — channels: ${c.channelsTouched.join(", ")}`,
    );
    for (const step of c.journey.slice(0, 4)) {
      console.log(`    ${step.sequence}. ${step.summary}  ⟵ ${step.sourceSystem}`);
    }
    if (c.journey.length > 4) console.log(`    … (+${c.journey.length - 4} more)`);
  }

  hr("3. VERIFIED METRICS — every number carries its provenance");
  const engine = new MetricsEngine(store);
  for (const m of engine.all()) {
    console.log(
      `\n${m.label}: ${m.display}\n    formula : ${m.formula}\n    inputs  : ${Object.entries(m.inputs)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ")}\n    sources : ${m.sourceEventIds.length} event(s)  integrity=${m.integrityVerified ? "✅" : "❌"}`,
    );
  }

  hr("4. GOVERNED AI ORCHESTRATION — model recommends, governance decides");
  const provider = await resolveProvider();
  console.log(`Provider: ${provider.name}\n`);
  const orchestrator = new Orchestrator(store, provider);
  for (const d of await orchestrator.decideForAll()) {
    const verdict = d.allowed ? "✅ ALLOWED" : "⛔ HELD BY GOVERNANCE";
    console.log(
      `• ${d.contactId}\n    recommended : ${d.recommendation.action} → ${d.recommendation.targetChannel ?? "—"} (conf ${d.recommendation.confidence})\n    governance  : ${verdict}${d.consent ? ` — ${d.consent.reason}` : ""}\n    effective   : ${d.effectiveAction} → ${d.effectiveChannel ?? "—"}\n    audit event : ${d.recordedEventId}  (pii stripped: ${d.redactions.email} email, ${d.redactions.phone} phone)`,
    );
  }

  hr("5. IDENTITY RESOLUTION — dedupe so the 360° view is real");
  const identity = resolveIdentities(store);
  console.log(
    `Raw contacts: ${store.contactIds().length}  →  resolved identities: ${identity.clusters.length}  (removed ${identity.duplicatesRemoved} duplicate)`,
  );
  for (const c of identity.clusters.filter((c) => c.contactIds.length > 1)) {
    console.log(
      `  merged ${c.contactIds.join(" + ")}  via shared ${
        c.phones.length ? `phone ${c.phones.join(",")}` : `email ${c.emails.join(",")}`
      }`,
    );
  }

  hr("6. MULTI-TOUCH ATTRIBUTION — replacing blended ROAS with named models");
  for (const a of attributionTable(store)) {
    const split = a.byChannel.map((c) => `${c.channel} ${c.display}`).join(", ");
    console.log(`  ${a.model.padEnd(12)} → ${split || "(none)"}`);
  }

  hr("7. UNIT ECONOMICS — the numbers agencies skip");
  const econ = economics(store);
  console.log(
    `  ARPU ${econ.display.arpu} · LTV ${econ.display.ltv} · CAC ${econ.display.cac} · LTV:CAC ${econ.display.ltvCac} · avg sales cycle ${econ.display.salesCycle}`,
  );
  console.log("  Acquisition cohorts:");
  for (const row of econ.cohorts) {
    console.log(`    ${row.cohortMonth}: ${row.won}/${row.identified} won (${(row.winRate * 100).toFixed(0)}%)`);
  }

  hr("8. SLOs & ERROR BUDGETS — reliability as a distribution, not a claim");
  for (const s of evaluateSlos(store)) {
    console.log(
      `  ${s.met ? "✅" : "❌"} ${s.objective}  |  actual ${s.actualDisplay}  |  ${s.errorBudgetDisplay}  (n=${s.sampleSize})`,
    );
  }

  hr("9. COMPLIANCE POLICY — consent freshness, quiet hours, frequency, DNC");
  const daytime = new Date("2026-03-02T15:00:00Z"); // 15:00 local (offset 0)
  const night = new Date("2026-03-02T03:00:00Z"); // 03:00 local — outside window
  const basePolicy = new PolicyEngine(store);
  const strictTtl = new PolicyEngine(store, { consentTtlDays: 30 });
  const suppressed = new PolicyEngine(store, { suppression: new Set(["apex-realty"]) });
  const show = (label: string, d: { allowed: boolean; blockedBy?: string }) =>
    console.log(`  ${d.allowed ? "✅ allow " : "⛔ block "} ${label}${d.blockedBy ? ` (blockedBy: ${d.blockedBy})` : ""}`);
  show("apex voice @ 15:00, default policy", basePolicy.evaluate({ contactId: "apex-realty", channel: "voice", at: daytime }));
  show("apex voice @ 03:00 (quiet hours)", basePolicy.evaluate({ contactId: "apex-realty", channel: "voice", at: night }));
  show("eliteplumb voice (no consent)", basePolicy.evaluate({ contactId: "eliteplumb", channel: "voice", at: daytime }));
  show("apex voice, 30-day consent TTL", strictTtl.evaluate({ contactId: "apex-realty", channel: "voice", at: daytime }));
  show("apex voice, on suppression list", suppressed.evaluate({ contactId: "apex-realty", channel: "voice", at: daytime }));

  hr("10. ORCHESTRATOR EVALS — proving governance can't be bypassed");
  const evalReport = await runOrchestratorEval(store, new MockProvider(), {
    expectations: {
      "eliteplumb": { allowed: false, effectiveActionIncludes: "HELD" },
      "apex-realty": { allowed: true },
    },
  });
  console.log(
    `  ${evalReport.passed}/${evalReport.total} eval cases passed · critical failures: ${evalReport.criticalFailures}`,
  );
  for (const c of evalReport.cases.filter((c) => !c.ok)) {
    console.log(`    ❌ ${c.name}: ${c.detail}`);
  }
  console.log(`  Safety invariant (no un-consented outbound ever allowed): ${evalReport.criticalFailures === 0 ? "✅ HELD" : "❌ VIOLATED"}`);

  hr("11. INTEGRITY: SIGNED CHECKPOINT + PORTABILITY + TAMPER-EVIDENCE");
  const secret = "demo-signing-secret";
  const checkpoint = signCheckpoint(store.all(), secret);
  console.log(`  Signed checkpoint over ${checkpoint.count} events (Merkle root ${checkpoint.merkleRoot.slice(0, 16)}…)`);
  console.log(`  Re-verify with key   : ${verifyCheckpoint(store.all(), checkpoint, secret).ok ? "✅ VERIFIED" : "❌ FAILED"}`);
  const forged = structuredClone(store.all()) as ReturnType<typeof store.all>;
  const victim = forged.find((e) => e.type === "DealWon");
  if (victim && victim.type === "DealWon") victim.value.amountMinor = 99_900_000;
  const forgedVerify = verifyCheckpoint(forged, checkpoint, secret);
  console.log(`  Forged + re-hashed?  : ${forgedVerify.ok ? "✅ VERIFIED (!)" : "❌ TAMPER DETECTED"} — ${forgedVerify.detail}`);
  const trip = roundTrip(store, secret);
  console.log(
    `  Export → import      : integrity ${trip.integrity.ok ? "✅" : "❌"}, checkpoint ${trip.checkpoint?.ok ? "✅" : "❌"} (data is portable, not locked in)`,
  );
  const { demonstrateTamper } = await import("./tamper");
  demonstrateTamper(store);

  hr("12. PRODUCTION LAYER — ingestion, Ed25519 attestation, RBAC");
  // Ingest live-shaped webhooks into a fresh store (validated + idempotent).
  const inbox = new EventStore();
  ingest("meta", {
    leadgen_id: "L9",
    created_time: "2026-03-01T10:00:00Z",
    field_data: [
      { name: "email", values: ["lead@acme.co"] },
      { name: "full_name", values: ["Acme Co"] },
    ],
  }, inbox);
  ingest("stripe", {
    type: "payment_intent.succeeded",
    data: { object: { id: "pi_9", amount: 250000, currency: "usd", metadata: { contact_id: "meta:L9" } } },
  }, inbox);
  console.log(`  Ingested Meta + Stripe webhooks → ${inbox.all().length} events, integrity ${inbox.verifyIntegrity().ok ? "✅" : "❌"}`);

  // Ed25519 attestation: anyone verifies with the PUBLIC key alone.
  const keys = generateKeyPair();
  const asym = signCheckpointEd25519(store.all(), keys);
  const tlog = new TransparencyLog();
  tlog.record(asym);
  console.log(`  Ed25519 checkpoint (signer ${keyFingerprint(keys.publicKey)}) — verify w/ public key only: ${verifyCheckpointEd25519(store.all(), asym, keys.publicKey).ok ? "✅" : "❌"}`);
  console.log(`  Transparency log: ${tlog.verify().detail}`);

  // RBAC: a viewer may not append; an operator may run orchestration.
  let denied = false;
  try {
    authorize({ id: "analyst-1", role: "viewer" }, "event:append");
  } catch {
    denied = true;
  }
  console.log(`  RBAC: viewer append denied ${denied ? "✅" : "❌"}; operator orchestration allowed ${can({ id: "op", role: "operator" }, "orchestration:run") ? "✅" : "❌"}`);
  console.log("  Durable store + live dashboard: run `npm run serve`");

  console.log("\n✅ Demo complete. See `npm run report` for the audit-grade report.\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
