/**
 * Asymmetric checkpoint signing (Ed25519) — non-repudiation without a shared
 * secret.
 *
 * The HMAC checkpoint in `crypto.ts` is symmetric: the verifier needs the same
 * key that signed, so they could also forge. Ed25519 fixes that — the log owner
 * signs with a private key, and *anyone* verifies with the public key alone.
 * That is the property an external auditor, an investor, or a regulator needs:
 * "this ledger state was attested by the holder of this identity, and I can
 * check it without being trusted with the ability to forge it."
 */
import { createHash, generateKeyPairSync, sign as edSign, verify as edVerify } from "node:crypto";
import { EventStore } from "./eventStore";
import { merkleRoot } from "./crypto";
import type { StoredEvent } from "./events";

export interface KeyPairPem {
  publicKey: string;
  privateKey: string;
}

/** Generate an Ed25519 keypair as PEM strings. */
export function generateKeyPair(): KeyPairPem {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKey, privateKey };
}

export interface AsymCheckpoint {
  algorithm: "Ed25519";
  count: number;
  headHash: string;
  merkleRoot: string;
  createdAt: string;
  /** Base64 Ed25519 signature over the payload below. */
  signature: string;
  /** The public key (PEM) that verifies this checkpoint. */
  publicKey: string;
}

function payload(c: Omit<AsymCheckpoint, "signature" | "publicKey">): string {
  return [c.algorithm, c.count, c.headHash, c.merkleRoot, c.createdAt].join("|");
}

/** Sign a checkpoint over the current log with an Ed25519 private key. */
export function signCheckpointEd25519(
  events: readonly StoredEvent[],
  keys: KeyPairPem,
  now: () => Date = () => new Date(),
): AsymCheckpoint {
  const unsigned: Omit<AsymCheckpoint, "signature" | "publicKey"> = {
    algorithm: "Ed25519",
    count: events.length,
    headHash: events.at(-1)?.hash ?? "0".repeat(64),
    merkleRoot: merkleRoot(events.map((e) => e.hash)),
    createdAt: now().toISOString(),
  };
  const signature = edSign(null, Buffer.from(payload(unsigned)), keys.privateKey).toString("base64");
  return { ...unsigned, signature, publicKey: keys.publicKey };
}

export interface AsymVerification {
  ok: boolean;
  detail: string;
  checks: {
    chainIntact: boolean;
    countMatches: boolean;
    headMatches: boolean;
    merkleMatches: boolean;
    signatureValid: boolean;
  };
}

/**
 * Verify a checkpoint using only its embedded public key — no secret needed.
 * Pass an `expectedPublicKey` to also pin the signer's identity.
 */
export function verifyCheckpointEd25519(
  events: readonly StoredEvent[],
  checkpoint: AsymCheckpoint,
  expectedPublicKey?: string,
): AsymVerification {
  const chain = EventStore.verifyChain(events);
  const recomputedRoot = merkleRoot(events.map((e) => e.hash));
  const head = events.at(-1)?.hash ?? "0".repeat(64);

  let signatureValid = false;
  try {
    signatureValid = edVerify(
      null,
      Buffer.from(
        payload({
          algorithm: checkpoint.algorithm,
          count: checkpoint.count,
          headHash: checkpoint.headHash,
          merkleRoot: checkpoint.merkleRoot,
          createdAt: checkpoint.createdAt,
        }),
      ),
      checkpoint.publicKey,
      Buffer.from(checkpoint.signature, "base64"),
    );
  } catch {
    signatureValid = false;
  }
  const identityOk = !expectedPublicKey || normalizePem(expectedPublicKey) === normalizePem(checkpoint.publicKey);

  const checks = {
    chainIntact: chain.ok,
    countMatches: events.length === checkpoint.count,
    headMatches: head === checkpoint.headHash,
    merkleMatches: recomputedRoot === checkpoint.merkleRoot,
    signatureValid: signatureValid && identityOk,
  };
  const ok = Object.values(checks).every(Boolean);
  const failed = Object.entries(checks)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  return {
    ok,
    detail: ok
      ? `Ed25519 checkpoint verified over ${checkpoint.count} events`
      : `verification failed: ${failed.join(", ")}${!identityOk ? " (public key did not match the pinned signer)" : ""}`,
    checks,
  };
}

/** A stable fingerprint of a public key, for display / pinning. */
export function keyFingerprint(publicKeyPem: string): string {
  return createHash("sha256").update(normalizePem(publicKeyPem)).digest("hex").slice(0, 32);
}

function normalizePem(pem: string): string {
  return pem.replace(/\r\n/g, "\n").trim();
}
