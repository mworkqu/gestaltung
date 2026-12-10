"use server";

// The client answers the concept questions, authorised by the concept token
// itself (no sign-in: whoever has the link is the client). The database takes
// the answers once and only for a published concept; the owner is e-mailed
// the same way /api/store-lead e-mails a new lead.

import { parseAnswers, TOKEN_RE } from "@/lib/concept/schema";
import { conceptByToken, notifyConceptAnswered, submitConceptAnswers } from "@/lib/concept/server";

export type ConceptAnswersResult =
  | { ok: true; answers: string[] }
  | { ok: false; error: "bad_token" | "already" | "bad_answers" | "not_set_up" | "failed" };

export async function sendConceptAnswers(token: string, answers: unknown): Promise<ConceptAnswersResult> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return { ok: false, error: "bad_token" };
  const concept = await conceptByToken(token);
  if (!concept) return { ok: false, error: "bad_token" };
  if (concept.answeredAt) return { ok: false, error: "already" };
  const parsed = parseAnswers(answers, concept.content.questions.length);
  if (!parsed) return { ok: false, error: "bad_answers" };

  const r = await submitConceptAnswers(token, parsed);
  if (!r.ok) return { ok: false, error: r.reason };

  await notifyConceptAnswered({
    inquiryId: r.inquiryId,
    titleEn: r.titleEn || concept.title.en,
    questions: concept.content.questions.map((q) => q.en || q.ar),
    answers: parsed,
  });
  return { ok: true, answers: parsed };
}
