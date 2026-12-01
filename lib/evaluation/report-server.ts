// The paid project report — server side. Server-only.
//
//   reportState          paid? an open Fawran payment waiting for its proof?
//   createReportPayment  opens the payment; the amount is the project size's
//                        price from the settings, never from the browser
//   loadReport           the report's numbers: parts with the store's listed
//                        prices and the cost ladder (lib/evaluation/ladder.ts)
//
// Before migration 0117 runs: no report is ever paid, createReportPayment
// answers "not_configured" (the page then shows the WhatsApp link), and the
// estimate engine has nothing to read, so estimates are shown as computed.

import type { User } from "@supabase/supabase-js";

import type { PaymentRow } from "@/lib/billing/server";
import { ownerPaidReportText } from "@/lib/intake/owner-report";
import { evaluationSettings, loadSummary } from "@/lib/intake/server";
import { leadDeps } from "@/lib/leads/deps";
import { parseLead } from "@/lib/leads/parse";
import { createLead } from "@/lib/leads/save";
import type { Locale } from "@/lib/locale";
import { quoteService, serviceReady } from "@/lib/services/quote";
import { engineerServicePrices } from "@/lib/services/server";
import { studioLibrary } from "@/lib/studio/library/remote";
import { quoteBreakdown, type BreakdownComponent } from "@/lib/studio/request-summary";
import { loadDoc } from "@/lib/studio/server/doc";
import { getQuoteRule, linkedPrices } from "@/lib/studio/server/quote";
import type { DbClient } from "@/lib/supabase/db";
import { createServiceClient } from "@/lib/supabase/service";

import { costLadder, type Ladder } from "./ladder";
import { NO_CORRECTIONS, corrections, isEstimateKind, type Corrections, type EstimatePair } from "./learn";
import { reportProduct } from "./paid";

const OPEN = ["awaiting_proof", "verifying", "needs_review"] as const;

export type ReportPayment = Pick<PaymentRow, "id" | "reference_code" | "amount_qar" | "product" | "status">;
export type ReportState = { paid: boolean; open: ReportPayment | null };

export async function reportState(db: DbClient, projectId: string): Promise<ReportState> {
  try {
    const { data, error } = await db
      .from("payments")
      .select("id, reference_code, amount_qar, product, status, created_at")
      .eq("product", reportProduct(projectId))
      .in("status", ["approved", ...OPEN])
      .order("created_at", { ascending: false })
      .limit(10);
    if (error || !data) return { paid: false, open: null };
    const rows = data as unknown as ReportPayment[];
    const open = rows.find((r) => (OPEN as readonly string[]).includes(r.status)) ?? null;
    return { paid: rows.some((r) => r.status === "approved"), open: open ? { ...open, amount_qar: Number(open.amount_qar) } : null };
  } catch {
    return { paid: false, open: null };
  }
}

export type ReportPaymentResult =
  | { ok: true; payment: ReportPayment }
  | { ok: false; error: "not_found" | "not_ready" | "already_paid" | "not_configured" | "failed" };

export async function createReportPayment(supabase: DbClient, user: User, projectId: string): Promise<ReportPaymentResult> {
  const service = createServiceClient();
  if (!service) return { ok: false, error: "not_configured" };
  const loaded = await loadSummary(supabase, user, projectId);
  if (!loaded.ok) return { ok: false, error: "not_found" };
  // No idea card yet, or the contact step was skipped: nothing to price.
  if (!loaded.summary || !loaded.unlocked) return { ok: false, error: "not_ready" };

  const { data, error } = await service.rpc("payment_create_report" as never, {
    p_user: user.id,
    p_project: projectId,
    p_amount: loaded.summary.reportQar,
    p_meta: { size: loaded.summary.size, path: loaded.intake?.path ?? null, name: loaded.summary.name },
    p_is_test: false,
  } as never);
  if (error) {
    const e = error as { code?: string; message?: string };
    const known = (["not_found", "already_paid"] as const).find((c) => e.message?.includes(c));
    if (known) return { ok: false, error: known };
    if (/could not find the function|PGRST202/i.test(`${e.code} ${e.message}`)) return { ok: false, error: "not_configured" };
    console.error("[report] payment_create_report failed:", e.message);
    return { ok: false, error: "failed" };
  }
  const row = data as unknown as ReportPayment;
  return { ok: true, payment: { id: row.id, reference_code: row.reference_code, amount_qar: Number(row.amount_qar), product: row.product, status: row.status } };
}

/** What the engine has learned so far. Missing table or key: nothing learned. */
export async function learnedCorrections(): Promise<Corrections> {
  const service = createServiceClient();
  if (!service) return NO_CORRECTIONS;
  try {
    const { data, error } = await service
      .from("price_estimates" as never)
      .select("kind, estimate_qar, confirmed_qar")
      .not("confirmed_qar", "is", null)
      .order("confirmed_at", { ascending: false })
      .limit(300);
    if (error || !data) return NO_CORRECTIONS;
    const pairs: EstimatePair[] = [];
    for (const r of data as unknown as { kind: unknown; estimate_qar: unknown; confirmed_qar: unknown }[]) {
      if (isEstimateKind(r.kind)) pairs.push({ kind: r.kind, estimate: Number(r.estimate_qar), confirmed: Number(r.confirmed_qar) });
    }
    return corrections(pairs);
  } catch {
    return NO_CORRECTIONS;
  }
}

