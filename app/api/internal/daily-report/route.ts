import { isAuthorizedCron } from "@/lib/auth/cron";
import { aiSwitchDigest, estimatesDigest } from "@/lib/evaluation/estimates-digest";
import { jsonError, jsonOk } from "@/lib/http";
import { loadReport } from "@/lib/mobile/report-server";
import { loadSummary } from "@/lib/mobile/summary-server";

// GET /api/internal/daily-report — the numbers behind the owner's daily
// analysis: the same whole-website report the phone app shows (store, sourcing,
// orders, people, champions, CAD & AI, traffic) plus the ideas summary, in one
// answer, plus the price estimates waiting for the owner's review and the AI
// switch (who answers, how much of Claude's pot is used). Called once a morning by a script on the Mac that serves the site
// (live-scripts/daily-report.sh), which saves the answer to a dated file.
//
// Auth: Authorization: Bearer $CRON_SECRET, constant-time, like every cron
// route; an unset secret refuses everything. Read-only: both loaders only
// select. Never cached.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return jsonError("unauthorized", 401);
  }
  const [report, ideas, estimates, ai] = await Promise.all([
    loadReport(),
    loadSummary({ includeTest: false }),
    // Estimates shown to customers that the owner has not priced yet, and the AI switch with Claude's pot.
    estimatesDigest(),
    aiSwitchDigest().catch(() => null),
  ]);
  if (!report.ok && !ideas.ok) return jsonError("unavailable", 503);
  return jsonOk(
    {
      generatedAt: new Date().toISOString(),
      report: report.ok ? report.data : null,
      ideas: ideas.ok ? ideas.data : null,
      estimates,
      ai,
    },
    { headers: { "cache-control": "no-store" } }
  );
}
