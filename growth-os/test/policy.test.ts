import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { PolicyEngine } from "../src/compliance/policy";

const DAY = new Date("2026-03-02T15:00:00Z"); // 15:00 local at offset 0
const NIGHT = new Date("2026-03-02T03:00:00Z"); // 03:00 local — outside window

test("allows a fresh-consent contact during calling hours", () => {
  const p = new PolicyEngine(buildSeededStore());
  const d = p.evaluate({ contactId: "apex-realty", channel: "voice", at: DAY });
  assert.equal(d.allowed, true);
});

test("blocks outside quiet hours", () => {
  const p = new PolicyEngine(buildSeededStore());
  const d = p.evaluate({ contactId: "apex-realty", channel: "voice", at: NIGHT });
  assert.equal(d.allowed, false);
  assert.equal(d.blockedBy, "quiet_hours");
});

test("blocks when consent is missing", () => {
  const p = new PolicyEngine(buildSeededStore());
  const d = p.evaluate({ contactId: "eliteplumb", channel: "voice", at: DAY });
  assert.equal(d.allowed, false);
  assert.equal(d.blockedBy, "consent");
});

test("blocks when consent is stale under a short TTL", () => {
  const p = new PolicyEngine(buildSeededStore(), { consentTtlDays: 30 });
  const d = p.evaluate({ contactId: "apex-realty", channel: "voice", at: DAY });
  assert.equal(d.allowed, false);
  assert.equal(d.blockedBy, "consent_freshness");
});

test("suppression list always wins", () => {
  const p = new PolicyEngine(buildSeededStore(), { suppression: new Set(["apex-realty"]) });
  const d = p.evaluate({ contactId: "apex-realty", channel: "voice", at: DAY });
  assert.equal(d.allowed, false);
  assert.equal(d.blockedBy, "suppression");
});

test("non-gated channels are not consent-blocked", () => {
  const p = new PolicyEngine(buildSeededStore());
  const d = p.evaluate({ contactId: "eliteplumb", channel: "web", at: DAY });
  assert.equal(d.results.find((r) => r.rule === "consent")?.ok, true);
});
