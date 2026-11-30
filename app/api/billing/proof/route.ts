import { z } from "zod";

import { submitProof } from "@/lib/billing/server";
import { notifyReportPaid } from "@/lib/evaluation/report-server";
import { asLocale } from "@/lib/locale";
import { requireAccount } from "@/lib/auth/guards";
import { jsonError, jsonOk } from "@/lib/http";

// POST /api/billing/proof {paymentId, path} — the user uploaded their Fawran
// screenshot to payment-proofs/<userId>/…; we check it automatically
// (lib/billing/verify.ts) and grant at once, or mark it "needs review".
// Answers {status: "approved" | "needs_review", reasons}.

export const dynamic = "force-dynamic";
// One vision call (45 s) + a retry.
export const maxDuration = 120;

const Body = z.object({ paymentId: z.string().uuid(), path: z.string().min(3).max(300) });

export async function POST(request: Request) {
  const auth = await requireAccount();
  if (!auth.ok) return auth.response;
  const { user, supabase } = auth;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("bad_request", 400);

  const r = await submitProof(supabase, user.id, parsed.data.paymentId, parsed.data.path);
  if (!r.ok) {
    const status = { not_found: 404, not_open: 409, bad_file: 400, not_configured: 503, failed: 500 }[r.error];
    return Response.json({ error: r.error }, { status });
  }
  // A paid project report: the owner gets its cost ladder (no-op for any other payment).
  if (r.status === "approved") {
    const locale = asLocale(request.headers.get("referer")?.match(/\/(en|ar)(\/|$)/)?.[1]);
    await notifyReportPaid(supabase, user, new URL(request.url).origin, parsed.data.paymentId, locale);
  }
  return jsonOk({ status: r.status, reasons: r.reasons });
}
