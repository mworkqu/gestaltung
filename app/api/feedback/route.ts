import { feedbackSchema } from "@/lib/feedback/form";
import { sendFeedback } from "@/lib/feedback/server";
import { jsonError, jsonOk, parseJsonBody } from "@/lib/http";
import { leadAllowed } from "@/lib/leads/gate";
import { readTurnstileToken } from "@/lib/turnstile";

// The /feedback survey posts here; the answer is stored in the owner's Google
// Form (lib/feedback). Same Turnstile gate as the contact form: off by default,
// enforced when the store_settings switch is on.
export async function POST(request: Request) {
  const parsed = await parseJsonBody(request, feedbackSchema);
  if (!parsed.ok) return parsed.response;

  const token = readTurnstileToken(request.headers) ?? parsed.data.turnstileToken ?? null;
  if (!(await leadAllowed(request, token))) return jsonError("captcha_failed", 403);

  const result = await sendFeedback(parsed.data);
  if (!result.ok) return jsonError(result.error, 502);
  return jsonOk({ ok: true });
}
