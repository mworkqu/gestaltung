// Hands one validated survey answer to the owner's Google Form.

import { FEEDBACK_FORM_URL, toGoogleFields, type FeedbackAnswers } from "@/lib/feedback/form";

export type FeedbackSendResult = { ok: true } | { ok: false; error: "not_delivered" };

const TIMEOUT_MS = 10_000;

/**
 * Google answers 200 with its "response recorded" page when it saved the row
 * and 400 when a required answer is missing or an option text is not one of
 * the form's own. Anything but 200 (a redirect to a sign-in page included, so
 * redirects are not followed) counts as not delivered.
 */
export async function sendFeedback(
  answers: FeedbackAnswers,
  fetchImpl: typeof fetch = fetch
): Promise<FeedbackSendResult> {
  try {
    const res = await fetchImpl(FEEDBACK_FORM_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: toGoogleFields(answers).toString(),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => {});
    return res.status === 200 ? { ok: true } : { ok: false, error: "not_delivered" };
  } catch {
    return { ok: false, error: "not_delivered" };
  }
}
