import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { EventStore } from "../src/core/eventStore";
import { merkleRoot, signCheckpoint, verifyCheckpoint } from "../src/core/crypto";
import type { GrowthEvent } from "../src/core/events";

const SECRET = "test-secret";

test("merkle root is deterministic and order-sensitive", () => {
  assert.equal(merkleRoot(["a", "b", "c"]), merkleRoot(["a", "b", "c"]));
  assert.notEqual(merkleRoot(["a", "b", "c"]), merkleRoot(["c", "b", "a"]));
});

test("a valid checkpoint verifies against the same log and key", () => {
  const store = buildSeededStore();
  const cp = signCheckpoint(store.all(), SECRET);
  const v = verifyCheckpoint(store.all(), cp, SECRET);
  assert.equal(v.ok, true, v.detail);
  assert.equal(cp.count, store.all().length);
});

test("a fully re-hashed forgery is still caught by the signature (the key it lacks)", () => {
  const store = buildSeededStore();
  const cp = signCheckpoint(store.all(), SECRET);

  // Simulate a *sophisticated* actor who edits an event AND recomputes the
  // entire hash chain, so plain verifyChain() would pass. They rebuild the log
  // in a fresh store (which re-hashes every event) over forged content.
  const rebuilt = new EventStore(undefined, { validate: false });
  for (const stored of store.all()) {
    const { sequence, recordedAt, hash, prevHash, ...base } = stored;
    void sequence; void recordedAt; void hash; void prevHash;
    const event = base as GrowthEvent;
    if (event.type === "DealWon") event.value = { amountMinor: 99_900_000, currency: "USD" };
    rebuilt.append(event);
  }

  // The rebuilt chain is internally consistent...
  assert.equal(rebuilt.verifyIntegrity().ok, true);
  // ...but it cannot reproduce the values the (still-authentic) checkpoint
  // commits to. The forger has no key, so they cannot mint a matching
  // checkpoint; handed the original one, the forged events fail the Merkle/head
  // commitment.
  const v = verifyCheckpoint(rebuilt.all(), cp, SECRET);
  assert.equal(v.ok, false);
  assert.equal(v.checks.chainIntact, true); // they re-hashed successfully
  assert.equal(v.checks.merkleMatches, false); // but the Merkle root gives them away
  assert.equal(v.checks.headMatches, false);
  assert.equal(v.checks.signatureValid, true); // the original checkpoint is authentic
});

test("wrong key fails verification", () => {
  const store = buildSeededStore();
  const cp = signCheckpoint(store.all(), SECRET);
  assert.equal(verifyCheckpoint(store.all(), cp, "wrong-key").ok, false);
});
