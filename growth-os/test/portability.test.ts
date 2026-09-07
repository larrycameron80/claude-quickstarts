import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { exportLog, importLog, roundTrip } from "../src/core/portability";
import { MetricsEngine } from "../src/metrics/engine";

test("export/import preserves hashes and integrity", () => {
  const store = buildSeededStore();
  const exported = exportLog(store);
  const { store: reloaded, integrity } = importLog(exported);
  assert.equal(integrity.ok, true);
  assert.equal(reloaded.headHash(), store.headHash());
  assert.equal(reloaded.all().length, store.all().length);
});

test("metrics are identical after a round trip (data is portable)", () => {
  const store = buildSeededStore();
  const before = new MetricsEngine(store).all();
  const { store: reloaded } = roundTrip(store);
  const after = new MetricsEngine(reloaded).all();
  for (let i = 0; i < before.length; i++) {
    assert.equal(after[i]!.key, before[i]!.key);
    assert.equal(after[i]!.value, before[i]!.value);
  }
});

test("a signed export verifies its checkpoint on import", () => {
  const store = buildSeededStore();
  const { checkpoint } = roundTrip(store, "portability-secret");
  assert.ok(checkpoint);
  assert.equal(checkpoint?.ok, true);
});

test("importing an unknown format throws", () => {
  assert.throws(() =>
    importLog({ format: "nope" as "growth-os.log.v1", exportedAt: "", events: [], checkpoint: null }),
  );
});
