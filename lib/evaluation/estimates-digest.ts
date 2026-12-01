// The estimates the owner has not reviewed yet, for his daily report
// (owner, 2026-12-02: "you share the estimates, I will review"). Server-only,
// read-only. Before migration 0117 the table is missing and this gives null.

import { claudeBudget } from "@/lib/ai/claude-budget";
import { providerOrder } from "@/lib/prototyping/providers/model-router";
import { createServiceClient } from "@/lib/supabase/service";

export type WaitingEstimate = { id: string; kind: string; label: string; estimateQar: number; basis: unknown; projectId: string | null; shownAt: string };
export type EstimatesDigest = { waiting: WaitingEstimate[]; waitingCount: number; reviewedCount: number; reviewAt: string };

export async function estimatesDigest(): Promise<EstimatesDigest | null> {
  const service = createServiceClient();
  if (!service) return null;
  try {
    const table = () => service.from("price_estimates" as never);
    const [waiting, waitingCount, reviewedCount] = await Promise.all([
      table().select("id, kind, label, estimate_qar, basis, project_id, created_at").is("confirmed_qar", null).order("created_at", { ascending: false }).limit(50),
      table().select("id", { count: "exact", head: true }).is("confirmed_qar", null),
      table().select("id", { count: "exact", head: true }).not("confirmed_qar", "is", null),
    ]);
    if (waiting.error || !waiting.data) return null;
    const rows = waiting.data as unknown as { id: string; kind: string; label: string; estimate_qar: number | string; basis: unknown; project_id: string | null; created_at: string }[];
    return {
      waiting: rows.map((r) => ({ id: r.id, kind: r.kind, label: r.label, estimateQar: Number(r.estimate_qar), basis: r.basis, projectId: r.project_id, shownAt: r.created_at })),
      waitingCount: waitingCount.count ?? rows.length,
      reviewedCount: reviewedCount.count ?? 0,
      reviewAt: "/dashboard/payments#estimates",
    };
  } catch {
    return null;
  }
}

/** Which AI answers, and how much of the paid provider's pot is used. Null spend = not readable. */
export async function aiSwitchDigest() {
  const order = providerOrder();
  const budget = order.includes("claude") ? await claudeBudget() : null;
  return { order, claude: budget ? { mode: budget.mode, spentUsd: budget.spentUsd, budgetUsd: budget.budgetUsd, callsToday: budget.callsToday } : null };
}
