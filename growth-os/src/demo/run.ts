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
import { MetricsEngine } from "../metrics/engine";
import { Orchestrator } from "../orchestration/orchestrator";
import { resolveProvider } from "../orchestration/anthropicProvider";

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

  hr("5. TAMPER-EVIDENCE — mutating history is detectable");
  const { demonstrateTamper } = await import("./tamper");
  demonstrateTamper(store);

  console.log("\n✅ Demo complete. See `npm run report` for the audit-grade report.\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
