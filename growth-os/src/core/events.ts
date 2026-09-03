/**
 * The event vocabulary — the complete set of facts the system can record.
 *
 * These are *domain events* in the event-sourcing sense (Fowler, 2005): every
 * change to system state is captured as an immutable event, and all read
 * models and metrics are derived by folding over the log. This is what lets a
 * single platform unify channels that TechInstance stitches together across
 * GoHighLevel + Vapi + Meta + GA4 — here they all emit into one log.
 *
 * @see https://martinfowler.com/eaaDev/EventSourcing.html
 */
import type { Channel, EventSource, Money, Timestamp } from "./types";

interface BaseEvent {
  /** Stable identifier for this specific fact. */
  id: string;
  /** The contact/lead this fact is about. */
  contactId: string;
  /** When the fact actually happened (business time). */
  occurredAt: Timestamp;
  /** Where the fact came from — provenance is mandatory, never optional. */
  source: EventSource;
}

/** A lead/contact first became known to the system. */
export interface ContactIdentified extends BaseEvent {
  type: "ContactIdentified";
  channel: Channel;
  traits: {
    name?: string;
    email?: string;
    phone?: string;
  };
}

/** Consent was granted for outbound contact on a channel (governance). */
export interface ConsentGranted extends BaseEvent {
  type: "ConsentGranted";
  channel: Channel;
  /** Lawful basis captured at collection time. */
  basis: "express-written" | "express-oral" | "opt-in" | "existing-relationship";
  /** The exact text/context the contact agreed to (evidence). */
  evidence: string;
}

/** Consent was revoked (opt-out) for a channel. Propagates system-wide. */
export interface ConsentRevoked extends BaseEvent {
  type: "ConsentRevoked";
  channel: Channel;
  reason?: string;
}

/** An inbound or outbound message on a messaging channel. */
export interface MessageLogged extends BaseEvent {
  type: "MessageLogged";
  channel: Extract<Channel, "chat" | "whatsapp" | "sms" | "email">;
  direction: "inbound" | "outbound";
  /** Redacted preview only — raw content is never stored on the event. */
  preview: string;
}

/** A voice AI call completed. Mirrors the metrics TechInstance advertises. */
export interface CallCompleted extends BaseEvent {
  type: "CallCompleted";
  channel: "voice";
  direction: "inbound" | "outbound";
  durationSeconds: number;
  /** Median model round-trip latency observed on the call, in ms. */
  latencyMsP50: number;
  /** Whether the AI resolved the call with no human handoff. */
  resolvedByAi: boolean;
}

/** An appointment was booked (by a human or an AI booking agent). */
export interface AppointmentBooked extends BaseEvent {
  type: "AppointmentBooked";
  channel: Channel;
  scheduledFor: Timestamp;
}

/** Paid-media spend attributed to acquiring/touching this contact. */
export interface AdSpendRecorded extends BaseEvent {
  type: "AdSpendRecorded";
  channel: "ads";
  platform: "meta" | "google" | "tiktok" | "linkedin";
  cost: Money;
}

/** The deal for this contact changed pipeline stage. */
export interface DealStageChanged extends BaseEvent {
  type: "DealStageChanged";
  channel: "crm";
  from: string | null;
  to: string;
}

/** The deal was won — revenue is recognized here, with its source. */
export interface DealWon extends BaseEvent {
  type: "DealWon";
  channel: "crm";
  value: Money;
}

/** The deal was lost. */
export interface DealLost extends BaseEvent {
  type: "DealLost";
  channel: "crm";
  reason?: string;
}

/**
 * A decision made by the orchestration layer, recorded as a first-class fact
 * so that AI actions are as auditable as everything else in the system.
 */
export interface DecisionRecorded extends BaseEvent {
  type: "DecisionRecorded";
  channel: "crm";
  /** The action the orchestrator recommended. */
  action: string;
  /** Which channel the action targets, if any. */
  targetChannel: Channel | null;
  /** Whether governance allowed the action to proceed. */
  allowed: boolean;
  rationale: string;
  /** Which model provider produced the recommendation. */
  provider: string;
}

/** The discriminated union of every fact the system understands. */
export type GrowthEvent =
  | ContactIdentified
  | ConsentGranted
  | ConsentRevoked
  | MessageLogged
  | CallCompleted
  | AppointmentBooked
  | AdSpendRecorded
  | DealStageChanged
  | DealWon
  | DealLost
  | DecisionRecorded;

export type GrowthEventType = GrowthEvent["type"];

/** A `GrowthEvent` after it has been committed to the store (see eventStore). */
export type StoredEvent<E extends GrowthEvent = GrowthEvent> = E & {
  /** Monotonic global sequence number assigned at commit time. */
  sequence: number;
  /** When the fact was committed to the log (system time). */
  recordedAt: Timestamp;
  /** SHA-256 over the canonical event + previous hash — the tamper-evidence chain. */
  hash: string;
  /** The hash of the previous event in the log (genesis = 64 zeros). */
  prevHash: string;
};
