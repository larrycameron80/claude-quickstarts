/**
 * Tamper-evidence demonstration.
 *
 * Exports the ledger as a snapshot (as you would to hand an auditor), verifies
 * it, then forges a single field on a deep copy and shows the chain verifier
 * catch it at the exact sequence — without ever mutating the live store.
 */
import { EventStore } from "../core/eventStore";

export function demonstrateTamper(store: EventStore): void {
  const snapshot = structuredClone(store.all()) as ReturnType<EventStore["all"]>;

  const clean = EventStore.verifyChain(snapshot);
  console.log(`Exported ledger : ${snapshot.length} events`);
  console.log(`Verify (clean)  : ${clean.ok ? "✅ VERIFIED" : "❌ BROKEN"}`);

  // Forge revenue on the first won deal in the copy.
  const forged = structuredClone(snapshot) as typeof snapshot;
  const victim = forged.find((e) => e.type === "DealWon");
  if (victim && victim.type === "DealWon") {
    const before = victim.value.amountMinor;
    victim.value.amountMinor = 99_900_000; // "add two zeros"
    console.log(
      `Forgery         : DealWon ${victim.id} value ${before} → ${victim.value.amountMinor} (hash left untouched)`,
    );
  }

  const tampered = EventStore.verifyChain(forged);
  console.log(
    `Verify (forged) : ${tampered.ok ? "✅ VERIFIED (!)" : "❌ TAMPER DETECTED"}` +
      (tampered.detail ? `\n    → ${tampered.detail}` : ""),
  );
  console.log(`Live store      : still ${store.verifyIntegrity().ok ? "✅ intact" : "❌ broken"}`);
}
