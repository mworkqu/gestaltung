// One Claude call returning JSON that matches our schema (structured outputs).
// Server-only. THIS PROVIDER SENDS A BILL, so it is never used unless the
// owner did two things: set ANTHROPIC_API_KEY, and named "claude" in
// AI_PROVIDERS (see ./model-router.ts). With either missing it is skipped.
//
//   CLAUDE_MODEL  default claude-opus-5-5

import Anthropic from "@anthropic-ai/sdk";

import type { GeminiResult } from "./gemini-client";
import { toJsonSchema } from "./json-schema";
import { ProviderError, type TokenUsage } from "./types";

export const CLAUDE_MODEL = () => process.env.CLAUDE_MODEL?.trim() || "claude-opus-5-5";
export const claudeConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

let client: Anthropic | null = null;

export async function callClaude(opts: {
  system: string;
  prompt: string;
  schema: object;
  timeoutMs?: number;
  images?: readonly { mimeType: "image/png" | "image/jpeg"; data: string }[];
}): Promise<GeminiResult> {
  if (!claudeConfigured()) throw new ProviderError("missing_key");
  client ??= new Anthropic();
  const model = CLAUDE_MODEL();
  const started = Date.now();
  const fail = (reason: ConstructorParameters<typeof ProviderError>[0], detail: string, usage?: TokenUsage, rawText?: string) =>
    Object.assign(new ProviderError(reason, detail), { usage, rawText, latencyMs: Date.now() - started, model });

  let msg: Anthropic.Beta.BetaMessage;
  try {
    msg = await client.beta.messages.create(
      {
        model,
        max_tokens: 16000,
        system: opts.system,
        // If the model declines, the API re-runs the request on its default fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default" as never,
        output_config: { format: { type: "json_schema", schema: toJsonSchema(opts.schema) } },
        messages: [
          {
            role: "user",
            content: [
              ...(opts.images ?? []).map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.mimeType, data: i.data } })),
              { type: "text" as const, text: opts.prompt },
            ],
          },
        ],
      },
      { timeout: opts.timeoutMs ?? 90_000, maxRetries: 1 },
    );
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw fail("rate_limited", "HTTP 429");
    if (e instanceof Anthropic.AuthenticationError) throw fail("missing_key", "the Anthropic key was rejected");
    if (e instanceof Anthropic.APIError) throw fail("unavailable", `${e.status ?? ""} ${e.message}`.trim());
    throw fail("unavailable", e instanceof Error ? e.message : String(e));
  }

  const input = msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
  const usage = { input, output: msg.usage.output_tokens, total: input + msg.usage.output_tokens };
  if (msg.stop_reason === "refusal") throw fail("unavailable", "the model declined this request", usage);
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    // msg.model is the model that answered (the fallback's, when one ran).
    return { raw: JSON.parse(text), rawText: text, usage, model: msg.model, latencyMs: Date.now() - started };
  } catch {
    throw fail("malformed", msg.stop_reason === "max_tokens" ? "the answer was cut off" : "response was not JSON", usage, text);
  }
}
