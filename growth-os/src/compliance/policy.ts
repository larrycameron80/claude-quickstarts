/**
 * Compliance policy engine — the difference between "we have consent" and "this
 * specific outbound touch is lawful right now."
 *
 * The consent ledger answers *whether* a contact opted in. Real outreach also
 * has to satisfy, at send time:
 *
 *  - **Consent freshness.** Consent goes stale; a grant from three years ago is
 *    not a defense. Configurable TTL.
 *  - **Calling-hours windows.** The FCC's Telemarketing Sales Rule restricts
 *    telemarketing calls to 8:00 a.m.–9:00 p.m. in the *called party's* local
 *    time. (16 CFR 310.4(c).)
 *  - **Frequency caps.** Too many touches in a window is both bad practice and a
 *    harassment risk.
 *  - **Suppression / Do-Not-Contact.** An explicit deny list always wins.
 *
 * None of this appears in the TechInstance catalog. Here it is one gate every
 * outbound action passes, returning a per-rule, auditable decision.
 *
 * @see https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-310 (TSR)
 */
import type { EventStore } from "../core/eventStore";
import type { Channel } from "../core/types";
import { CONSENT_GATED_CHANNELS } from "../core/types";
import { projectConsent, canContact } from "../domain/consent";

export interface PolicyConfig {
  /** Consent older than this is treated as expired. Default 365 days. */
  consentTtlDays: number;
  /** Local-time calling window (inclusive start, exclusive end), 24h. Default 8–21. */
  quietHours: { startHour: number; endHour: number };
  /** Max outbound touches per channel in the trailing window. Default 3 / 24h. */
  frequencyCap: { maxPer24h: number };
  /** Contact ids that must never be contacted. */
  suppression: ReadonlySet<string>;
}

export const DEFAULT_POLICY: PolicyConfig = {
  consentTtlDays: 365,
  quietHours: { startHour: 8, endHour: 21 },
  frequencyCap: { maxPer24h: 3 },
  suppression: new Set<string>(),
};

export interface PolicyInput {
  contactId: string;
  channel: Channel;
  /** Proposed send time (defaults to now). */
  at?: Date;
  /** Called party's UTC offset in minutes (e.g. -420 for PDT). Default 0. */
  timezoneOffsetMinutes?: number;
}

export interface RuleResult {
  rule: "suppression" | "consent" | "consent_freshness" | "quiet_hours" | "frequency_cap";
  ok: boolean;
  detail: string;
}

export interface PolicyDecision {
  allowed: boolean;
  contactId: string;
  channel: Channel;
  results: RuleResult[];
  /** First failing rule, for a one-line reason. */
  blockedBy?: RuleResult["rule"];
}

export class PolicyEngine {
  private readonly config: PolicyConfig;

  constructor(
    private readonly store: EventStore,
    config: Partial<PolicyConfig> = {},
  ) {
    this.config = {
      ...DEFAULT_POLICY,
      ...config,
      quietHours: { ...DEFAULT_POLICY.quietHours, ...config.quietHours },
      frequencyCap: { ...DEFAULT_POLICY.frequencyCap, ...config.frequencyCap },
      suppression: config.suppression ?? DEFAULT_POLICY.suppression,
    };
  }

  /** Count outbound touches on a channel in the trailing 24h before `at`. */
  private recentOutbound(contactId: string, channel: Channel, at: number): number {
    const windowStart = at - 86_400_000;
    let count = 0;
    for (const e of this.store.byContact(contactId)) {
      const ts = Date.parse(e.occurredAt);
      if (ts <= windowStart || ts > at) continue;
      if (e.type === "MessageLogged" && e.direction === "outbound" && e.channel === channel) count++;
      else if (e.type === "CallCompleted" && e.direction === "outbound" && channel === "voice") count++;
    }
    return count;
  }

  evaluate(input: PolicyInput): PolicyDecision {
    const at = input.at ?? new Date();
    const atMs = at.getTime();
    const results: RuleResult[] = [];
    const gated = CONSENT_GATED_CHANNELS.includes(input.channel);

    // 1. Suppression / DNC — always wins.
    const suppressed = this.config.suppression.has(input.contactId);
    results.push({
      rule: "suppression",
      ok: !suppressed,
      detail: suppressed ? "contact is on the suppression / do-not-contact list" : "not suppressed",
    });

    // 2. Consent (only for gated channels).
    const consentState = projectConsent(this.store, input.contactId);
    const consent = canContact(consentState, input.channel);
    results.push({ rule: "consent", ok: consent.allowed, detail: consent.reason });

    // 3. Consent freshness.
    if (gated && consent.allowed && consent.record?.since) {
      const ageDays = (atMs - Date.parse(consent.record.since)) / 86_400_000;
      const fresh = ageDays <= this.config.consentTtlDays;
      results.push({
        rule: "consent_freshness",
        ok: fresh,
        detail: fresh
          ? `consent is ${ageDays.toFixed(0)}d old (≤ ${this.config.consentTtlDays}d TTL)`
          : `consent is ${ageDays.toFixed(0)}d old, exceeding ${this.config.consentTtlDays}d TTL — re-consent required`,
      });
    } else {
      results.push({ rule: "consent_freshness", ok: true, detail: gated ? "n/a" : "channel not consent-gated" });
    }

    // 4. Quiet hours (called party's local time = UTC + their offset).
    const localMs = atMs + (input.timezoneOffsetMinutes ?? 0) * 60_000;
    const localHour = new Date(localMs).getUTCHours();
    const { startHour, endHour } = this.config.quietHours;
    const withinWindow = localHour >= startHour && localHour < endHour;
    results.push({
      rule: "quiet_hours",
      ok: withinWindow,
      detail: withinWindow
        ? `local hour ${localHour}:00 is within ${startHour}:00–${endHour}:00`
        : `local hour ${localHour}:00 is outside the ${startHour}:00–${endHour}:00 calling window`,
    });

    // 5. Frequency cap.
    const recent = this.recentOutbound(input.contactId, input.channel, atMs);
    const underCap = recent < this.config.frequencyCap.maxPer24h;
    results.push({
      rule: "frequency_cap",
      ok: underCap,
      detail: underCap
        ? `${recent}/${this.config.frequencyCap.maxPer24h} outbound ${input.channel} touches in trailing 24h`
        : `frequency cap reached: ${recent}/${this.config.frequencyCap.maxPer24h} outbound ${input.channel} touches in trailing 24h`,
    });

    const firstFail = results.find((r) => !r.ok);
    return {
      allowed: !firstFail,
      contactId: input.contactId,
      channel: input.channel,
      results,
      blockedBy: firstFail?.rule,
    };
  }
}
