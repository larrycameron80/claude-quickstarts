import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { MetricsEngine, reproduces } from "../src/metrics/engine";

test("computes close rate from the seeded ledger with provenance", () => {
  const store = buildSeededStore();
  const engine = new MetricsEngine(store);
  const m = engine.closeRate();
  // 5 contacts entered the pipeline; apex + homeserv won → 2/5 = 0.4.
  assert.equal(m.inputs.dealsCreated, 5);
  assert.equal(m.inputs.dealsWon, 2);
  assert.equal(m.value, 0.4);
  assert.equal(m.display, "40.0%");
  assert.ok(m.sourceEventIds.length > 0, "close rate must cite source events");
  assert.equal(m.integrityVerified, true);
});

test("sums recognized revenue exactly (minor units, no float drift)", () => {
  const store = buildSeededStore();
  const m = new MetricsEngine(store).revenue();
  // 12,500 + 6,800 = 19,300.
  assert.equal(m.value, 19_300);
  assert.equal(m.inputs.amountMinor, 1_930_000);
});

test("computes ROAS as revenue over ad spend", () => {
  const store = buildSeededStore();
  const m = new MetricsEngine(store).roas();
  // revenue 1,930,000 minor / spend (420+260)=680 → 68,000 minor.
  assert.equal(m.inputs.spendMinor, 68_000);
  assert.equal(m.value, 1_930_000 / 68_000);
});

test("voice AI resolution rate ignores handoffs", () => {
  const store = buildSeededStore();
  const m = new MetricsEngine(store).voiceAiResolutionRate();
  // 3 calls total, 2 AI-resolved (apex + homeserv#2), 1 handoff.
  assert.equal(m.inputs.total, 3);
  assert.equal(m.inputs.resolved, 2);
});

test("every metric is reproducible against the same log", () => {
  const store = buildSeededStore();
  const engine = new MetricsEngine(store);
  for (const m of engine.all()) {
    assert.equal(
      reproduces(buildSeededStore(), m.key, m.value),
      true,
      `${m.key} did not reproduce`,
    );
  }
});

test("every metric carries a formula and methodology", () => {
  const store = buildSeededStore();
  for (const m of new MetricsEngine(store).all()) {
    assert.ok(m.formula.length > 0, `${m.key} missing formula`);
    assert.ok(m.methodology.length > 0, `${m.key} missing methodology`);
  }
});
