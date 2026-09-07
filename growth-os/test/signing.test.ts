import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { EventStore } from "../src/core/eventStore";
import {
  generateKeyPair,
  signCheckpointEd25519,
  verifyCheckpointEd25519,
  keyFingerprint,
} from "../src/core/signing";
import { TransparencyLog } from "../src/core/transparency";
import type { GrowthEvent } from "../src/core/events";

test("verifies with the public key alone (no shared secret)", () => {
  const store = buildSeededStore();
  const keys = generateKeyPair();
  const cp = signCheckpointEd25519(store.all(), keys);
  // Verify with only the public key.
  const v = verifyCheckpointEd25519(store.all(), cp, keys.publicKey);
  assert.equal(v.ok, true, v.detail);
});

test("a different keypair fails identity pinning", () => {
  const store = buildSeededStore();
  const cp = signCheckpointEd25519(store.all(), generateKeyPair());
  const other = generateKeyPair();
  assert.equal(verifyCheckpointEd25519(store.all(), cp, other.publicKey).ok, false);
});

test("a fully re-hashed forgery is caught (Merkle/head mismatch)", () => {
  const store = buildSeededStore();
  const keys = generateKeyPair();
  const cp = signCheckpointEd25519(store.all(), keys);

  const rebuilt = new EventStore(undefined, { validate: false });
  for (const stored of store.all()) {
    const { sequence, recordedAt, hash, prevHash, ...base } = stored;
    void sequence; void recordedAt; void hash; void prevHash;
    const event = base as GrowthEvent;
    if (event.type === "DealWon") event.value = { amountMinor: 99_900_000, currency: "USD" };
    rebuilt.append(event);
  }
  const v = verifyCheckpointEd25519(rebuilt.all(), cp, keys.publicKey);
  assert.equal(v.ok, false);
  assert.equal(v.checks.merkleMatches, false);
});

test("fingerprint is stable and hex", () => {
  const keys = generateKeyPair();
  assert.match(keyFingerprint(keys.publicKey), /^[0-9a-f]{32}$/);
  assert.equal(keyFingerprint(keys.publicKey), keyFingerprint(keys.publicKey));
});

test("transparency log detects a rollback", () => {
  const store = buildSeededStore();
  const keys = generateKeyPair();
  const tlog = new TransparencyLog();
  tlog.record(signCheckpointEd25519(store.all(), keys));
  store.append({
    id: "extra-1",
    type: "MessageLogged",
    contactId: "apex-realty",
    occurredAt: "2026-02-01T00:00:00.000Z",
    channel: "email",
    direction: "outbound",
    preview: "hi",
    source: { system: "test" },
  });
  tlog.record(signCheckpointEd25519(store.all(), keys));
  assert.equal(tlog.verify().ok, true);
  // A checkpoint with fewer events than the last is a rollback.
  const older = signCheckpointEd25519(store.all().slice(0, 3), keys);
  assert.throws(() => tlog.record(older), /rollback/);
});
