// The brake on the one provider that sends a bill (owner, 2026-12-02: "use
// Claude too, but be conservative after 50% is gone"). Server-only.
//
//   CLAUDE_BUDGET_USD      the pot, in USD. Default 20. It does not refill by
//                          itself: when it is used up Claude stays off until
//                          the owner raises the number.
//   CLAUDE_BUDGET_SINCE    optional ISO date; spend before it is not counted
//                          (set it when you top the pot up).
//   CLAUDE_CAREFUL_DAILY   calls per day once half the pot is gone. Default 10.
//
// Spend is what this site logged for provider "claude" in ai_usage, priced at
// the list price in lib/ai/prices.ts. Calls made with the same key elsewhere
// (CAD Champions) are NOT in that log.
//
//   under 50% used   "normal"   Claude answers where AI_PROVIDERS lists it
//   50% to 100%      "careful"  Claude is asked only after every other
//                               provider failed, at most CLAUDE_CAREFUL_DAILY
//                               times a day
//   100% used        "off"
//   spend unreadable "off"      nothing is spent on a bill nobody can see

import { createServiceClient } from "@/lib/supabase/service";

export type ClaudeMode = "normal" | "careful" | "off";

const positive = (raw: string | undefined, fallback: number) => {
  const n = Number(raw?.trim());
  return raw?.trim() && Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const claudeBudgetUsd = (env: Record<string, string | undefined> = process.env) => positive(env.CLAUDE_BUDGET_USD, 20);
export const claudeCarefulDaily = (env: Record<string, string | undefined> = process.env) => Math.floor(positive(env.CLAUDE_CAREFUL_DAILY, 10));

/** Pure: the mode for a spend, a pot, and today's calls. */
export function claudeMode(spentUsd: number, budgetUsd: number, callsToday: number, carefulDaily: number): ClaudeMode {
  if (!(budgetUsd > 0) || spentUsd >= budgetUsd) return "off";
  if (spentUsd < budgetUsd / 2) return "normal";
  return callsToday < carefulDaily ? "careful" : "off";
}

/** Pure: where Claude stands in the order for a mode. Other providers keep their places. */
export function applyClaudeMode<T extends string>(order: readonly T[], mode: ClaudeMode): T[] {
  if (!order.includes("claude" as T) || mode === "normal") return [...order];
  const rest = order.filter((p) => p !== "claude");
  return mode === "careful" ? [...rest, "claude" as T] : rest;
}

export type ClaudeBudget = { mode: ClaudeMode; spentUsd: number | null; budgetUsd: number; callsToday: number | null };

let cached: { at: number; value: ClaudeBudget } | null = null;
const TTL_MS = 60_000;
const PAGE = 1000;

/** What the log says right now (kept for a minute). Never throws. */
export async function claudeBudget(now = Date.now()): Promise<ClaudeBudget> {
  if (cached && now - cached.at < TTL_MS) return cached.value;
  const budgetUsd = claudeBudgetUsd();
  const off: ClaudeBudget = { mode: "off", spentUsd: null, budgetUsd, callsToday: null };
  let value = off;
  try {
    const service = createServiceClient();
    if (service) {
      const since = process.env.CLAUDE_BUDGET_SINCE?.trim();
      const dayStart = new Date(now);
      dayStart.setUTCHours(0, 0, 0, 0);
      const from = since && !Number.isNaN(Date.parse(since)) ? new Date(since).toISOString() : null;
      // Read in pages: the API hands back at most 1,000 rows at a time.
      const list: { cost_usd: number | string | null; created_at: string }[] = [];
      let complete = false;
      for (let page = 0; page < 100 && !complete; page += 1) {
        let q = service.from("ai_usage").select("cost_usd, created_at").eq("provider", "claude").neq("outcome", "blocked");
        if (from) q = q.gte("created_at", from);
        const { data, error } = await q.order("created_at", { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
        if (error || !data) break;
        list.push(...(data as unknown as typeof list));
        complete = data.length < PAGE;
      }
      if (complete) {
        // A row without a price is counted at USD 1, so an unpriced model cannot run unnoticed.
        const spentUsd = list.reduce((sum, r) => sum + (r.cost_usd == null ? 1 : Number(r.cost_usd) || 0), 0);
        const callsToday = list.filter((r) => Date.parse(r.created_at) >= dayStart.getTime()).length;
        value = { mode: claudeMode(spentUsd, budgetUsd, callsToday, claudeCarefulDaily()), spentUsd, budgetUsd, callsToday };
      }
    }
  } catch {
    value = off;
  }
  cached = { at: now, value };
  return value;
}

/** The order with the brake applied. Reads the log only when Claude is in the list. */
export async function withClaudeBrake<T extends string>(order: readonly T[]): Promise<T[]> {
  return order.includes("claude" as T) ? applyClaudeMode(order, (await claudeBudget()).mode) : [...order];
}

/** Tests only. */
export const resetClaudeBudgetCache = () => {
  cached = null;
};
