/**
 * Ingestion registry — one entry point that turns any supported webhook into
 * committed events, idempotently.
 *
 * Webhooks are re-delivered; because each normalized event has a deterministic
 * id derived from the provider's own id, a replay simply hits the duplicate-id
 * guard and is skipped. So "at-least-once" delivery becomes "exactly-once"
 * effect — without any extra bookkeeping.
 */
import type { EventStore } from "../core/eventStore";
import { EventValidationError } from "../core/validation";
import { authorize, type Actor } from "../security/rbac";
import type { GrowthEvent } from "../core/events";
import {
  normalizeGa4,
  normalizeMetaLead,
  normalizeStripePayment,
  normalizeVapiCall,
} from "./connectors";

export type IngestSource = "meta" | "ga4" | "vapi" | "stripe";

const NORMALIZERS: Record<IngestSource, (payload: unknown) => GrowthEvent[]> = {
  meta: normalizeMetaLead,
  ga4: normalizeGa4,
  vapi: normalizeVapiCall,
  stripe: normalizeStripePayment,
};

export const INGEST_SOURCES = Object.keys(NORMALIZERS) as IngestSource[];

export interface IngestResult {
  source: IngestSource;
  /** Events the normalizer produced from the payload. */
  produced: number;
  /** Events newly committed to the log. */
  appended: string[];
  /** Events skipped because their id was already committed (idempotent replay). */
  duplicates: string[];
  /** Events rejected by validation, with the reason. */
  rejected: { id: string; reason: string }[];
}

/**
 * Normalize a provider payload and commit the resulting events.
 * @param actor When provided, must hold `event:append`.
 */
export function ingest(
  source: IngestSource,
  payload: unknown,
  store: EventStore,
  opts: { actor?: Actor } = {},
): IngestResult {
  if (opts.actor) authorize(opts.actor, "event:append");
  const normalizer = NORMALIZERS[source];
  if (!normalizer) throw new Error(`unknown ingest source: ${source}`);

  const events = normalizer(payload);
  const result: IngestResult = { source, produced: events.length, appended: [], duplicates: [], rejected: [] };
  const known = new Set(store.all().map((e) => e.id));

  for (const event of events) {
    if (known.has(event.id)) {
      result.duplicates.push(event.id);
      continue;
    }
    try {
      store.append(event);
      known.add(event.id);
      result.appended.push(event.id);
    } catch (err) {
      if (err instanceof EventValidationError) {
        // Duplicate ids surface here too if two events in one batch collide.
        if (err.issues.some((i) => i.message.includes("duplicate"))) {
          result.duplicates.push(event.id);
        } else {
          result.rejected.push({ id: event.id, reason: err.message });
        }
      } else {
        throw err;
      }
    }
  }
  return result;
}
