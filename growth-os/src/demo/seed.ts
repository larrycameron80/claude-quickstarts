/**
 * Deterministic seed data — five realistic cross-channel journeys.
 *
 * The clock is fixed and monotonic so the log (and therefore its hash chain and
 * every derived metric) is byte-for-byte reproducible on every run. This is the
 * demo's own small proof of the platform's central claim: same events in, same
 * verifiable numbers out.
 */
import { EventStore } from "../core/eventStore";
import type { GrowthEvent } from "../core/events";
import type { Money } from "../core/types";

const usd = (dollars: number): Money => ({
  amountMinor: Math.round(dollars * 100),
  currency: "USD",
});

/** A monotonic clock starting at a fixed instant, +1 minute per commit. */
function fixedClock(): () => Date {
  let t = Date.parse("2026-01-06T09:00:00.000Z");
  return () => {
    const d = new Date(t);
    t += 60_000;
    return d;
  };
}

/** Business time helper: day D at hour H of the seed window. */
function at(dayOffset: number, hour = 12): string {
  const base = Date.parse("2026-01-06T00:00:00.000Z");
  return new Date(base + dayOffset * 86_400_000 + hour * 3_600_000).toISOString();
}

export function buildSeededStore(): EventStore {
  const store = new EventStore(fixedClock());
  const events: GrowthEvent[] = [];
  let n = 0;
  const id = (prefix: string) => `${prefix}-${(++n).toString().padStart(3, "0")}`;

  // ── Contact 1: Apex Realty — paid lead, AI-resolved call, WON ──────────────
  events.push(
    {
      id: id("evt"),
      type: "ContactIdentified",
      contactId: "apex-realty",
      occurredAt: at(0, 9),
      channel: "ads",
      traits: { name: "Apex Realty Group", email: "ops@apexrealty.example", phone: "+1 415 555 0101" },
      source: { system: "meta-ads", externalId: "lead_9001" },
    },
    {
      id: id("evt"),
      type: "AdSpendRecorded",
      contactId: "apex-realty",
      occurredAt: at(0, 9),
      channel: "ads",
      platform: "meta",
      cost: usd(420),
      source: { system: "meta-ads", externalId: "camp_re_01" },
    },
    {
      id: id("evt"),
      type: "ConsentGranted",
      contactId: "apex-realty",
      occurredAt: at(0, 10),
      channel: "email",
      basis: "opt-in",
      evidence: "Checked 'email me updates' on landing page form v3",
      source: { system: "landing-page", externalId: "form_v3" },
    },
    {
      id: id("evt"),
      type: "ConsentGranted",
      contactId: "apex-realty",
      occurredAt: at(0, 10),
      channel: "voice",
      basis: "express-written",
      evidence: "Signed callback authorization on booking form",
      source: { system: "landing-page", externalId: "form_v3" },
    },
    {
      id: id("evt"),
      type: "MessageLogged",
      contactId: "apex-realty",
      occurredAt: at(0, 11),
      channel: "chat",
      direction: "inbound",
      preview: "Do you handle multi-agent brokerages?",
      source: { system: "site-chat" },
    },
    {
      id: id("evt"),
      type: "CallCompleted",
      contactId: "apex-realty",
      occurredAt: at(1, 14),
      channel: "voice",
      direction: "outbound",
      durationSeconds: 240,
      latencyMsP50: 380,
      resolvedByAi: true,
      source: { system: "vapi", externalId: "call_5501" },
    },
    {
      id: id("evt"),
      type: "AppointmentBooked",
      contactId: "apex-realty",
      occurredAt: at(1, 14),
      channel: "voice",
      scheduledFor: at(3, 16),
      source: { system: "vapi", externalId: "call_5501" },
    },
    {
      id: id("evt"),
      type: "DealStageChanged",
      contactId: "apex-realty",
      occurredAt: at(0, 9),
      channel: "crm",
      from: null,
      to: "lead",
      source: { system: "crm" },
    },
    {
      id: id("evt"),
      type: "DealStageChanged",
      contactId: "apex-realty",
      occurredAt: at(3, 16),
      channel: "crm",
      from: "lead",
      to: "qualified",
      source: { system: "crm" },
    },
    {
      id: id("evt"),
      type: "DealWon",
      contactId: "apex-realty",
      occurredAt: at(6, 11),
      channel: "crm",
      value: usd(12_500),
      source: { system: "stripe", externalId: "pi_apex_01" },
    },
  );

  // ── Contact 2: HomeServ Pro — voice-heavy, one handoff, WON ────────────────
  events.push(
    {
      id: id("evt"),
      type: "ContactIdentified",
      contactId: "homeserv-pro",
      occurredAt: at(0, 8),
      channel: "web",
      traits: { name: "HomeServ Pro", phone: "+1 415 555 0180" },
      source: { system: "ga4", externalId: "session_7712" },
    },
    {
      id: id("evt"),
      type: "ConsentGranted",
      contactId: "homeserv-pro",
      occurredAt: at(0, 8),
      channel: "voice",
      basis: "express-written",
      evidence: "Requested callback with written authorization",
      source: { system: "web-form" },
    },
    {
      id: id("evt"),
      type: "CallCompleted",
      contactId: "homeserv-pro",
      occurredAt: at(0, 15),
      channel: "voice",
      direction: "inbound",
      durationSeconds: 95,
      latencyMsP50: 610,
      resolvedByAi: false, // handed off to a human
      source: { system: "vapi", externalId: "call_5610" },
    },
    {
      id: id("evt"),
      type: "CallCompleted",
      contactId: "homeserv-pro",
      occurredAt: at(1, 10),
      channel: "voice",
      direction: "outbound",
      durationSeconds: 300,
      latencyMsP50: 410,
      resolvedByAi: true,
      source: { system: "vapi", externalId: "call_5611" },
    },
    {
      id: id("evt"),
      type: "AppointmentBooked",
      contactId: "homeserv-pro",
      occurredAt: at(1, 10),
      channel: "voice",
      scheduledFor: at(2, 13),
      source: { system: "vapi", externalId: "call_5611" },
    },
    {
      id: id("evt"),
      type: "DealStageChanged",
      contactId: "homeserv-pro",
      occurredAt: at(0, 8),
      channel: "crm",
      from: null,
      to: "lead",
      source: { system: "crm" },
    },
    {
      id: id("evt"),
      type: "DealWon",
      contactId: "homeserv-pro",
      occurredAt: at(4, 12),
      channel: "crm",
      value: usd(6_800),
      source: { system: "stripe", externalId: "pi_homeserv_01" },
    },
  );

  // ── Contact 3: UrbanThread — paid lead, email-only consent, OPEN ───────────
  // Demonstrates governance: NO voice consent on record → outbound voice blocked.
  events.push(
    {
      id: id("evt"),
      type: "ContactIdentified",
      contactId: "urbanthread",
      occurredAt: at(1, 9),
      channel: "ads",
      traits: { name: "UrbanThread Co.", email: "growth@urbanthread.example" },
      source: { system: "tiktok-ads", externalId: "lead_3310" },
    },
    {
      id: id("evt"),
      type: "AdSpendRecorded",
      contactId: "urbanthread",
      occurredAt: at(1, 9),
      channel: "ads",
      platform: "tiktok",
      cost: usd(260),
      source: { system: "tiktok-ads", externalId: "camp_ut_02" },
    },
    {
      id: id("evt"),
      type: "ConsentGranted",
      contactId: "urbanthread",
      occurredAt: at(1, 9),
      channel: "email",
      basis: "opt-in",
      evidence: "Newsletter double opt-in confirmed",
      source: { system: "esp", externalId: "sub_ut" },
    },
    {
      id: id("evt"),
      type: "MessageLogged",
      contactId: "urbanthread",
      occurredAt: at(2, 9),
      channel: "email",
      direction: "outbound",
      preview: "Here's the apparel growth playbook you asked for",
      source: { system: "esp" },
    },
    {
      id: id("evt"),
      type: "DealStageChanged",
      contactId: "urbanthread",
      occurredAt: at(1, 9),
      channel: "crm",
      from: null,
      to: "lead",
      source: { system: "crm" },
    },
  );

  // ── Contact 4: Stackly — chat lead, LOST ───────────────────────────────────
  events.push(
    {
      id: id("evt"),
      type: "ContactIdentified",
      contactId: "stackly",
      occurredAt: at(2, 13),
      channel: "chat",
      traits: { name: "Stackly", email: "founders@stackly.example" },
      source: { system: "site-chat" },
    },
    {
      id: id("evt"),
      type: "ConsentGranted",
      contactId: "stackly",
      occurredAt: at(2, 13),
      channel: "email",
      basis: "opt-in",
      evidence: "Requested SaaS setup guide by email",
      source: { system: "site-chat" },
    },
    {
      id: id("evt"),
      type: "DealStageChanged",
      contactId: "stackly",
      occurredAt: at(2, 13),
      channel: "crm",
      from: null,
      to: "lead",
      source: { system: "crm" },
    },
    {
      id: id("evt"),
      type: "DealLost",
      contactId: "stackly",
      occurredAt: at(5, 10),
      channel: "crm",
      reason: "Chose an in-house build",
      source: { system: "crm" },
    },
  );

  // ── Contact 5: ElitePlumb — organic lead, NO consent anywhere, OPEN ────────
  // Every consent-gated outbound channel must be blocked by governance.
  events.push(
    {
      id: id("evt"),
      type: "ContactIdentified",
      contactId: "eliteplumb",
      occurredAt: at(3, 11),
      channel: "web",
      traits: { name: "ElitePlumb Services" },
      source: { system: "ga4", externalId: "organic_search" },
    },
    {
      id: id("evt"),
      type: "DealStageChanged",
      contactId: "eliteplumb",
      occurredAt: at(3, 11),
      channel: "crm",
      from: null,
      to: "lead",
      source: { system: "crm" },
    },
  );

  // ── Contact 6: an anonymous inbound caller whose number matches Apex ───────
  // Same phone as apex-realty in different formatting → identity resolution
  // should merge them. No pipeline entry, so funnel metrics are unaffected.
  events.push({
    id: id("evt"),
    type: "ContactIdentified",
    contactId: "inbound-caller-77",
    occurredAt: at(1, 13),
    channel: "voice",
    traits: { phone: "+1 (415) 555-0101" },
    source: { system: "twilio", externalId: "caller_77" },
  });

  store.appendMany(events);
  return store;
}
