// The one switch for structured model calls: an ordered list of providers,
// tried in turn. Server-only.
//
//   AI_PROVIDERS   comma-separated, in the order to try. Default "gemini"
//                  (exactly what the site did before this file existed).
//                    ollama  the AI on this machine: no bill, nothing leaves it
//                    gemini  Google's unpaid tier (GEMINI_API_KEY)
//                    claude  PAID. Used only when it is named here AND
//                            ANTHROPIC_API_KEY is set.
//                  Example for the owner's Mac:  AI_PROVIDERS=ollama,gemini
//
// A provider that is busy, down, rate-limited or not configured is skipped and
// the next one is asked. An answer that is not valid JSON is NOT passed on to
// another provider here: validatedCall retries the same request once with the
// problems listed, and that retry starts from the top of the list again.
// When every provider fails, the last failure is thrown.
//
// A provider that sends a bill is never reached by accident: "claude" is not
// in the default list, and naming it without a key does nothing.

import { callClaude, claudeConfigured } from "./claude-client";
import { callGemini, geminiConfigured, type GeminiResult } from "./gemini-client";
import { callOllama } from "./ollama-client";
import { ProviderError } from "./types";

export const MODEL_PROVIDERS = ["ollama", "gemini", "claude"] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

type Env = Record<string, string | undefined>;

/**
 * The providers to try, in order: known names only, each once, the unconfigured
 * left out. Without `env` it reads the real environment through each client's
 * own "configured" check.
 */
export function providerOrder(env?: Env): ModelProvider[] {
  const e = env ?? process.env;
  const named = (e.AI_PROVIDERS?.trim() || "gemini")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is ModelProvider => (MODEL_PROVIDERS as readonly string[]).includes(s));
  const ready: Record<ModelProvider, boolean> = {
    ollama: true,
    gemini: env ? Boolean(env.GEMINI_API_KEY?.trim()) : geminiConfigured(),
    claude: env ? Boolean(env.ANTHROPIC_API_KEY?.trim()) : claudeConfigured(),
  };
  return [...new Set(named)].filter((p) => ready[p]);
}

export const anyModelConfigured = () => providerOrder().length > 0;

export type RoutedResult = GeminiResult & { provider: ModelProvider };

type CallOpts = Parameters<typeof callGemini>[0];
type Callers = Record<ModelProvider, (opts: CallOpts) => Promise<GeminiResult>>;

const CALLERS: Callers = {
  ollama: (o) => callOllama(o),
  // `model` names a Gemini model (bigger builds ask for a stronger one): only Gemini gets it.
  gemini: (o) => callGemini(o),
  claude: (o) => callClaude(o),
};

function withoutModel(opts: CallOpts): CallOpts {
  const rest = { ...opts };
  delete rest.model;
  return rest;
}

export async function callModel(
  opts: CallOpts,
  route: { order?: ModelProvider[]; skip?: readonly ModelProvider[]; callers?: Partial<Callers> } = {},
): Promise<RoutedResult> {
  const order = (route.order ?? providerOrder()).filter((p) => !route.skip?.includes(p));
  if (!order.length) throw new ProviderError("missing_key", "no AI provider is configured");
  let last: unknown = null;
  for (const provider of order) {
    const call = route.callers?.[provider] ?? CALLERS[provider];
    try {
      const r = await call(provider === "gemini" ? opts : withoutModel(opts));
      return { ...r, provider };
    } catch (e) {
      last = Object.assign(e as object, { provider });
      // Not JSON: the caller's retry handles it (and may land on another provider).
      if (e instanceof ProviderError && e.reason === "malformed") throw last;
      if (provider !== order[order.length - 1]) console.warn(`[ai] ${provider} did not answer (${e instanceof Error ? e.message : String(e)}); trying the next provider`);
    }
  }
  throw last;
}

export { claudeConfigured, geminiConfigured };
