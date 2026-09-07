/**
 * Append-only, tamper-evident event store — the authoritative source of truth.
 *
 * Two properties that a fragmented agency stack cannot offer:
 *
 *  1. **Single system of record.** Every channel writes here, so a contact's
 *     complete cross-channel journey lives in one ordered log instead of being
 *     spread across GoHighLevel, Vapi, Meta Ads Manager and GA4.
 *
 *  2. **Cryptographic tamper-evidence.** Each committed event is hash-chained
 *     to its predecessor (SHA-256 over the canonical event + previous hash).
 *     Any retroactive edit or deletion breaks the chain and is detected by
 *     `verifyIntegrity()`. This is what turns "trust our dashboard" into
 *     "verify the ledger yourself."
 *
 * The in-memory implementation keeps the quickstart dependency-free; the
 * `EventStore` shape is the seam where a durable log (Postgres, Kafka, EventStoreDB)
 * would be substituted without touching any downstream code.
 */
import { createHash } from "node:crypto";
import type { GrowthEvent, GrowthEventType, StoredEvent } from "./events";
import { validateEvent, EventValidationError } from "./validation";

const GENESIS_HASH = "0".repeat(64);

export interface EventStoreOptions {
  /** Reject malformed/duplicate events on append. Defaults to true. */
  validate?: boolean;
  /** Allowed future skew for occurredAt during validation, in ms. */
  maxFutureSkewMs?: number;
}

/** Deterministic, key-sorted JSON so the hash is stable regardless of key order. */
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`);
  return `{${entries.join(",")}}`;
}

function hashEvent(
  event: GrowthEvent & { sequence: number; recordedAt: string },
  prevHash: string,
): string {
  return createHash("sha256")
    .update(prevHash)
    .update(canonicalize(event))
    .digest("hex");
}

export interface IntegrityResult {
  ok: boolean;
  /** Number of events verified. */
  checked: number;
  /** Sequence number of the first event that failed verification, if any. */
  brokenAtSequence?: number;
  detail?: string;
}

export class EventStore {
  // `protected` so a durable subclass (see core/persistence.ts) can load
  // previously committed events verbatim, preserving their hashes.
  protected readonly log: StoredEvent[] = [];
  protected readonly knownIds = new Set<string>();
  private clock: () => Date;
  private readonly options: Required<EventStoreOptions>;

  /**
   * @param clock Injectable clock so tests and seed data are deterministic.
   * @param options Validation behavior (on by default).
   */
  constructor(clock: () => Date = () => new Date(), options: EventStoreOptions = {}) {
    this.clock = clock;
    this.options = {
      validate: options.validate ?? true,
      maxFutureSkewMs: options.maxFutureSkewMs ?? 5 * 60_000,
    };
  }

  /**
   * Commit one event. Returns the stored form (with sequence, hash, etc.).
   * @throws EventValidationError when validation is enabled and the event is
   *   malformed or its id already exists.
   */
  append(event: GrowthEvent): StoredEvent {
    if (this.options.validate) {
      // Validation uses real wall-clock time (skew is about real time), not the
      // injectable deterministic clock used for recordedAt.
      const result = validateEvent(event, {
        knownIds: this.knownIds,
        now: new Date(),
        maxFutureSkewMs: this.options.maxFutureSkewMs,
      });
      if (!result.ok) throw new EventValidationError(result.issues);
    }
    const sequence = this.log.length + 1;
    const recordedAt = this.clock().toISOString();
    const prevHash = this.log.at(-1)?.hash ?? GENESIS_HASH;
    const withMeta = { ...event, sequence, recordedAt };
    const hash = hashEvent(withMeta, prevHash);
    const stored: StoredEvent = { ...withMeta, hash, prevHash };
    this.log.push(stored);
    this.knownIds.add(event.id);
    return stored;
  }

  /**
   * Load a store from a previously exported snapshot, preserving each event's
   * committed hash/prevHash/recordedAt verbatim (no re-hashing). This is how the
   * log stays portable: the bytes move between systems and integrity is
   * re-verified on arrival. Use `verifyIntegrity()` after loading.
   */
  static fromSnapshot(
    events: readonly StoredEvent[],
    clock: () => Date = () => new Date(),
  ): EventStore {
    const store = new EventStore(clock, { validate: false });
    for (const e of events) {
      store.log.push(e);
      store.knownIds.add(e.id);
    }
    return store;
  }

  /** Commit many events in order. */
  appendMany(events: readonly GrowthEvent[]): StoredEvent[] {
    return events.map((e) => this.append(e));
  }

  /** All committed events, in commit order. Returns a copy. */
  all(): readonly StoredEvent[] {
    return [...this.log];
  }

  /** Every event about a given contact, in order. */
  byContact(contactId: string): StoredEvent[] {
    return this.log.filter((e) => e.contactId === contactId);
  }

  /** Every event of a given type. */
  byType<T extends GrowthEventType>(
    type: T,
  ): Array<Extract<StoredEvent, { type: T }>> {
    return this.log.filter((e) => e.type === type) as Array<
      Extract<StoredEvent, { type: T }>
    >;
  }

  /** Distinct contact ids seen in the log. */
  contactIds(): string[] {
    return [...new Set(this.log.map((e) => e.contactId))];
  }

  /**
   * Re-walk the hash chain and confirm nothing has been altered, reordered, or
   * removed. This is the check a client (or an auditor) runs to trust the data.
   */
  verifyIntegrity(): IntegrityResult {
    return EventStore.verifyChain(this.log);
  }

  /**
   * Verify any snapshot of stored events — including one exported and handed to
   * a third party. An auditor can re-run this without access to the live store.
   */
  static verifyChain(events: readonly StoredEvent[]): IntegrityResult {
    let prevHash = GENESIS_HASH;
    for (const stored of events) {
      const { hash, prevHash: _p, ...rest } = stored;
      if (stored.prevHash !== prevHash) {
        return {
          ok: false,
          checked: stored.sequence,
          brokenAtSequence: stored.sequence,
          detail: `prevHash mismatch at sequence ${stored.sequence}: chain was reordered or an event was removed`,
        };
      }
      const expected = hashEvent(rest, prevHash);
      if (expected !== hash) {
        return {
          ok: false,
          checked: stored.sequence,
          brokenAtSequence: stored.sequence,
          detail: `content hash mismatch at sequence ${stored.sequence}: event ${stored.id} was modified after commit`,
        };
      }
      prevHash = hash;
    }
    return { ok: true, checked: events.length };
  }

  /** The current head hash — a single fingerprint of the entire log state. */
  headHash(): string {
    return this.log.at(-1)?.hash ?? GENESIS_HASH;
  }
}
