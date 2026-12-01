// One call to the AI running on this machine (Ollama), returning JSON.
// Server-only. Nothing leaves the Mac and nothing is billed.
//
//   OLLAMA_URL    default http://127.0.0.1:11434
//   OLLAMA_MODEL  default gemma4:12b (reads images too)
//
// The local model answers ONE request at a time and shares the machine's
// memory with the website, so a second request while one is running is not
// queued: it fails at once as "unavailable" and the router moves on to the
// next provider.

import type { GeminiResult } from "./gemini-client";
import { toJsonSchema } from "./json-schema";
import { ProviderError } from "./types";

const url = () => (process.env.OLLAMA_URL?.trim() || "http://127.0.0.1:11434").replace(/\/+$/, "");
export const OLLAMA_MODEL = () => process.env.OLLAMA_MODEL?.trim() || "gemma4:12b";

let running = 0;
const maxParallel = () => Math.max(1, Number(process.env.OLLAMA_MAX_PARALLEL) || 1);

/** True while the local model is answering as many requests as it may. */
export const ollamaBusy = () => running >= maxParallel();

export async function callOllama(opts: {
  system: string;
  prompt: string;
  schema: object;
  temperature?: number;
  timeoutMs?: number;
  images?: readonly { mimeType: "image/png" | "image/jpeg"; data: string }[];
}): Promise<GeminiResult> {
  const model = OLLAMA_MODEL();
  const started = Date.now();
  const fail = (reason: ConstructorParameters<typeof ProviderError>[0], detail: string, rawText?: string) =>
    Object.assign(new ProviderError(reason, detail), { rawText, latencyMs: Date.now() - started, model });
  if (ollamaBusy()) throw fail("unavailable", "the local model is busy");

  running += 1;
  try {
    let res: Response;
    try {
      res = await fetch(`${url()}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          format: toJsonSchema(opts.schema),
          options: { temperature: opts.temperature ?? 0.2 },
          messages: [
            { role: "system", content: opts.system },
            { role: "user", content: opts.prompt, ...(opts.images?.length ? { images: opts.images.map((i) => i.data) } : {}) },
          ],
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000),
        cache: "no-store",
      });
    } catch (e) {
      throw fail("unavailable", e instanceof Error ? e.message : String(e));
    }
    const bodyText = await res.text().catch(() => "");
    if (!res.ok) throw fail("unavailable", `HTTP ${res.status}`, bodyText);
    let body: { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number } | null = null;
    try {
      body = JSON.parse(bodyText);
    } catch {
      /* handled below */
    }
    const text = body?.message?.content ?? "";
    const input = body?.prompt_eval_count ?? 0;
    const output = body?.eval_count ?? 0;
    const usage = { input, output, total: input + output };
    try {
      return { raw: JSON.parse(text), rawText: text, usage, model, latencyMs: Date.now() - started };
    } catch {
      throw Object.assign(fail("malformed", "response was not JSON", text || bodyText), { usage });
    }
  } finally {
    running -= 1;
  }
}
