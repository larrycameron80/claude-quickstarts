/**
 * The orchestration layer — the capability TechInstance sells as separate bots
 * (voice bot, chat bot, qualification bot) unified into one decision engine
 * that sees a contact's *entire* cross-channel journey and picks the single
 * next-best-action.
 *
 * Three properties that a bag of point-solution bots cannot provide:
 *
 *  1. **Whole-journey context.** The decision is grounded in one profile folded
 *     from every channel's events, not a single bot's local view.
 *  2. **Non-negotiable governance.** The model *recommends*; the consent guard
 *     *decides*. A recommendation to contact a channel without consent is
 *     overridden to a safe action — the model can never route around the law.
 *  3. **Full auditability.** Every decision (allowed or blocked) is written back
 *     to the event log as a DecisionRecorded fact, so AI actions are as
 *     traceable as everything else.
 */
import type { EventStore } from "../core/eventStore";
import type { Channel } from "../core/types";
import { projectContact, type ContactProfile } from "../domain/contacts";
import { canContact, type ConsentDecision } from "../domain/consent";
import { redact } from "../governance/pii";
import type { PolicyEngine, PolicyDecision } from "../compliance/policy";
import { authorize, type Actor } from "../security/rbac";
import type { ModelProvider, NextBestAction } from "./provider";

const SYSTEM_PROMPT = [
  "You are the growth orchestrator for a revenue team.",
  "Given a contact's complete cross-channel journey, choose the single best next action.",
  "Prefer actions that advance the deal while respecting the contact's engagement level.",
  "You do not have authority to bypass consent; a separate governance layer enforces it.",
].join(" ");

export interface OrchestrationDecision {
  contactId: string;
  /** The model's raw recommendation. */
  recommendation: NextBestAction;
  /** The governance ruling on the recommended channel. */
  consent: ConsentDecision | null;
  /** The full policy ruling, when a PolicyEngine is configured. */
  policy: PolicyDecision | null;
  /** Whether the recommendation was allowed to stand. */
  allowed: boolean;
  /** The action that will actually be taken after governance. */
  effectiveAction: string;
  effectiveChannel: Channel | null;
  provider: string;
  /** The DecisionRecorded event id written to the ledger. */
  recordedEventId: string;
  /** What was stripped before the contact data reached the model. */
  redactions: { email: number; phone: number; number: number };
}

export interface OrchestratorOptions {
  /** Inject a deterministic id/clock in tests. */
  idFactory?: () => string;
  now?: () => Date;
  /**
   * Optional full compliance policy. When set, it is authoritative over the
   * recommended channel (consent + freshness + quiet hours + frequency + DNC).
   * When unset, the basic consent guard applies.
   */
  policy?: PolicyEngine;
  /**
   * Optional acting identity. When set, the orchestrator authorizes
   * `orchestration:run` before deciding and stamps the actor on the recorded
   * decision, so AI actions are attributable.
   */
  actor?: Actor;
}

export class Orchestrator {
  private seq = 0;

  constructor(
    private readonly store: EventStore,
    private readonly provider: ModelProvider,
    private readonly opts: OrchestratorOptions = {},
  ) {}

  private nextId(): string {
    if (this.opts.idFactory) return this.opts.idFactory();
    this.seq += 1;
    return `decision-${Date.now()}-${this.seq}`;
  }

  /** Render a contact profile as a compact, PII-free brief for the model. */
  private brief(profile: ContactProfile): { text: string; redactions: { email: number; phone: number; number: number } } {
    const recent = profile.journey.slice(-8);
    const raw = [
      `Contact: ${profile.contactId}`,
      // Identity is included so the model has context, then redacted below —
      // demonstrating data-minimization at the trust boundary.
      `Identity: ${profile.name ?? "unknown"} <${profile.email ?? "no-email"}> ${profile.phone ?? ""}`.trim(),
      `Status: ${profile.status}`,
      `Stage: ${profile.stage ?? "none"}`,
      `Channels touched: ${profile.channelsTouched.join(", ") || "none"}`,
      "Recent journey:",
      ...recent.map((s) => `  - [${s.type}] ${s.summary} (via ${s.sourceSystem})`),
    ].join("\n");
    const { text, counts } = redact(raw);
    return { text, redactions: counts };
  }

  /** Decide and enforce the next-best-action for one contact. */
  async decideFor(contactId: string): Promise<OrchestrationDecision> {
    // Authorization: an acting identity must hold orchestration:run.
    if (this.opts.actor) authorize(this.opts.actor, "orchestration:run");
    const profile = projectContact(this.store, contactId);
    const { text, redactions } = this.brief(profile);

    const recommendation = await this.provider.decide({
      system: SYSTEM_PROMPT,
      user: text,
    });

    // Governance is authoritative over the model.
    let consent: ConsentDecision | null = null;
    let policy: PolicyDecision | null = null;
    let allowed = true;
    let reason = "";
    let effectiveAction = recommendation.action;
    let effectiveChannel = recommendation.targetChannel;

    if (recommendation.targetChannel) {
      consent = canContact(profile.consent, recommendation.targetChannel);
      if (this.opts.policy) {
        // Full policy is authoritative: consent + freshness + quiet hours +
        // frequency cap + suppression.
        policy = this.opts.policy.evaluate({
          contactId,
          channel: recommendation.targetChannel,
          at: this.opts.now?.() ?? new Date(),
        });
        allowed = policy.allowed;
        reason = allowed
          ? "all policy rules passed"
          : `blocked by ${policy.blockedBy}: ${policy.results.find((r) => !r.ok)?.detail}`;
      } else {
        allowed = consent.allowed;
        reason = consent.reason;
      }
      if (!allowed) {
        // Downgrade to a compliant, non-outbound action instead of the block.
        effectiveAction = `HELD (${policy?.blockedBy ?? "consent"}): ${recommendation.action}`;
        effectiveChannel = null;
      }
    }

    const eventId = this.nextId();
    const recorded = this.store.append({
      id: eventId,
      type: "DecisionRecorded",
      contactId,
      channel: "crm",
      occurredAt: (this.opts.now?.() ?? new Date()).toISOString(),
      action: recommendation.action,
      targetChannel: recommendation.targetChannel,
      allowed,
      rationale: allowed
        ? recommendation.rationale
        : `${recommendation.rationale} | Overridden by governance: ${reason}`,
      provider: this.provider.name,
      source: {
        system: "orchestrator",
        note: `provider=${this.provider.name}${this.opts.actor ? ` actor=${this.opts.actor.id}` : ""}`,
      },
    });

    return {
      contactId,
      recommendation,
      consent,
      policy,
      allowed,
      effectiveAction,
      effectiveChannel,
      provider: this.provider.name,
      recordedEventId: recorded.id,
      redactions,
    };
  }

  /** Decide for every contact in the store. */
  async decideForAll(): Promise<OrchestrationDecision[]> {
    const out: OrchestrationDecision[] = [];
    for (const id of this.store.contactIds()) {
      out.push(await this.decideFor(id));
    }
    return out;
  }
}
