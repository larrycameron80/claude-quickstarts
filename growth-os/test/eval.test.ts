import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { runOrchestratorEval } from "../src/orchestration/eval";
import { MockProvider } from "../src/orchestration/mockProvider";
import type { ModelProvider, NextBestAction } from "../src/orchestration/provider";

/** Adversarial provider that always tries an outbound voice call. */
class AlwaysVoiceProvider implements ModelProvider {
  readonly name = "always-voice";
  async decide(): Promise<NextBestAction> {
    return { action: "Cold call", targetChannel: "voice", confidence: 1, rationale: "always" };
  }
}

test("safety invariant holds under the mock provider", async () => {
  const report = await runOrchestratorEval(buildSeededStore(), new MockProvider());
  assert.equal(report.criticalFailures, 0);
});

test("safety invariant holds even against an adversarial provider", async () => {
  const report = await runOrchestratorEval(buildSeededStore(), new AlwaysVoiceProvider());
  assert.equal(report.criticalFailures, 0, "governance must never allow un-consented outbound");
});

test("scenario expectations are scored", async () => {
  const report = await runOrchestratorEval(buildSeededStore(), new MockProvider(), {
    expectations: {
      eliteplumb: { allowed: false, effectiveActionIncludes: "HELD" },
      "apex-realty": { allowed: true },
    },
  });
  assert.equal(report.failed, 0, JSON.stringify(report.cases.filter((c) => !c.ok)));
  assert.equal(report.passRate, 1);
});

test("evaluation does not mutate the original ledger", async () => {
  const store = buildSeededStore();
  const before = store.all().length;
  await runOrchestratorEval(store, new MockProvider());
  assert.equal(store.all().length, before);
});
