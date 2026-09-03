/**
 * Deterministic, offline model provider.
 *
 * Encodes a transparent next-best-action heuristic so the whole system runs,
 * tests, and demos with zero API keys and zero network — and so tests can
 * assert exact behavior. In production you would swap in `anthropicProvider`;
 * the orchestrator cannot tell the difference.
 */
import type { DecisionRequest, ModelProvider, NextBestAction } from "./provider";

export class MockProvider implements ModelProvider {
  readonly name = "mock-heuristic-v1";

  async decide(request: DecisionRequest): Promise<NextBestAction> {
    const u = request.user.toLowerCase();

    if (u.includes("status: won")) {
      return {
        action: "Send onboarding sequence and request a referral",
        targetChannel: "email",
        confidence: 0.7,
        rationale: "Deal is won; focus shifts to onboarding and referral capture.",
      };
    }
    if (u.includes("appointment booked")) {
      return {
        action: "Send appointment reminder and confirmation",
        targetChannel: "whatsapp",
        confidence: 0.82,
        rationale: "An appointment exists; a reminder reduces no-show risk.",
      };
    }
    if (u.includes("voice call") && u.includes("handed off")) {
      return {
        action: "Follow up on the unresolved voice call",
        targetChannel: "voice",
        confidence: 0.78,
        rationale: "A prior call was handed off without resolution; close the loop.",
      };
    }
    if (u.includes("inbound chat") || u.includes("inbound whatsapp")) {
      return {
        action: "Qualify the inbound lead and offer a booking slot",
        targetChannel: "chat",
        confidence: 0.75,
        rationale: "Recent inbound intent signals readiness to be qualified.",
      };
    }
    if (u.includes("identified via ads")) {
      return {
        action: "Nurture the paid lead with a value-first message",
        targetChannel: "email",
        confidence: 0.6,
        rationale: "Ad-sourced lead with no deeper engagement yet; warm before selling.",
      };
    }
    return {
      action: "Send a re-engagement touch",
      targetChannel: "email",
      confidence: 0.4,
      rationale: "No strong recent signal; a light re-engagement is the safe next step.",
    };
  }
}
