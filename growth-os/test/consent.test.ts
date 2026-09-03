import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { projectConsent, canContact } from "../src/domain/consent";

test("grants consent where evidence exists", () => {
  const store = buildSeededStore();
  const state = projectConsent(store, "apex-realty");
  const voice = canContact(state, "voice");
  assert.equal(voice.allowed, true);
  assert.match(voice.reason, /express-written/);
  assert.ok(voice.record?.evidenceEventId, "must point at evidence event");
});

test("blocks a consent-gated channel with no record", () => {
  const store = buildSeededStore();
  // urbanthread has email consent only — voice must be blocked.
  const state = projectConsent(store, "urbanthread");
  assert.equal(canContact(state, "email").allowed, true);
  assert.equal(canContact(state, "voice").allowed, false);
});

test("blocks every gated channel for a no-consent contact", () => {
  const store = buildSeededStore();
  const state = projectConsent(store, "eliteplumb");
  for (const ch of ["voice", "sms", "whatsapp", "email"] as const) {
    assert.equal(canContact(state, ch).allowed, false, `${ch} should be blocked`);
  }
  // Non-gated channels remain allowed.
  assert.equal(canContact(state, "web").allowed, true);
});

test("revocation overrides an earlier grant", () => {
  const store = buildSeededStore();
  store.append({
    id: "revoke-1",
    type: "ConsentRevoked",
    contactId: "apex-realty",
    occurredAt: "2026-02-01T00:00:00.000Z",
    channel: "voice",
    reason: "asked to stop",
    source: { system: "test" },
  });
  const state = projectConsent(store, "apex-realty");
  const decision = canContact(state, "voice");
  assert.equal(decision.allowed, false);
  assert.match(decision.reason, /revoked/);
});
