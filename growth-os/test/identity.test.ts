import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { resolveIdentities } from "../src/domain/identity";

test("merges contacts that share a phone number across formats", () => {
  const store = buildSeededStore();
  const graph = resolveIdentities(store);
  // apex-realty (+1 415 555 0101) and inbound-caller-77 (+1 (415) 555-0101).
  assert.equal(graph.canonicalOf["apex-realty"], graph.canonicalOf["inbound-caller-77"]);
  assert.ok(graph.duplicatesRemoved >= 1);
});

test("distinct contacts stay separate", () => {
  const store = buildSeededStore();
  const graph = resolveIdentities(store);
  assert.notEqual(graph.canonicalOf["stackly"], graph.canonicalOf["urbanthread"]);
});

test("every contact maps to exactly one canonical identity", () => {
  const store = buildSeededStore();
  const graph = resolveIdentities(store);
  for (const id of store.contactIds()) {
    assert.ok(graph.canonicalOf[id], `no canonical id for ${id}`);
  }
  const clustered = graph.clusters.reduce((n, c) => n + c.contactIds.length, 0);
  assert.equal(clustered, store.contactIds().length);
});
