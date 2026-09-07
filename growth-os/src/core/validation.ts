/**
 * Ingestion validation gate — "Integrity of Data" at the front door.
 *
 * Tamper-evidence (crypto.ts) proves data was not changed *after* commit. This
 * proves data was well-formed *at* commit: a garbage or duplicate event never
 * enters the authoritative log in the first place. Agency dashboards typically
 * aggregate whatever the source tools emit; here every event must pass explicit
 * invariants or `EventStore.append` rejects it.
 */
import type { GrowthEvent } from "./events";

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}

export interface ValidationContext {
  /** Ids already committed, for duplicate detection. */
  knownIds: ReadonlySet<string>;
  /** Reference "now" for future-timestamp checks. */
  now?: Date;
  /** How far into the future occurredAt may be, in ms (clock skew). Default 5m. */
  maxFutureSkewMs?: number;
}

const CURRENCIES = new Set(["USD", "EUR", "GBP"]);

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function checkMoney(
  issues: ValidationIssue[],
  field: string,
  money: unknown,
): void {
  if (typeof money !== "object" || money === null) {
    issues.push({ field, message: "money value is missing" });
    return;
  }
  const m = money as { amountMinor?: unknown; currency?: unknown };
  if (typeof m.amountMinor !== "number" || !Number.isInteger(m.amountMinor)) {
    issues.push({ field: `${field}.amountMinor`, message: "must be an integer (minor units)" });
  } else if (m.amountMinor < 0) {
    issues.push({ field: `${field}.amountMinor`, message: "must not be negative" });
  }
  if (typeof m.currency !== "string" || !CURRENCIES.has(m.currency)) {
    issues.push({ field: `${field}.currency`, message: `must be one of ${[...CURRENCIES].join(", ")}` });
  }
}

/** Validate one event against structural and semantic invariants. */
export function validateEvent(
  event: GrowthEvent,
  ctx: ValidationContext,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const now = ctx.now ?? new Date();
  const skew = ctx.maxFutureSkewMs ?? 5 * 60_000;

  // Common invariants.
  if (typeof event.id !== "string" || event.id.length === 0) {
    issues.push({ field: "id", message: "id is required" });
  } else if (ctx.knownIds.has(event.id)) {
    issues.push({ field: "id", message: `duplicate event id '${event.id}'` });
  }
  if (typeof event.contactId !== "string" || event.contactId.length === 0) {
    issues.push({ field: "contactId", message: "contactId is required" });
  }
  if (!isIsoDate(event.occurredAt)) {
    issues.push({ field: "occurredAt", message: "must be an ISO-8601 timestamp" });
  } else if (Date.parse(event.occurredAt) > now.getTime() + skew) {
    issues.push({ field: "occurredAt", message: "is in the future beyond allowed clock skew" });
  }
  if (!event.source || typeof event.source.system !== "string" || event.source.system.length === 0) {
    issues.push({ field: "source.system", message: "provenance system is required" });
  }

  // Type-specific invariants.
  switch (event.type) {
    case "DealWon":
      checkMoney(issues, "value", event.value);
      break;
    case "AdSpendRecorded":
      checkMoney(issues, "cost", event.cost);
      break;
    case "CallCompleted":
      if (!(event.durationSeconds >= 0)) {
        issues.push({ field: "durationSeconds", message: "must be >= 0" });
      }
      if (!(event.latencyMsP50 >= 0)) {
        issues.push({ field: "latencyMsP50", message: "must be >= 0" });
      }
      break;
    case "AppointmentBooked":
      if (!isIsoDate(event.scheduledFor)) {
        issues.push({ field: "scheduledFor", message: "must be an ISO-8601 timestamp" });
      }
      break;
    default:
      break;
  }

  return { ok: issues.length === 0, issues };
}

/** Thrown by EventStore.append when validation is enabled and an event fails. */
export class EventValidationError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(
      `event failed validation: ${issues
        .map((i) => `${i.field} — ${i.message}`)
        .join("; ")}`,
    );
    this.name = "EventValidationError";
  }
}
