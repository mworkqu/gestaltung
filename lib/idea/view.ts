// Which screen /idea/<token> shows (migration 0118). Pure.

import { DEFAULT_QUESTIONS, type IdeaQuestion } from "./questions";

/** Seconds the page waits for Claude's questions before it shows the standard set (the database allows it from 120 s). */
export const FALLBACK_AFTER_S = 120;

export type IdeaView =
  | { screen: "writing"; retryInS: number }
  | { screen: "questions"; questions: IdeaQuestion[]; fallback: boolean }
  | { screen: "preparing" }
  | { screen: "failed" }
  | { screen: "page" };

export function ideaView(i: { status: string; questions: IdeaQuestion[] | null; answered: boolean; visible: boolean; ageSeconds: number }): IdeaView {
  if (i.visible) return { screen: "page" };
  if (i.status === "failed") return { screen: "failed" };
  if (i.answered || i.status === "answers_in" || i.status === "generating" || i.status === "ready") return { screen: "preparing" };
  if (i.status === "questions_ready" && i.questions?.length) return { screen: "questions", questions: i.questions, fallback: false };
  if (i.ageSeconds >= FALLBACK_AFTER_S) return { screen: "questions", questions: DEFAULT_QUESTIONS, fallback: true };
  return { screen: "writing", retryInS: Math.max(5, Math.min(15, FALLBACK_AFTER_S - i.ageSeconds)) };
}
