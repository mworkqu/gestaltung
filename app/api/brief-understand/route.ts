import { z } from "zod";

import { cleanAnswers, LIMITS, UNDERSTOOD_FIELDS, type UnderstoodField } from "@/lib/brief/brief";
import { buildUnderstandPrompt, parseUnderstanding, UNDERSTAND_SCHEMA } from "@/lib/brief/understand";
import { parseJsonBody } from "@/lib/http";
import { callGemini, geminiConfigured } from "@/lib/prototyping/providers/gemini-client";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";

// "What we understood" on the project brief (/projects/new). One short model
// call that restates the problem in plain words: three lines and, at most, one
// gentle question. Public: no account, no session, nothing charged and nothing
// saved here (the final, possibly edited lines are posted with the brief to
// /api/store-lead). Same provider and model as the site's other light calls
// (callGemini, GEMINI_MODEL). Guards: a per-IP rate limit, an 8 KB body cap and
// per-field caps. Any problem (no key, limit hit, provider error, an answer
// that fails the checks in lib/brief/understand.ts) answers 200
// `{ available: false }`, and the brief shows its static note instead.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 12 calls per IP per 10 minutes: a brief makes about 7 (one per step, plus a
// pause while typing), so a visitor going back and forth still fits.
const limiter = createRateLimiter({ limit: 12, windowMs: 10 * 60_000 });

const Body = z.object({
  locale: z.enum(["en", "ar"]).catch("en"),
  answers: z.unknown(),
  own: z
    .record(z.string(), z.unknown())
    .optional()
    .transform((o) => {
      const out: Partial<Record<UnderstoodField, string>> = {};
      for (const f of UNDERSTOOD_FIELDS) {
        const v = o?.[f];
        if (typeof v === "string" && v.trim()) out[f] = v.trim().slice(0, LIMITS.understood);
      }
      return out;
    }),
});

const off = (reason: string) => Response.json({ available: false, reason });

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request, Body, { maxBytes: 8_192 });
  if (!parsed.ok) return parsed.response;

  const answers = cleanAnswers(parsed.data.answers);
  if (!answers.problem) return Response.json({ available: true, understanding: null });

  if (!geminiConfigured()) return off("unavailable");
  if (!limiter.hit(clientIp(request.headers)).allowed) return off("rate_limited");

  const { system, prompt } = buildUnderstandPrompt(answers, parsed.data.own, parsed.data.locale);
  try {
    const res = await callGemini({ system, prompt, schema: UNDERSTAND_SCHEMA, temperature: 0.2, timeoutMs: 15_000 });
    const understanding = parseUnderstanding(res.raw);
    if (!understanding) return off("invalid");
    return Response.json({ available: true, understanding });
  } catch (e) {
    console.warn(`[ai] brief-understand failed: ${e instanceof Error ? e.message : String(e)}`);
    return off("unavailable");
  }
}
