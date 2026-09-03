/**
 * Consent ledger — a read model projected from ConsentGranted / ConsentRevoked
 * events, plus the guardrail the rest of the system asks before any outbound
 * marketing touch.
 *
 * Why this is a first-class module and not an afterthought: TechInstance sells
 * AI voice, WhatsApp, SMS and email outreach but says nothing about consent.
 * In the US the FCC confirmed (Feb 2024) that AI-generated voices are
 * "artificial or prerecorded" under the TCPA and require prior express consent;
 * marketing/telemarketing calls additionally require *prior express written*
 * consent and a working opt-out.
 *
 * @see https://www.fcc.gov/document/fcc-makes-ai-generated-voices-robocalls-illegal
 * @see https://www.fcc.gov/document/fcc-confirms-tcpa-applies-ai-technologies-generate-human-voices
 */
import type { EventStore } from "../core/eventStore";
import type { StoredEvent } from "../core/events";
import type { Channel } from "../core/types";
import { CONSENT_GATED_CHANNELS } from "../core/types";

export interface ConsentRecord {
  channel: Channel;
  status: "granted" | "revoked" | "unknown";
  basis?: string;
  /** The event that established the current status — the audit pointer. */
  evidenceEventId?: string;
  since?: string;
}

export interface ConsentState {
  contactId: string;
  byChannel: Record<string, ConsentRecord>;
}

/** Fold a contact's events into their current consent state. */
export function projectConsent(
  store: EventStore,
  contactId: string,
): ConsentState {
  const byChannel: Record<string, ConsentRecord> = {};
  for (const event of store.byContact(contactId)) {
    applyConsentEvent(byChannel, event);
  }
  return { contactId, byChannel };
}

function applyConsentEvent(
  byChannel: Record<string, ConsentRecord>,
  event: StoredEvent,
): void {
  if (event.type === "ConsentGranted") {
    byChannel[event.channel] = {
      channel: event.channel,
      status: "granted",
      basis: event.basis,
      evidenceEventId: event.id,
      since: event.occurredAt,
    };
  } else if (event.type === "ConsentRevoked") {
    byChannel[event.channel] = {
      channel: event.channel,
      status: "revoked",
      evidenceEventId: event.id,
      since: event.occurredAt,
    };
  }
}

export interface ConsentDecision {
  allowed: boolean;
  /** Machine-readable reason, safe to log and to show an auditor. */
  reason: string;
  record?: ConsentRecord;
}

/**
 * The single guard every outbound action must pass. Channels that are not
 * consent-gated (e.g. serving a web page) are always allowed; gated channels
 * require an explicit, un-revoked grant.
 */
export function canContact(
  state: ConsentState,
  channel: Channel,
): ConsentDecision {
  if (!CONSENT_GATED_CHANNELS.includes(channel)) {
    return { allowed: true, reason: `channel '${channel}' is not consent-gated` };
  }
  const record = state.byChannel[channel];
  if (!record || record.status === "unknown") {
    return {
      allowed: false,
      reason: `no consent on record for '${channel}' — outbound blocked`,
    };
  }
  if (record.status === "revoked") {
    return {
      allowed: false,
      reason: `consent for '${channel}' was revoked (opt-out) on ${record.since}`,
      record,
    };
  }
  return {
    allowed: true,
    reason: `consent granted for '${channel}' (${record.basis}) — evidence ${record.evidenceEventId}`,
    record,
  };
}