export type ProjectReport = {
  parts: BreakdownComponent[];
  ladder: Ladder;
  /** A circuit-only report: no case step and no case in the open points. */
  circuitOnly: boolean;
  /** Nets in the saved wiring (0 = not worked out yet). */
  nets: number;
  hasCode: boolean;
};

export async function loadReport(db: DbClient, projectId: string, opts: { circuitOnly?: boolean } = {}): Promise<ProjectReport | null> {
  const loaded = await loadDoc(db, projectId);
  if (!loaded.ok) return null;
  const doc = loaded.available ? loaded.doc : null;
  const [lib, rule, settings, servicePrices, learned] = await Promise.all([
    studioLibrary().catch(() => null),
    getQuoteRule(db, projectId),
    evaluationSettings(db),
    engineerServicePrices(db),
    learnedCorrections(),
  ]);
  const getPart = (id: string) => lib?.getPart(id);
  const prices = await linkedPrices(db, doc, getPart).catch(() => new Map<string, number>());
  const breakdown = quoteBreakdown({ doc, getPart, prices, rule: rule.rule });
  const ladder = costLadder({
    breakdown,
    caseMeasured: !!doc?.printed,
    assembly: doc && serviceReady("assembly", doc) ? quoteService("assembly", doc, servicePrices) : null,
    engineerHourQar: settings.engineer_hour_qar,
    caseCorrection: learned.print_case,
    includeCase: !opts.circuitOnly,
  });
  await rememberCaseEstimate(projectId, ladder);
  return {
    parts: breakdown.components,
    ladder,
    circuitOnly: !!opts.circuitOnly,
    nets: doc?.netlist.nets.length ?? 0,
    hasCode: !!doc?.firmware,
  };
}

/**
 * Store the case estimate the customer was shown, so the engineer's confirmed
 * price can be put next to it. Kept once per project (the first one shown);
 * best effort — the report never fails because this did.
 */
async function rememberCaseEstimate(projectId: string, ladder: Ladder): Promise<void> {
  if (ladder.caseRuleQar === null || ladder.caseMeasured) return;
  const service = createServiceClient();
  if (!service) return;
  try {
    await service.from("price_estimates" as never).upsert(
      {
        kind: "print_case",
        project_id: projectId,
        label: "Printed case",
        basis: { grams: ladder.caseGrams, rule_qar: ladder.caseRuleQar },
        estimate_qar: ladder.caseRuleQar,
      } as never,
      { onConflict: "project_id,kind,label", ignoreDuplicates: true },
    );
  } catch {
    /* table not there yet (0117 not run) */
  }
}

/**
 * A report was just paid: send the owner its cost ladder set against what he
 * expects for the size. Called by /api/billing/proof after an automatic
 * approval. Best effort — a failed e-mail never undoes a payment.
 */
export async function notifyReportPaid(db: DbClient, user: User, origin: string, paymentId: string, locale: Locale): Promise<void> {
  try {
    const { data } = await db.from("payments").select("product, amount_qar, status").eq("id", paymentId).maybeSingle();
    const pay = data as { product?: string; amount_qar?: number | string; status?: string } | null;
    const projectId = pay?.product?.startsWith("report:") ? pay.product.slice("report:".length) : null;
    if (!projectId || pay?.status !== "approved") return;

    const loaded = await loadSummary(db, user, projectId);
    if (!loaded.ok) return;
    const [report, settings, { data: me }] = await Promise.all([
      loadReport(db, projectId, { circuitOnly: loaded.intake?.path === "circuit" }),
      evaluationSettings(db),
      db.from("profiles").select("phone, full_name").eq("id", user.id).maybeSingle(),
    ]);
    if (!loaded.summary || !report) return;
    const profile = me as { phone?: string | null; full_name?: string | null } | null;
    const parsed = parseLead({
      source: "report_paid",
      name: profile?.full_name?.trim() || loaded.summary.name || "Report customer",
      phone: profile?.phone?.trim() ?? "",
      email: user.email ?? "",
      locale,
      message: ownerPaidReportText({
        projectName: loaded.projectName || loaded.summary.name,
        link: `${origin}/${locale}/projects/${projectId}/report`,
        size: loaded.summary.size,
        paidQar: Number(pay.amount_qar) || loaded.summary.reportQar,
        ladder: report.ladder,
        settings,
      }),
    });
    if (parsed.ok) await createLead(leadDeps(origin), parsed.lead);
    else console.error("[report] owner report not sent:", parsed.code);
  } catch (err) {
    console.error("[report] owner report failed:", err);
  }
}
