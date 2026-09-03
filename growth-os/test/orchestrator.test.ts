import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { Orchestrator } from "../src/orchestration/orchestrator";
import { MockProvider } from "../src/orchestration/mockProvider";
import type { ModelProvider, NextBestAction } from "../src/orchestration/provider";

/** A provider that always tries to place an outbound voice call. */
class AlwaysVoiceProvider implements ModelProvider {
  readonly name = "always-voice-test";
  async decide(): Promise<NextBestAction> {
    return {
      action: "Cold-call the lead",
      targetChannel: "voice",
      confidence: 1,
      rationale: "test: always voice",
    };
  }
}

let counter = 0;
const idFactory = () => `decision-test-${++counter}`;

test("governance overrides a model that ignores consent", async () => {
  const store = buildSeededStore();
  const orch = new Orchestrator(store, new AlwaysVoiceProvider(), { idFactory });
  // eliteplumb has NO consent on any channel.
  const d = await orch.decideFor("eliteplumb");
  assert.equal(d.recommendation.targetChannel, "voice");
  assert.equal(d.allowed, false, "must be blocked by governance");
  assert.equal(d.effectiveChannel, null, "held action has no outbound channel");
  assert.match(d.effectiveAction, /^HELD \(consent\)/);
});

test("allows a recommendation when consent is on record", async () => {
  const store = buildSeededStore();
  const orch = new Orchestrator(store, new AlwaysVoiceProvider(), { idFactory });
  // apex-realty granted express-written voice consent.
  const d = await orch.decideFor("apex-realty");
  assert.equal(d.allowed, true);
  assert.equal(d.effectiveChannel, "voice");
});

test("records every decision back to the ledger as an auditable event", async () => {
  const store = buildSeededStore();
  const before = store.byType("DecisionRecorded").length;
  const orch = new Orchestrator(store, new MockProvider(), { idFactory });
  const decision = await orch.decideFor("apex-realty");
  const after = store.byType("DecisionRecorded");
  assert.equal(after.length, before + 1);
  const recorded = after.find((e) => e.id === decision.recordedEventId);
  assert.ok(recorded, "decision must be findable in the ledger");
  assert.equal(recorded?.provider, "mock-heuristic-v1");
  // Ledger stays verifiable after the orchestrator writes to it.
  assert.equal(store.verifyIntegrity().ok, true);
});

test("strips PII from data before it reaches the model", async () => {
  const store = buildSeededStore();
  let sawUser = "";
  const spy: ModelProvider = {
    name: "spy",
    async decide(req) {
      sawUser = req.user;
      return { action: "noop", targetChannel: null, confidence: 0, rationale: "" };
    },
  };
  const orch = new Orchestrator(store, spy, { idFactory });
  const d = await orch.decideFor("apex-realty");
  // apex-realty's identify event carries an email and phone.
  assert.ok(!sawUser.includes("@apexrealty"), "email must be redacted");
  assert.ok(!/\+1 415 555 0101/.test(sawUser), "phone must be redacted");
  assert.ok(d.redactions.email + d.redactions.phone >= 1);
});
