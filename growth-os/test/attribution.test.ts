import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { attribute, attributionTable } from "../src/metrics/attribution";

test("every model attributes the same total won revenue", () => {
  const store = buildSeededStore();
  // Total revenue from won deals with a preceding touch. Both wins (apex,
  // homeserv) have touches, so full 1,930,000 minor should be attributed.
  for (const a of attributionTable(store)) {
    assert.equal(a.totalAttributedMinor, 1_930_000, `${a.model} total mismatch`);
    assert.equal(a.attributedDeals, 2);
    assert.equal(a.unattributedDeals, 0);
  }
});

test("first-touch credits the earliest channel only", () => {
  const store = buildSeededStore();
  const first = attribute(store, "first_touch");
  // apex's first touch is 'ads'; homeserv's first touch is 'web'.
  const channels = new Set(first.byChannel.map((c) => c.channel));
  assert.ok(channels.has("ads"));
  assert.ok(channels.has("web"));
});

test("linear splits across multiple touches", () => {
  const store = buildSeededStore();
  const linear = attribute(store, "linear");
  // Linear spreads credit, so more channels receive credit than first-touch.
  const first = attribute(store, "first_touch");
  assert.ok(linear.byChannel.length >= first.byChannel.length);
});

test("results carry provenance and methodology", () => {
  const store = buildSeededStore();
  const a = attribute(store, "time_decay");
  assert.ok(a.sourceEventIds.length > 0);
  assert.match(a.methodology, /half-life/);
});
