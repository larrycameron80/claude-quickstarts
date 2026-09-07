/**
 * Ingestion connectors — the adapters that turn a fragmented tool stack into
 * one log. Each function normalizes a provider's webhook payload into typed,
 * provenance-stamped `GrowthEvent`s. They are pure and defensive: external
 * payloads are untrusted, so anything malformed yields `[]` rather than a throw,
 * and the validation gate on `append` is the final guard.
 *
 * These map the very tools TechInstance stitches together — Meta lead ads,
 * GA4, Vapi voice, Stripe — into the single system of record.
 */
import type { GrowthEvent } from "../core/events";
import type { Money } from "../core/types";

/** Safe property access on unknown payloads. */
function get(obj: unknown, ...path: (string | number)[]): unknown {
  let cur: unknown = obj;
  for (const key of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function isoOrNow(v: unknown): string {
  if (typeof v === "string" && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  if (typeof v === "number") return new Date(v > 1e12 ? v : v * 1000).toISOString();
  return new Date().toISOString();
}

function money(amountMinor: unknown, currency: unknown): Money | null {
  if (typeof amountMinor !== "number" || !Number.isFinite(amountMinor)) return null;
  const cur = String(currency ?? "usd").toUpperCase();
  if (cur !== "USD" && cur !== "EUR" && cur !== "GBP") return null;
  return { amountMinor: Math.round(amountMinor), currency: cur };
}

/** Meta Lead Ads webhook → a ContactIdentified (ads) + pipeline entry. */
export function normalizeMetaLead(payload: unknown): GrowthEvent[] {
  const leadId = str(get(payload, "leadgen_id")) ?? str(get(payload, "id"));
  if (!leadId) return [];
  const contactId = str(get(payload, "contact_id")) ?? `meta:${leadId}`;
  const occurredAt = isoOrNow(get(payload, "created_time"));

  // field_data is Meta's [{name, values:[...]}] shape.
  const fields = get(payload, "field_data");
  const traits: { name?: string; email?: string; phone?: string } = {};
  if (Array.isArray(fields)) {
    for (const f of fields) {
      const name = str(get(f, "name"));
      const value = str(get(f, "values", 0));
      if (!name || !value) continue;
      if (name === "email") traits.email = value;
      else if (name === "phone" || name === "phone_number") traits.phone = value;
      else if (name === "full_name" || name === "name") traits.name = value;
    }
  }
  const source = { system: "meta-ads", externalId: leadId };
  const events: GrowthEvent[] = [
    { id: `meta-lead-${leadId}`, type: "ContactIdentified", contactId, occurredAt, channel: "ads", traits, source },
    { id: `meta-stage-${leadId}`, type: "DealStageChanged", contactId, occurredAt, channel: "crm", from: null, to: "lead", source: { system: "crm", note: "via meta lead" } },
  ];
  return events;
}

/** GA4 event payload (session_start) → ContactIdentified (web). */
export function normalizeGa4(payload: unknown): GrowthEvent[] {
  const clientId = str(get(payload, "client_id")) ?? str(get(payload, "user_id"));
  if (!clientId) return [];
  const events = get(payload, "events");
  const list = Array.isArray(events) ? events : [];
  const out: GrowthEvent[] = [];
  for (const ev of list) {
    if (str(get(ev, "name")) !== "session_start") continue;
    out.push({
      id: `ga4-${clientId}-${str(get(ev, "params", "ga_session_id")) ?? "s"}`,
      type: "ContactIdentified",
      contactId: `ga4:${clientId}`,
      occurredAt: isoOrNow(get(payload, "timestamp_micros")),
      channel: "web",
      traits: {},
      source: { system: "ga4", externalId: clientId },
    });
  }
  return out;
}

/** Vapi end-of-call-report → CallCompleted (+ AppointmentBooked if present). */
export function normalizeVapiCall(payload: unknown): GrowthEvent[] {
  const msg = get(payload, "message");
  if (str(get(msg, "type")) !== "end-of-call-report") return [];
  const callId = str(get(msg, "call", "id")) ?? str(get(msg, "call", "callId"));
  if (!callId) return [];
  const contactId = str(get(msg, "call", "customer", "number"))
    ? `phone:${String(get(msg, "call", "customer", "number")).replace(/\D/g, "")}`
    : `vapi:${callId}`;
  const started = get(msg, "startedAt") ?? get(msg, "call", "startedAt");
  const ended = get(msg, "endedAt") ?? get(msg, "call", "endedAt");
  const durationSeconds =
    typeof started === "string" && typeof ended === "string"
      ? Math.max(0, Math.round((Date.parse(ended) - Date.parse(started)) / 1000))
      : Number(get(msg, "durationSeconds")) || 0;
  const success = str(get(msg, "analysis", "successEvaluation"));
  const resolvedByAi = success === "true" || success === "success" || success === "pass";
  const latency = Number(get(msg, "metrics", "latencyMsP50")) || 450;

  const out: GrowthEvent[] = [
    {
      id: `vapi-call-${callId}`,
      type: "CallCompleted",
      contactId,
      occurredAt: isoOrNow(ended),
      channel: "voice",
      direction: str(get(msg, "call", "type")) === "outboundPhoneCall" ? "outbound" : "inbound",
      durationSeconds,
      latencyMsP50: latency,
      resolvedByAi,
      source: { system: "vapi", externalId: callId },
    },
  ];
  const apptAt = get(msg, "analysis", "appointmentScheduledFor");
  if (typeof apptAt === "string" && !Number.isNaN(Date.parse(apptAt))) {
    out.push({
      id: `vapi-appt-${callId}`,
      type: "AppointmentBooked",
      contactId,
      occurredAt: isoOrNow(ended),
      channel: "voice",
      scheduledFor: new Date(apptAt).toISOString(),
      source: { system: "vapi", externalId: callId },
    });
  }
  return out;
}

/** Stripe payment_intent.succeeded → DealWon. */
export function normalizeStripePayment(payload: unknown): GrowthEvent[] {
  if (str(get(payload, "type")) !== "payment_intent.succeeded") return [];
  const obj = get(payload, "data", "object");
  const id = str(get(obj, "id"));
  if (!id) return [];
  const value = money(get(obj, "amount"), get(obj, "currency"));
  if (!value) return [];
  const contactId = str(get(obj, "metadata", "contact_id")) ?? str(get(obj, "customer")) ?? `stripe:${id}`;
  return [
    {
      id: `stripe-won-${id}`,
      type: "DealWon",
      contactId,
      occurredAt: isoOrNow(get(obj, "created")),
      channel: "crm",
      value,
      source: { system: "stripe", externalId: id },
    },
  ];
}
