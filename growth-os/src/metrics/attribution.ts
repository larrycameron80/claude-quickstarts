/**
 * Multi-touch attribution — replacing "blended ROAS" hand-waving with a model
 * you can name, reproduce, and challenge.
 *
 * The metrics engine reports blended ROAS (all revenue over all spend), which
 * the gap analysis flags as coarse. Real credit assignment needs an explicit
 * model. Here four standard models run over the same event log, each crediting a
 * won deal's revenue across the touchpoints that preceded it, and each carrying
 * its own methodology and provenance so a skeptic can audit the split.
 */
import type { EventStore } from "../core/eventStore";
import type { StoredEvent } from "../core/events";
import type { Channel } from "../core/types";

export type AttributionModel = "first_touch" | "last_touch" | "linear" | "time_decay";

/** Event types that count as marketing/engagement touches. */
const TOUCH_TYPES = new Set([
  "ContactIdentified",
  "AdSpendRecorded",
  "MessageLogged",
  "CallCompleted",
  "AppointmentBooked",
]);

const HALF_LIFE_DAYS = 7;

interface Touch {
  channel: Channel;
  at: number;
  eventId: string;
}

export interface ChannelCredit {
  channel: Channel;
  /** Credited revenue in minor units. */
  creditedMinor: number;
  display: string;
  /** Number of touches that received credit on this channel. */
  touches: number;
}

export interface AttributionResult {
  model: AttributionModel;
  byChannel: ChannelCredit[];
  totalAttributedMinor: number;
  /** Won deals that had at least one preceding touch. */
  attributedDeals: number;
  /** Won deals with no preceding touch (revenue that could not be credited). */
  unattributedDeals: number;
  methodology: string;
  sourceEventIds: string[];
  computedAt: string;
}

function touchesForContact(events: readonly StoredEvent[], beforeTs: number): Touch[] {
  const touches: Touch[] = [];
  for (const e of events) {
    if (!TOUCH_TYPES.has(e.type)) continue;
    if (!("channel" in e)) continue;
    if (Date.parse(e.occurredAt) > beforeTs) continue;
    touches.push({ channel: e.channel as Channel, at: Date.parse(e.occurredAt), eventId: e.id });
  }
  return touches.sort((a, b) => a.at - b.at);
}

function weightsFor(model: AttributionModel, touches: Touch[], winTs: number): number[] {
  const n = touches.length;
  if (n === 0) return [];
  switch (model) {
    case "first_touch":
      return touches.map((_, i) => (i === 0 ? 1 : 0));
    case "last_touch":
      return touches.map((_, i) => (i === n - 1 ? 1 : 0));
    case "linear":
      return touches.map(() => 1 / n);
    case "time_decay": {
      const raw = touches.map((t) =>
        Math.pow(2, -((winTs - t.at) / 86_400_000) / HALF_LIFE_DAYS),
      );
      const sum = raw.reduce((s, w) => s + w, 0);
      return sum === 0 ? touches.map(() => 1 / n) : raw.map((w) => w / sum);
    }
  }
}

const METHODOLOGY: Record<AttributionModel, string> = {
  first_touch: "100% of a won deal's revenue is credited to the contact's earliest touch.",
  last_touch: "100% of a won deal's revenue is credited to the contact's most recent touch before the win.",
  linear: "A won deal's revenue is split equally across all preceding touches.",
  time_decay: `A won deal's revenue is split across preceding touches weighted by recency (half-life ${HALF_LIFE_DAYS} days).`,
};

/** Attribute all won revenue using one model. */
export function attribute(store: EventStore, model: AttributionModel): AttributionResult {
  const wins = store.byType("DealWon");
  const byChannel = new Map<Channel, { minor: number; touches: number }>();
  const sourceEventIds: string[] = [];
  let attributedDeals = 0;
  let unattributedDeals = 0;
  let totalAttributedMinor = 0;

  for (const win of wins) {
    const winTs = Date.parse(win.occurredAt);
    const touches = touchesForContact(store.byContact(win.contactId), winTs);
    if (touches.length === 0) {
      unattributedDeals += 1;
      continue;
    }
    attributedDeals += 1;
    sourceEventIds.push(win.id);
    const weights = weightsFor(model, touches, winTs);
    touches.forEach((t, i) => {
      const credit = Math.round(win.value.amountMinor * (weights[i] as number));
      if (credit === 0 && (weights[i] as number) === 0) return;
      const cur = byChannel.get(t.channel) ?? { minor: 0, touches: 0 };
      cur.minor += credit;
      cur.touches += 1;
      byChannel.set(t.channel, cur);
      totalAttributedMinor += credit;
      sourceEventIds.push(t.eventId);
    });
  }

  const channels: ChannelCredit[] = [...byChannel.entries()]
    .map(([channel, v]) => ({
      channel,
      creditedMinor: v.minor,
      display: `$${(v.minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      touches: v.touches,
    }))
    .sort((a, b) => b.creditedMinor - a.creditedMinor);

  return {
    model,
    byChannel: channels,
    totalAttributedMinor,
    attributedDeals,
    unattributedDeals,
    methodology: METHODOLOGY[model],
    sourceEventIds: [...new Set(sourceEventIds)],
    computedAt: new Date().toISOString(),
  };
}

/** Run all four models for side-by-side comparison. */
export function attributionTable(store: EventStore): AttributionResult[] {
  return (["first_touch", "last_touch", "linear", "time_decay"] as const).map((m) =>
    attribute(store, m),
  );
}
