import { test } from "node:test";
import assert from "node:assert/strict";
import { EventStore } from "../src/core/eventStore";
import { ingest } from "../src/ingestion/ingest";
import {
  normalizeMetaLead,
  normalizeGa4,
  normalizeVapiCall,
  normalizeStripePayment,
} from "../src/ingestion/connectors";
import type { Actor } from "../src/security/rbac";

test("Meta lead normalizes to identify + pipeline entry", () => {
  const events = normalizeMetaLead({
    leadgen_id: "L1",
    created_time: "2026-03-01T10:00:00Z",
    field_data: [
      { name: "email", values: ["a@b.co"] },
      { name: "full_name", values: ["Acme"] },
    ],
  });
  assert.equal(events.length, 2);
  assert.equal(events[0]!.type, "ContactIdentified");
  assert.equal((events[0] as { traits: { email?: string } }).traits.email, "a@b.co");
  assert.equal(events[1]!.type, "DealStageChanged");
});

test("Vapi end-of-call report normalizes to a CallCompleted", () => {
  const events = normalizeVapiCall({
    message: {
      type: "end-of-call-report",
      startedAt: "2026-03-01T10:00:00Z",
      endedAt: "2026-03-01T10:04:00Z",
      call: { id: "C1", type: "outboundPhoneCall", customer: { number: "+1 415 555 0101" } },
      analysis: { successEvaluation: "true" },
    },
  });
  assert.equal(events.length, 1);
  const call = events[0] as { type: string; durationSeconds: number; resolvedByAi: boolean };
  assert.equal(call.type, "CallCompleted");
  assert.equal(call.durationSeconds, 240);
  assert.equal(call.resolvedByAi, true);
});

test("Stripe payment normalizes to DealWon with money", () => {
  const events = normalizeStripePayment({
    type: "payment_intent.succeeded",
    data: { object: { id: "pi_1", amount: 250000, currency: "usd", metadata: { contact_id: "acme" } } },
  });
  assert.equal(events.length, 1);
  const won = events[0] as { type: string; value: { amountMinor: number }; contactId: string };
  assert.equal(won.type, "DealWon");
  assert.equal(won.value.amountMinor, 250000);
  assert.equal(won.contactId, "acme");
});

test("malformed payloads yield no events (never throw)", () => {
  assert.deepEqual(normalizeMetaLead({}), []);
  assert.deepEqual(normalizeGa4(null), []);
  assert.deepEqual(normalizeVapiCall({ message: { type: "status-update" } }), []);
  assert.deepEqual(normalizeStripePayment({ type: "charge.refunded" }), []);
});

test("ingest is idempotent on webhook replay", () => {
  const store = new EventStore();
  const payload = {
    type: "payment_intent.succeeded",
    data: { object: { id: "pi_2", amount: 100000, currency: "usd", metadata: { contact_id: "x" } } },
  };
  const first = ingest("stripe", payload, store);
  const second = ingest("stripe", payload, store);
  assert.equal(first.appended.length, 1);
  assert.equal(second.appended.length, 0);
  assert.equal(second.duplicates.length, 1);
  assert.equal(store.all().length, 1);
});

test("ingest enforces event:append when an actor is supplied", () => {
  const store = new EventStore();
  const viewer: Actor = { id: "v", role: "viewer" };
  assert.throws(() =>
    ingest("stripe", { type: "payment_intent.succeeded", data: { object: { id: "p", amount: 100, currency: "usd" } } }, store, { actor: viewer }),
  );
});
