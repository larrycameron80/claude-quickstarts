/**
 * Shared vocabulary for the Growth OS domain.
 *
 * Everything downstream (contacts, consent, metrics, orchestration) is derived
 * from a single immutable event log, so these primitive types are deliberately
 * small and stable.
 */

/** Every channel a contact can be touched on. One vocabulary across the funnel. */
export type Channel =
  | "voice" // Voice AI agents (cf. TechInstance's Vapi/Twilio offering)
  | "chat" // On-site / in-app chatbots
  | "whatsapp"
  | "sms"
  | "email"
  | "web" // Website / landing pages / SEO arrivals
  | "ads" // Paid acquisition (Meta, Google, TikTok, LinkedIn)
  | "crm"; // Internal pipeline / sales actions

export const ALL_CHANNELS: readonly Channel[] = [
  "voice",
  "chat",
  "whatsapp",
  "sms",
  "email",
  "web",
  "ads",
  "crm",
] as const;

/** Channels that are outbound and therefore consent-gated for marketing. */
export const CONSENT_GATED_CHANNELS: readonly Channel[] = [
  "voice",
  "whatsapp",
  "sms",
  "email",
] as const;

/**
 * Provenance for every event. The single most important field in the system:
 * it is what makes a metric or a claim *auditable* rather than asserted.
 */
export interface EventSource {
  /** The producing system, e.g. "vapi", "meta-ads", "ga4", "stripe", "human". */
  system: string;
  /** Optional external identifier in that system, for reconciliation. */
  externalId?: string;
  /** Optional free-form note describing how the value was obtained. */
  note?: string;
}

/** ISO-8601 timestamp string. */
export type Timestamp = string;

export type Money = {
  /** Minor units (e.g. cents) to avoid floating-point drift on currency. */
  amountMinor: number;
  currency: "USD" | "EUR" | "GBP";
};
