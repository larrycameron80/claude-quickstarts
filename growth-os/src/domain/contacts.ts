/**
 * Contact profile — a read model projected from the full event log.
 *
 * This is the "360° customer view" that a fragmented stack promises but rarely
 * delivers: because every channel emits into one log, a contact's ads →
 * landing page → chat → voice call → booking → deal journey is reconstructable
 * exactly, in order, with provenance on each step.
 */
import type { EventStore } from "../core/eventStore";
import type { StoredEvent } from "../core/events";
import type { Channel, Money } from "../core/types";
import { projectConsent, type ConsentState } from "./consent";

export interface JourneyStep {
  sequence: number;
  occurredAt: string;
  type: string;
  channel: Channel | null;
  summary: string;
  sourceSystem: string;
}

export interface ContactProfile {
  contactId: string;
  name?: string;
  email?: string;
  phone?: string;
  /** Channels this contact has ever been touched on. */
  channelsTouched: Channel[];
  /** Current pipeline stage, or null if no deal has started. */
  stage: string | null;
  status: "open" | "won" | "lost";
  /** Recognized revenue if the deal was won. */
  wonValue?: Money;
  consent: ConsentState;
  /** Full ordered journey — the audit-grade timeline. */
  journey: JourneyStep[];
}

function channelOf(event: StoredEvent): Channel | null {
  return "channel" in event ? (event.channel as Channel) : null;
}

function summarize(event: StoredEvent): string {
  switch (event.type) {
    case "ContactIdentified":
      return `Identified via ${event.channel}`;
    case "ConsentGranted":
      return `Consent granted for ${event.channel} (${event.basis})`;
    case "ConsentRevoked":
      return `Consent revoked for ${event.channel}`;
    case "MessageLogged":
      return `${event.direction} ${event.channel}: ${event.preview}`;
    case "CallCompleted":
      return `Voice call (${event.durationSeconds}s, p50 ${event.latencyMsP50}ms, ${
        event.resolvedByAi ? "AI-resolved" : "handed off"
      })`;
    case "AppointmentBooked":
      return `Appointment booked for ${event.scheduledFor}`;
    case "AdSpendRecorded":
      return `Ad spend on ${event.platform}: ${money(event.cost)}`;
    case "DealStageChanged":
      return `Stage ${event.from ?? "—"} → ${event.to}`;
    case "DealWon":
      return `Deal won: ${money(event.value)}`;
    case "DealLost":
      return `Deal lost${event.reason ? ` (${event.reason})` : ""}`;
    case "DecisionRecorded":
      return `Decision: ${event.action} [${event.allowed ? "allowed" : "blocked"}]`;
  }
}

function money(m: Money): string {
  return `${(m.amountMinor / 100).toFixed(2)} ${m.currency}`;
}

/** Build the full profile for a contact by folding their events. */
export function projectContact(
  store: EventStore,
  contactId: string,
): ContactProfile {
  const events = store.byContact(contactId);
  const profile: ContactProfile = {
    contactId,
    channelsTouched: [],
    stage: null,
    status: "open",
    consent: projectConsent(store, contactId),
    journey: [],
  };
  const channels = new Set<Channel>();

  for (const event of events) {
    const channel = channelOf(event);
    if (channel) channels.add(channel);

    if (event.type === "ContactIdentified") {
      profile.name ??= event.traits.name;
      profile.email ??= event.traits.email;
      profile.phone ??= event.traits.phone;
    } else if (event.type === "DealStageChanged") {
      profile.stage = event.to;
    } else if (event.type === "DealWon") {
      profile.status = "won";
      profile.stage = "won";
      profile.wonValue = event.value;
    } else if (event.type === "DealLost") {
      profile.status = "lost";
      profile.stage = "lost";
    }

    profile.journey.push({
      sequence: event.sequence,
      occurredAt: event.occurredAt,
      type: event.type,
      channel,
      summary: summarize(event),
      sourceSystem: event.source.system,
    });
  }

  profile.channelsTouched = [...channels];
  return profile;
}

/** Build profiles for every contact in the store. */
export function projectAllContacts(store: EventStore): ContactProfile[] {
  return store.contactIds().map((id) => projectContact(store, id));
}
