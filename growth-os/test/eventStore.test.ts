import { test } from "node:test";
import assert from "node:assert/strict";
import { EventStore } from "../src/core/eventStore";
import type { GrowthEvent } from "../src/core/events";

function identify(contactId: string): GrowthEvent {
  return {
    id: `id-${contactId}`,
    type: "ContactIdentified",
    contactId,
    occurredAt: "2026-01-06T09:00:00.000Z",
    channel: "web",
    traits: { name: contactId },
    source: { system: "test" },
  };
}

const fixedClock = () => {
  let t = Date.parse("2026-01-06T09:00:00.000Z");
  return () => {
    const d = new Date(t);
    t += 1000;
    return d;
  };
};

test("assigns monotonic sequence numbers and genesis prevHash", () => {
  const store = new EventStore(fixedClock());
  const a = store.append(identify("a"));
  const b = store.append(identify("b"));
  assert.equal(a.sequence, 1);
  assert.equal(b.sequence, 2);
  assert.equal(a.prevHash, "0".repeat(64));
  assert.equal(b.prevHash, a.hash);
});

test("verifies a clean chain", () => {
  const store = new EventStore(fixedClock());
  store.appendMany([identify("a"), identify("b"), identify("c")]);
  const result = store.verifyIntegrity();
  assert.equal(result.ok, true);
  assert.equal(result.checked, 3);
});

test("is byte-for-byte reproducible with a fixed clock", () => {
  const one = new EventStore(fixedClock());
  const two = new EventStore(fixedClock());
  one.appendMany([identify("a"), identify("b")]);
  two.appendMany([identify("a"), identify("b")]);
  assert.equal(one.headHash(), two.headHash());
});

test("detects a modified event (content hash mismatch)", () => {
  const store = new EventStore(fixedClock());
  store.appendMany([identify("a"), identify("b")]);
  const forged = structuredClone(store.all());
  // Forge a field but leave the stored hash untouched.
  (forged[0] as { contactId: string }).contactId = "hacked";
  const result = EventStore.verifyChain(forged);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAtSequence, 1);
  assert.match(result.detail ?? "", /modified after commit/);
});

test("detects a removed event (chain reorder)", () => {
  const store = new EventStore(fixedClock());
  store.appendMany([identify("a"), identify("b"), identify("c")]);
  const snapshot = structuredClone(store.all());
  const withHole = [snapshot[0]!, snapshot[2]!]; // drop the middle event
  const result = EventStore.verifyChain(withHole);
  assert.equal(result.ok, false);
});

test("queries by contact and by type", () => {
  const store = new EventStore(fixedClock());
  store.appendMany([identify("a"), identify("b")]);
  assert.equal(store.byContact("a").length, 1);
  assert.equal(store.byType("ContactIdentified").length, 2);
  assert.deepEqual(store.contactIds().sort(), ["a", "b"]);
});
