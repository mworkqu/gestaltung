import { isAuthorizedCron } from "@/lib/auth/cron";
import { jsonError, jsonOk } from "@/lib/http";
import { MODELS, type IdeaStep } from "@/lib/idea/generator";
import { claimNextJob, completeStep } from "@/lib/idea/server";
import type { StepCtx } from "@/lib/idea/steps";

// The Mac listener's two calls (scripts/idea-pages/listener.mjs, migration 0118).
//   GET  -> { job } : the next job, claimed (questions first), or { job: null }
//   POST -> { next, status } : one step's reply; `next` is the following step or null
// Bearer CRON_SECRET, like every cron route. The listener only runs Claude;
// prompts, checks, storage and emails all happen here.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STEPS = Object.keys(MODELS) as IdeaStep[];
const MAX_REPLY = 4 * 1024 * 1024;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) return jsonError("unauthorized", 401);
  return jsonOk({ job: await claimNextJob() });
}

export async function POST(request: Request) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) return jsonError("unauthorized", 401);
  let body: { id?: unknown; step?: unknown; ctx?: unknown; reply?: unknown; error?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("bad_request", 400);
  }
  const step = STEPS.find((s) => s === body.step);
  if (typeof body.id !== "string" || !step) return jsonError("bad_request", 400);
  const reply = typeof body.reply === "string" ? body.reply.slice(0, MAX_REPLY) : null;
  const ctx = (body.ctx && typeof body.ctx === "object" ? body.ctx : { round: 0, fixes: 0 }) as StepCtx;
  const error = typeof body.error === "string" ? body.error.slice(0, 500) : null;
  return jsonOk(await completeStep({ id: body.id, step, ctx, reply, error }));
}
