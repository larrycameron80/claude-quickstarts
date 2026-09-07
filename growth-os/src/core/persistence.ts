/**
 * Durable persistence — the same authoritative log, on disk.
 *
 * The in-memory `EventStore` is the reference; production needs the history to
 * survive a restart. `FileEventStore` is a drop-in subclass that appends every
 * committed event as one JSON line to an append-only file (JSONL) and reloads
 * that file on construction — hashes preserved, so integrity re-verifies. It is
 * the smallest honest step from "reference implementation" to "durable system
 * of record," and it reuses every invariant (hash chain, validation) unchanged.
 *
 * The JSONL-append model mirrors how a real event log persists: never mutate,
 * only append. A production deployment would swap the file for Postgres/Kafka/
 * EventStoreDB behind this same class shape.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { EventStore, type EventStoreOptions } from "./eventStore";
import type { GrowthEvent, StoredEvent } from "./events";

export class FileEventStore extends EventStore {
  constructor(
    private readonly path: string,
    clock: () => Date = () => new Date(),
    options: EventStoreOptions = {},
  ) {
    super(clock, options);
    const dir = dirname(path);
    if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
    if (existsSync(path)) this.load();
  }

  /** Replay the on-disk log into memory verbatim (no re-hashing). */
  private load(): void {
    const raw = readFileSync(this.path, "utf8");
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      const stored = JSON.parse(line) as StoredEvent;
      this.log.push(stored);
      this.knownIds.add(stored.id);
    }
  }

  /** Commit to memory (with all invariants) then durably append the line. */
  override append(event: GrowthEvent): StoredEvent {
    const stored = super.append(event);
    appendFileSync(this.path, JSON.stringify(stored) + "\n");
    return stored;
  }

  /** Rewrite the entire file from memory (e.g. after a compaction). Rarely needed. */
  rewrite(): void {
    writeFileSync(this.path, this.log.map((e) => JSON.stringify(e)).join("\n") + (this.log.length ? "\n" : ""));
  }

  /** The path this store persists to. */
  get filePath(): string {
    return this.path;
  }
}
