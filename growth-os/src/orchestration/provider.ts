/**
 * Model-provider abstraction — the seam that removes vendor lock-in.
 *
 * TechInstance's voice stack is "Vapi + OpenAI + Twilio"; swapping the model
 * means re-plumbing the integration. Here the orchestrator depends only on this
 * interface, so the same reasoning logic runs on a deterministic mock (default,
 * offline), on Claude, or on any future provider — one file changes, not the
 * system.
 */

export interface NextBestAction {
  /** Short imperative action, e.g. "Call to confirm appointment". */
  action: string;
  /** Which channel the action targets, or null for an internal/no-op action. */
  targetChannel:
    | "voice"
    | "chat"
    | "whatsapp"
    | "sms"
    | "email"
    | "web"
    | "ads"
    | "crm"
    | null;
  /** 0..1 confidence in the recommendation. */
  confidence: number;
  /** Why this action, grounded in the contact's journey. */
  rationale: string;
}

export interface DecisionRequest {
  /** System prompt describing the orchestrator's role and constraints. */
  system: string;
  /** Redacted, structured description of the contact and their journey. */
  user: string;
}

export interface ModelProvider {
  /** Stable name recorded on every decision for auditability. */
  readonly name: string;
  /** Produce a next-best-action. Implementations must not throw for empty input. */
  decide(request: DecisionRequest): Promise<NextBestAction>;
}

/** Parse a model's text output into a NextBestAction, defensively. */
export function parseAction(text: string, providerName: string): NextBestAction {
  const fallback: NextBestAction = {
    action: "Review manually",
    targetChannel: null,
    confidence: 0,
    rationale: `Could not parse a structured action from ${providerName} output`,
  };
  try {
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) return fallback;
    const parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1)) as Partial<NextBestAction>;
    if (typeof parsed.action !== "string") return fallback;
    return {
      action: parsed.action,
      targetChannel: (parsed.targetChannel ?? null) as NextBestAction["targetChannel"],
      confidence:
        typeof parsed.confidence === "number"
          ? Math.max(0, Math.min(1, parsed.confidence))
          : 0.5,
      rationale: typeof parsed.rationale === "string" ? parsed.rationale : "",
    };
  } catch {
    return fallback;
  }
}
