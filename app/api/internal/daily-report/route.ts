import { isAuthorizedCron } from "@/lib/auth/cron";
import { ideaStats } from "@/lib/idea/server";
import { jsonError, jsonOk } from "@/lib/http";
import { loadReport } from "@/lib/mobile/report-server";
import { loadSummary } from "@/lib/mobile/summary-server";

// GET /api/internal/daily-report — the numbers behind the owner's daily
// analysis: the same whole-website report the phone app shows (store, sourcing,
// orders, people, champions, CAD & AI, traffic) plus the ideas summary and the
// automatic idea pages of the last 24 hours (0118; null before it runs), in one
// answer. Called once a morning by a script on the Mac that serves the site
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
  const [report, ideas, ideaPages] = await Promise.all([loadReport(), loadSummary({ includeTest: false }), ideaStats().catch(() => null)]);
  if (!report.ok && !ideas.ok) return jsonError("unavailable", 503);
  return jsonOk(
    {
      generatedAt: new Date().toISOString(),
      report: report.ok ? report.data : null,
      ideas: ideas.ok ? ideas.data : null,
      ideaPages24h: ideaPages,
    },
    { headers: { "cache-control": "no-store" } }
  );
}
