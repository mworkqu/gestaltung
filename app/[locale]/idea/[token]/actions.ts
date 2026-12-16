"use server";

// The client's two actions on /idea/<token> (migration 0118), authorised by
// the token itself: whoever has the link is the client. The database takes the
// answers once; "Ask for a quote" emails the owner once.

import { cleanAnswers, DEFAULT_QUESTIONS } from "@/lib/idea/questions";
import { claimIdeaPayment, ideaByToken, requestIdeaQuote, submitIdeaAnswers } from "@/lib/idea/server";
import { TOKEN_RE } from "@/lib/idea/token";
import { ideaView } from "@/lib/idea/view";

export type IdeaAnswersResult = { ok: true } | { ok: false; error: string };

export async function sendIdeaAnswers(token: string, answers: unknown): Promise<IdeaAnswersResult> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return { ok: false, error: "bad_token" };
  const idea = await ideaByToken(token);
  if (!idea) return { ok: false, error: "bad_token" };
  const view = ideaView(idea);
  if (view.screen !== "questions") return { ok: false, error: "not_open" };
  // The questions always come from the server (stored, or the standard set), never from the browser.
  const questions = view.fallback ? DEFAULT_QUESTIONS : view.questions;
  const clean = cleanAnswers(answers, questions.length);
  if (!clean) return { ok: false, error: "bad_answers" };
  const r = await submitIdeaAnswers(token, questions, clean);
  return r.ok ? { ok: true } : { ok: false, error: r.reason ?? "failed" };
}

export async function askIdeaQuote(token: string): Promise<boolean> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return false;
  return requestIdeaQuote(token);
}

/** "I have sent 10 QAR": marks the claim once and asks the owner to check Fawran (0119). */
export async function claimFastLane(token: string): Promise<boolean> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return false;
  return claimIdeaPayment(token);
}
