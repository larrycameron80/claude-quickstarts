import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { evaluateSlos } from "../src/reliability/slo";

test("computes latency p95 and resolution-rate SLOs with budgets", () => {
  const store = buildSeededStore();
  const rows = evaluateSlos(store);
  const latency = rows.find((r) => r.name === "voice_latency_p95");
  const resolution = rows.find((r) => r.name === "voice_ai_resolution_rate");
  assert.ok(latency && resolution);
  // Seeded latencies [380, 410, 610] → p95 = 610ms, over the 500ms target.
  assert.equal(latency!.actual, 610);
  assert.equal(latency!.met, false);
  // Resolution 2/3 = 66.7% < 90% target.
  assert.ok(Math.abs(resolution!.actual - 2 / 3) < 1e-9);
  assert.equal(resolution!.met, false);
  assert.equal(resolution!.sampleSize, 3);
});

test("a lenient target is met with budget remaining", () => {
  const store = buildSeededStore();
  const rows = evaluateSlos(store, { latencyP95TargetMs: 800, resolutionRateTarget: 0.5 });
  assert.equal(rows.find((r) => r.name === "voice_latency_p95")!.met, true);
  assert.equal(rows.find((r) => r.name === "voice_ai_resolution_rate")!.met, true);
});
