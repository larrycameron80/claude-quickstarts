/**
 * Log portability — "no lock-in" as a function you can run, not a promise.
 *
 * The whole authoritative history exports to plain JSON and re-imports into a
 * fresh store with hashes preserved, then re-verifies. Because a signed
 * checkpoint travels with the export, the receiving party can confirm the log
 * was not altered in transit — even if they do not trust the sender's pipeline.
 * This is the concrete opposite of data trapped inside GoHighLevel/Vapi.
 */
import { EventStore } from "./eventStore";
import type { StoredEvent } from "./events";
import { signCheckpoint, verifyCheckpoint, type SignedCheckpoint } from "./crypto";

export interface LogExport {
  format: "growth-os.log.v1";
  exportedAt: string;
  events: StoredEvent[];
  /** Present when a secret was supplied at export time. */
  checkpoint: SignedCheckpoint | null;
}

/** Serialize the entire log (optionally with a signed checkpoint). */
export function exportLog(
  store: EventStore,
  secret?: string,
  now: () => Date = () => new Date(),
): LogExport {
  const events = [...store.all()];
  return {
    format: "growth-os.log.v1",
    exportedAt: now().toISOString(),
    events,
    checkpoint: secret ? signCheckpoint(events, secret, now) : null,
  };
}

export interface ImportResult {
  store: EventStore;
  integrity: ReturnType<EventStore["verifyIntegrity"]>;
  /** Present only when a secret is supplied AND the export carried a checkpoint. */
  checkpoint: ReturnType<typeof verifyCheckpoint> | null;
}

/**
 * Rebuild a store from an export and verify it. If a secret is supplied and the
 * export was signed, the checkpoint is verified too — the strongest guarantee.
 */
export function importLog(exported: LogExport, secret?: string): ImportResult {
  if (exported.format !== "growth-os.log.v1") {
    throw new Error(`unsupported export format: ${exported.format}`);
  }
  const store = EventStore.fromSnapshot(exported.events);
  const integrity = store.verifyIntegrity();
  const checkpoint =
    secret && exported.checkpoint
      ? verifyCheckpoint(exported.events, exported.checkpoint, secret)
      : null;
  return { store, integrity, checkpoint };
}

/** Round-trip a store through export/import for a quick portability assertion. */
export function roundTrip(store: EventStore, secret?: string): ImportResult {
  return importLog(exportLog(store, secret), secret);
}
