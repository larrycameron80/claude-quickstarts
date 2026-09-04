import { test } from "node:test";
import assert from "node:assert/strict";
import { EventStore } from "../src/core/eventStore";
import { EventValidationError, validateEvent } from "../src/core/validation";
import type { GrowthEvent } from "../src/core/events";

const clock = () => {
  let t = Date.parse("2026-01-06T09:00:00.000Z");
  return () => {
    const d = new Date(t);
    t += 1000;
    return d;
  };
};

function good(id: string): GrowthEvent {
  return {
    id,
    type: "ContactIdentified",
    contactId: "c1",
    occurredAt: "2026-01-06T09:00:00.000Z",
    channel: "web",
    traits: { name: "C1" },
    source: { system: "test" },
  };
}

test("append rejects duplicate ids when validation is on", () => {
  const store = new EventStore(clock());
  store.append(good("dup"));
  assert.throws(() => store.append(good("dup")), EventValidationError);
});

test("append rejects negative money", () => {
  const store = new EventStore(clock());
  assert.throws(
    () =>
      store.append({
        id: "bad-money",
        type: "DealWon",
        contactId: "c1",
        occurredAt: "2026-01-06T09:00:00.000Z",
        channel: "crm",
        value: { amountMinor: -100, currency: "USD" },
        source: { system: "test" },
      }),
    EventValidationError,
  );
});

test("append rejects a future timestamp beyond skew", () => {
  const store = new EventStore(clock());
  const future = new Date(Date.now() + 3 * 3600_000).toISOString();
  const result = validateEvent({ ...good("f"), occurredAt: future }, {
    knownIds: new Set(),
  });
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.field === "occurredAt"));
});

test("validation can be disabled", () => {
  const store = new EventStore(clock(), { validate: false });
  store.append(good("x"));
  store.append(good("x")); // duplicate tolerated when off
  assert.equal(store.all().length, 2);
});

test("a valid event passes and missing provenance fails", () => {
  assert.equal(validateEvent(good("ok"), { knownIds: new Set() }).ok, true);
  const noSource = { ...good("y"), source: { system: "" } } as GrowthEvent;
  assert.equal(validateEvent(noSource, { knownIds: new Set() }).ok, false);
});
