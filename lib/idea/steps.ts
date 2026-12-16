// The idea-page step machine (migration 0118). Pure.
//
// The Mac listener asks /api/cron/idea-pages for a job, runs one Claude step,
// and posts the reply back; this file decides what that reply means and what
// runs next. The listener echoes `ctx` back untouched, so nothing between steps
// is kept on the server.
//
//   questions job:  questions (Opus) -> save questions        (never fails: falls back to the standard set)
//   concept job:    plan (Opus) -> page (Sonnet) -> code check -> review (Opus) -> publish
//                   a failed check or review sends the page to fix (Sonnet), at most MAX_FIXES times

import { checkIdeaHtml, extractHtml, extractJson } from "./check";
import { DEFAULT_QUESTIONS, parseQuestions, type IdeaQuestion } from "./questions";
import type { IdeaStep } from "./generator";

export const MAX_FIXES = 2;

/** `polished`: the one extra fix round a passed review with notes gets has run. */
export type StepCtx = { round: number; fixes: number; plan?: unknown; html?: string; polished?: boolean };

export type Plan = {
  title: { en: string; ar: string };
  summary: { en: string; ar: string };
};

export type StepOutcome =
  | { action: "run"; step: IdeaStep; ctx: StepCtx; problems?: string[] }
  | { action: "save_questions"; questions: IdeaQuestion[]; fallback: boolean }
  | { action: "publish"; html: string; plan: Plan; held: string | null }
  | { action: "fail"; reason: string };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The plan's title and summary, or null when the plan is not usable. */
export function readPlan(raw: unknown): Plan | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, Record<string, unknown> | undefined>;
  const title = { en: str(p.title?.en, 120), ar: str(p.title?.ar, 120) };
  const summary = { en: str(p.summary?.en, 400), ar: str(p.summary?.ar, 400) };
  if (!title.en || !summary.en) return null;
  if (!p.model || typeof p.model !== "object") return null;
  return { title: { en: title.en, ar: title.ar || title.en }, summary: { en: summary.en, ar: summary.ar || summary.en } };
}

/** After a page or fix step: check the HTML, then fix, review or give up. */
function afterPage(reply: string, ctx: StepCtx): StepOutcome {
  const html = extractHtml(reply);
  if (!html) {
    if (ctx.round < MAX_FIXES) return { action: "run", step: "page", ctx: { ...ctx, round: ctx.round + 1 } };
    return { action: "fail", reason: "Claude did not return an HTML page." };
  }
  const problems = checkIdeaHtml(html);
  if (!problems.length) return { action: "run", step: "review", ctx: { ...ctx, html } };
  if (ctx.fixes < MAX_FIXES) return { action: "run", step: "fix", ctx: { ...ctx, html, fixes: ctx.fixes + 1 }, problems };
  return { action: "fail", reason: `The page still breaks the rules after ${MAX_FIXES} fixes: ${problems.slice(0, 6).join(" | ")}` };
}

/** What a step's reply leads to. `reply` is Claude's text; `error` is the listener's (timeout, CLI failure). */
export function nextAfter(step: IdeaStep, reply: string | null, ctx: StepCtx, error?: string | null): StepOutcome {
  if (step === "questions") {
    const qs = reply ? parseQuestions(extractJson(reply)) : null;
    if (qs) return { action: "save_questions", questions: qs, fallback: false };
    if (ctx.round < 1 && !error) return { action: "run", step: "questions", ctx: { ...ctx, round: ctx.round + 1 } };
    return { action: "save_questions", questions: DEFAULT_QUESTIONS, fallback: true };
  }

  if (error || reply === null) {
    if (ctx.round < MAX_FIXES) return { action: "run", step, ctx: { ...ctx, round: ctx.round + 1 } };
    return { action: "fail", reason: `Claude step "${step}" failed: ${(error ?? "no reply").slice(0, 300)}` };
  }

  if (step === "plan") {
    const plan = extractJson(reply);
    if (readPlan(plan)) return { action: "run", step: "page", ctx: { round: 0, fixes: 0, plan } };
    if (ctx.round < 1) return { action: "run", step: "plan", ctx: { ...ctx, round: ctx.round + 1 } };
    return { action: "fail", reason: "The engineering plan could not be read." };
  }

  if (step === "page" || step === "fix") return afterPage(reply, ctx);

  // review
  const plan = readPlan(ctx.plan);
  if (!plan || !ctx.html) return { action: "fail", reason: "Review step without a page." };
  const verdict = extractJson(reply) as { pass?: unknown; problems?: unknown } | null;
  const problems = Array.isArray(verdict?.problems)
    ? verdict.problems.filter((p): p is string => typeof p === "string" && !!p.trim()).slice(0, 12)
    : [];
  // An unreadable verdict counts as a pass: the code check already passed.
  if (!verdict) return { action: "publish", html: ctx.html, plan, held: null };
  if (verdict.pass !== false) {
    // A pass with notes gets one polish round (then it is reviewed again).
    if (problems.length && !ctx.polished) return { action: "run", step: "fix", ctx: { ...ctx, polished: true }, problems };
    return { action: "publish", html: ctx.html, plan, held: null };
  }
  if (ctx.fixes < MAX_FIXES) return { action: "run", step: "fix", ctx: { ...ctx, fixes: ctx.fixes + 1 }, problems };
  return { action: "publish", html: ctx.html, plan, held: `Review: ${problems.join(" | ").slice(0, 1500) || "not passed"}` };
}
