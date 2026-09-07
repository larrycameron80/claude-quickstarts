import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileEventStore } from "../src/core/persistence";
import type { GrowthEvent } from "../src/core/events";

function identify(id: string, contactId: string): GrowthEvent {
  return {
    id,
    type: "ContactIdentified",
    contactId,
    occurredAt: "2026-01-06T09:00:00.000Z",
    channel: "web",
    traits: { name: contactId },
    source: { system: "test" },
  };
}

test("persists across a reopen with integrity intact", () => {
  const dir = mkdtempSync(join(tmpdir(), "growthos-"));
  const path = join(dir, "log.jsonl");
  try {
    const s1 = new FileEventStore(path);
    s1.append(identify("e1", "a"));
    s1.append(identify("e2", "b"));
    const head = s1.headHash();

    // Reopen from disk — hashes preserved, integrity re-verifies.
    const s2 = new FileEventStore(path);
    assert.equal(s2.all().length, 2);
    assert.equal(s2.headHash(), head);
    assert.equal(s2.verifyIntegrity().ok, true);

    // Appends continue the same chain.
    s2.append(identify("e3", "c"));
    assert.equal(s2.verifyIntegrity().ok, true);

    const s3 = new FileEventStore(path);
    assert.equal(s3.all().length, 3);
    assert.equal(s3.verifyIntegrity().ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("duplicate ids are still rejected by the durable store", () => {
  const dir = mkdtempSync(join(tmpdir(), "growthos-"));
  const path = join(dir, "log.jsonl");
  try {
    const s = new FileEventStore(path);
    s.append(identify("dup", "a"));
    assert.throws(() => s.append(identify("dup", "b")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
