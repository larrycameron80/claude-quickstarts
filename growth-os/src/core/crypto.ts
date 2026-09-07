/**
 * Cryptographic checkpoints — closing the one real hole in the plain hash chain.
 *
 * The SHA-256 chain in `eventStore.ts` detects a *naive* edit: change one event
 * and its hash no longer matches. But the chain is unkeyed, so a determined
 * actor who controls the store could edit an event and simply **recompute every
 * downstream hash** — the forged chain would then pass `verifyChain()`.
 *
 * A signed checkpoint removes that escape. It computes a Merkle root over all
 * event hashes and signs `{count, headHash, merkleRoot}` with a secret key
 * (HMAC-SHA256). Anyone can recompute the Merkle root, but nobody can produce a
 * valid signature without the key — so a checkpoint retained out-of-band (or
 * published to a third party at time T) makes any later rewrite of history
 * detectable, not merely inconvenient.
 *
 * HMAC is symmetric (verifier needs the same secret); a production deployment
 * would swap `sign`/`verify` for asymmetric signatures or a transparency-log
 * anchor. The `SignedCheckpoint` shape stays the same.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { EventStore } from "./eventStore";
import type { StoredEvent } from "./events";

const EMPTY_LEAF = createHash("sha256").update("").digest("hex");

/**
 * Merkle root over an ordered list of leaf hashes. Odd nodes at a level are
 * promoted (hashed with themselves) so the tree is well-defined for any count.
 */
export function merkleRoot(leaves: readonly string[]): string {
  if (leaves.length === 0) return EMPTY_LEAF;
  let level = [...leaves];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i] as string;
      const right = (i + 1 < level.length ? level[i + 1] : level[i]) as string;
      next.push(createHash("sha256").update(left).update(right).digest("hex"));
    }
    level = next;
  }
  return level[0] as string;
}

export interface SignedCheckpoint {
  algorithm: "HMAC-SHA256";
  /** Number of events covered. */
  count: number;
  /** Head hash of the chain at checkpoint time. */
  headHash: string;
  /** Merkle root over every event hash. */
  merkleRoot: string;
  createdAt: string;
  /** HMAC over the canonical payload below. */
  signature: string;
}

/** Deterministic payload string that the signature covers. */
function checkpointPayload(c: Omit<SignedCheckpoint, "signature">): string {
  return [c.algorithm, c.count, c.headHash, c.merkleRoot, c.createdAt].join("|");
}

/** Produce a signed checkpoint over the current log. */
export function signCheckpoint(
  events: readonly StoredEvent[],
  secret: string,
  now: () => Date = () => new Date(),
): SignedCheckpoint {
  if (!secret) throw new Error("signCheckpoint requires a non-empty secret");
  const unsigned: Omit<SignedCheckpoint, "signature"> = {
    algorithm: "HMAC-SHA256",
    count: events.length,
    headHash: events.at(-1)?.hash ?? "0".repeat(64),
    merkleRoot: merkleRoot(events.map((e) => e.hash)),
    createdAt: now().toISOString(),
  };
  const signature = createHmac("sha256", secret)
    .update(checkpointPayload(unsigned))
    .digest("hex");
  return { ...unsigned, signature };
}

export interface CheckpointVerification {
  ok: boolean;
  detail: string;
  /** Each independent check, for a transparent audit. */
  checks: {
    chainIntact: boolean;
    countMatches: boolean;
    headMatches: boolean;
    merkleMatches: boolean;
    signatureValid: boolean;
  };
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/**
 * Verify a set of events against a previously issued checkpoint and the secret.
 * Passes only if the chain is intact AND the events reproduce the checkpoint's
 * count, head, and Merkle root AND the signature is valid — so a fully re-hashed
 * forgery still fails at the signature.
 */
export function verifyCheckpoint(
  events: readonly StoredEvent[],
  checkpoint: SignedCheckpoint,
  secret: string,
): CheckpointVerification {
  const chain = EventStore.verifyChain(events);
  const recomputedRoot = merkleRoot(events.map((e) => e.hash));
  const head = events.at(-1)?.hash ?? "0".repeat(64);
  const expectedSig = createHmac("sha256", secret)
    .update(
      checkpointPayload({
        algorithm: checkpoint.algorithm,
        count: checkpoint.count,
        headHash: checkpoint.headHash,
        merkleRoot: checkpoint.merkleRoot,
        createdAt: checkpoint.createdAt,
      }),
    )
    .digest("hex");

  const checks = {
    chainIntact: chain.ok,
    countMatches: events.length === checkpoint.count,
    headMatches: head === checkpoint.headHash,
    merkleMatches: recomputedRoot === checkpoint.merkleRoot,
    signatureValid: safeEqualHex(expectedSig, checkpoint.signature),
  };
  const ok = Object.values(checks).every(Boolean);
  const failed = Object.entries(checks)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  return {
    ok,
    detail: ok
      ? `checkpoint verified over ${checkpoint.count} events`
      : `checkpoint verification failed: ${failed.join(", ")}` +
        (chain.detail ? ` (${chain.detail})` : ""),
    checks,
  };
}
