/**
 * Live Claude model provider.
 *
 * The @anthropic-ai/sdk import is dynamic so the rest of the system (and the
 * whole test suite) has no hard dependency on the package or on a network — the
 * provider is only constructed when a key is present. Per repo convention the
 * SDK client instance is named `client`.
 */
import {
  parseAction,
  type DecisionRequest,
  type ModelProvider,
  type NextBestAction,
} from "./provider";

const DEFAULT_MODEL = "claude-sonnet-5";

export interface AnthropicProviderOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
}

export class AnthropicProvider implements ModelProvider {
  readonly name: string;
  private readonly model: string;
  private readonly maxTokens: number;
  private readonly apiKey: string | undefined;

  constructor(opts: AnthropicProviderOptions = {}) {
    this.model = opts.model ?? process.env.GROWTH_OS_MODEL ?? DEFAULT_MODEL;
    this.maxTokens = opts.maxTokens ?? 512;
    this.apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
    this.name = `anthropic:${this.model}`;
  }

  async decide(request: DecisionRequest): Promise<NextBestAction> {
    if (!this.apiKey) {
      throw new Error(
        "AnthropicProvider requires ANTHROPIC_API_KEY. Run with the mock provider to work offline.",
      );
    }
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: this.apiKey });

    const message = await client.messages.create({
      model: this.model,
      max_tokens: this.maxTokens,
      system: `${request.system}\n\nRespond with ONLY a JSON object of the form {"action": string, "targetChannel": string|null, "confidence": number 0..1, "rationale": string}.`,
      messages: [{ role: "user", content: request.user }],
    });

    const text = message.content
      .filter((block): block is { type: "text"; text: string } & typeof block =>
        block.type === "text",
      )
      .map((block) => block.text)
      .join("\n");

    return parseAction(text, this.name);
  }
}

/**
 * Pick a provider based on the environment: live Claude when a key is present,
 * otherwise the deterministic mock. This is the one place the choice is made.
 */
export async function resolveProvider(): Promise<ModelProvider> {
  if (process.env.ANTHROPIC_API_KEY) {
    return new AnthropicProvider();
  }
  const { MockProvider } = await import("./mockProvider");
  return new MockProvider();
}
