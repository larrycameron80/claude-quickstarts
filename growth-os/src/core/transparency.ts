/**
 * Transparency log — an append-only record of signed checkpoints over time.
 *
 * A single checkpoint proves the log's state at one instant. A transparency log
 * keeps the whole sequence of checkpoints, each chained to the last, so an
 * auditor can confirm the ledger only ever grew and was never rolled back to an
 * earlier state — the property that makes "we never quietly rewrote history"
 * checkable rather than promised. (Same idea as Certificate Transparency.)
 */
import { createHash } from "node:crypto";
import type { AsymCheckpoint } from "./signing";

export interface TransparencyEntry {
  index: number;
  checkpoint: AsymCheckpoint;
  /** Hash chaining this entry to the previous one. */
  entryHash: string;
  prevEntryHash: string;
}

const GENESIS = "0".repeat(64);

function hashEntry(index: number, checkpoint: AsymCheckpoint, prevEntryHash: string): string {
  return createHash("sha256")
    .update(prevEntryHash)
    .update(`${index}|${checkpoint.merkleRoot}|${checkpoint.count}|${checkpoint.signature}`)
    .digest("hex");
}

export class TransparencyLog {
  private readonly entries: TransparencyEntry[] = [];

  /** Record a new checkpoint. Monotonicity (count never shrinks) is enforced. */
  record(checkpoint: AsymCheckpoint): TransparencyEntry {
    const prev = this.entries.at(-1);
    if (prev && checkpoint.count < prev.checkpoint.count) {
      throw new Error(
        `transparency violation: checkpoint count ${checkpoint.count} is less than the previous ${prev.checkpoint.count} (log rollback)`,
      );
    }
    const index = this.entries.length;
    const prevEntryHash = prev?.entryHash ?? GENESIS;
    const entryHash = hashEntry(index, checkpoint, prevEntryHash);
    const entry: TransparencyEntry = { index, checkpoint, entryHash, prevEntryHash };
    this.entries.push(entry);
    return entry;
  }

  all(): readonly TransparencyEntry[] {
    return [...this.entries];
  }

  /** Verify the transparency chain and that counts are monotonically non-decreasing. */
  verify(): { ok: boolean; detail: string } {
    let prevHash = GENESIS;
    let prevCount = 0;
    for (const e of this.entries) {
      if (e.prevEntryHash !== prevHash) {
        return { ok: false, detail: `entry ${e.index}: broken chain` };
      }
      if (hashEntry(e.index, e.checkpoint, prevHash) !== e.entryHash) {
        return { ok: false, detail: `entry ${e.index}: hash mismatch` };
      }
      if (e.checkpoint.count < prevCount) {
        return { ok: false, detail: `entry ${e.index}: count went backwards (rollback)` };
      }
      prevHash = e.entryHash;
      prevCount = e.checkpoint.count;
    }
    return { ok: true, detail: `${this.entries.length} checkpoints, monotonic and chained` };
  }
}
