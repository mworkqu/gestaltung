import { getTranslations } from "next-intl/server";

import { applyReportCreditAction } from "@/app/[locale]/dashboard/payments/report-actions";
import { EVALUATION_SETTINGS_KEY, readEvaluationSettings } from "@/lib/evaluation/settings";
import { formatQar } from "@/lib/format/money";
import type { Locale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";

type ReportPayment = { id: string; amount_qar: number | string; approved_at: string | null; created_at: string; credit_order_id: string | null };

const DAY_MS = 86_400_000;

/**
 * "Report price to take off: QAR 25" on an admin order page (0117).
 *
 * The customer paid for a project report inside the window before this order
 * and its price has not been used on another order. Applying it only RECORDS
 * the amount against this order and tells the owner what to take off when he
 * confirms the price — no order total and no checkout maths change (the same
 * rule as the meeting credit). The database re-checks every condition.
 *
 * Renders nothing when there is no such report, or before migration 0117.
 */
export async function ReportCredit({
  order,
  locale,
}: {
  order: { id: string; profile_id: string | null; total_qar: number | string; created_at: string };
  locale: Locale;
}) {
  if (!order.profile_id) return null;
  const supabase = await createClient();
  let rows: ReportPayment[] = [];
  let days = 30;
  try {
    const [{ data, error }, { data: setting }] = await Promise.all([
      supabase
        .from("payments")
        .select("id, amount_qar, approved_at, created_at, credit_order_id" as "*")
        .eq("user_id", order.profile_id)
        .eq("kind", "report" as never)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase.from("store_settings").select("value").eq("key", EVALUATION_SETTINGS_KEY).maybeSingle(),
    ]);
    if (error || !data) return null;
    rows = data as unknown as ReportPayment[];
    days = readEvaluationSettings((setting as { value: unknown } | null)?.value).order_credit_days;
  } catch {
    return null;
  }

  const made = new Date(order.created_at).getTime();
  const applied = rows.find((r) => r.credit_order_id === order.id);
  const available = rows.find((r) => {
    const paid = new Date(r.approved_at ?? r.created_at).getTime();
    return !r.credit_order_id && made >= paid && made <= paid + days * DAY_MS && Number(order.total_qar) >= Number(r.amount_qar);
  });
  const row = applied ?? available;
  if (!row) return null;

  const t = await getTranslations({ locale, namespace: "DashboardMeetings" });
  const amount = formatQar(Number(row.amount_qar), locale);

  return (
    <div className="border-t border-borderstrong/40 pt-4" data-testid="order-report-credit">
      {applied ? (
        <p className="text-sm font-semibold text-heading">{t("reportCreditApplied", { amount })}</p>
      ) : (
        <>
          <p className="mb-3 text-sm font-semibold text-heading">{t("reportCreditAvailable", { amount })}</p>
          <form action={applyReportCreditAction}>
            <input type="hidden" name="payment" value={row.id} />
            <input type="hidden" name="order" value={order.id} />
            <input type="hidden" name="locale" value={locale} />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-cobalt px-4 text-sm font-semibold text-white transition-colors hover:bg-cobalt-hover active:scale-[0.98]"
              data-testid="order-report-credit-apply"
            >
              {t("creditApply")}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
