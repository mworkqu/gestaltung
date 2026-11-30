import { z } from "zod";

import { requireAccount } from "@/lib/auth/guards";
import { createReportPayment } from "@/lib/evaluation/report-server";
import { jsonError, jsonOk } from "@/lib/http";

// POST /api/billing/report {projectId} — opens a Fawran payment for the
// project's full report. The price is the server's: the project size's report
// price from store_settings.evaluation (lib/evaluation). Answers {payment};
// the proof then goes to /api/billing/proof like any payment, and an approved
// payment opens the report page (migration 0117).

export const dynamic = "force-dynamic";

const Body = z.object({ projectId: z.string().uuid() });

export async function POST(request: Request) {
  const auth = await requireAccount();
  if (!auth.ok) return auth.response;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("bad_request", 400);

  const r = await createReportPayment(auth.supabase, auth.user, parsed.data.projectId);
  if (!r.ok) {
    const status = { not_found: 404, not_ready: 409, already_paid: 409, not_configured: 503, failed: 500 }[r.error];
    return Response.json({ error: r.error }, { status });
  }
  return jsonOk({ payment: r.payment });
}
