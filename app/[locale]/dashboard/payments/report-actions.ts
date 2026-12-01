"use server";

import { revalidatePath } from "next/cache";

import { redirect } from "next/navigation";

import { requireSuperAdmin } from "@/lib/auth/guards";
import { revalidateStorefront } from "@/lib/cache/storefront";
import { EVALUATION_INTERNAL_KEY, EVALUATION_SETTINGS_KEY, checkEvaluationEdit } from "@/lib/evaluation/settings";
import { asLocale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/uuid";

// Owner controls for the paid project report (migration 0117). Both RPCs
// re-check super_admin and their own rules; these actions only pass the intent.
// Typed loosely: the two functions are not in database.types.ts until 0117 runs.

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message?: string } | null }>;

/** Records a paid report's price against one order. Changes no order total. */
export async function applyReportCreditAction(formData: FormData) {
  const locale = asLocale(formData.get("locale"));
  await requireSuperAdmin(locale);
  const payment = String(formData.get("payment") ?? "");
  const order = String(formData.get("order") ?? "");
  if (!UUID_RE.test(payment) || !UUID_RE.test(order)) return;

  const supabase = await createClient();
  const { error } = await (supabase.rpc as unknown as Rpc)("apply_report_credit", { p_payment: payment, p_order: order });
  if (error) console.error("[report] apply_report_credit failed:", error.message);
  revalidatePath(`/${locale}/dashboard/store/orders/${order}`);
}

/** Stores the engineer's confirmed price next to an estimate, for the estimate engine. */
export async function confirmEstimateAction(formData: FormData) {
  const locale = asLocale(formData.get("locale"));
  await requireSuperAdmin(locale);
  const id = String(formData.get("id") ?? "");
  const qar = Number(String(formData.get("qar") ?? "").replace(",", "."));
  if (!UUID_RE.test(id) || !Number.isFinite(qar) || qar <= 0) return;

  const supabase = await createClient();
  const { error } = await (supabase.rpc as unknown as Rpc)("confirm_price_estimate", { p_id: id, p_qar: qar });
  if (error) console.error("[report] confirm_price_estimate failed:", error.message);
  revalidatePath(`/${locale}/dashboard/payments`);
}

/**
 * Saves the report prices (store_settings.evaluation) and, when the hidden row
 * exists, the owner's expected totals (evaluation_internal). The expected
 * totals are only on the form after migration 0117 has run: before it, that
 * row would be readable by anyone.
 */
export async function saveReportPricesAction(formData: FormData) {
  const locale = asLocale(formData.get("locale"));
  await requireSuperAdmin(locale);
  const fields = Object.fromEntries([...formData.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));
  const withExpected = fields.with_expected === "1";
  const checked = checkEvaluationEdit(fields, withExpected);
  const back = (q: string) => redirect(`/${locale}/dashboard/payments?${q}#report-prices`);
  if (!checked.ok) return back(`prices=bad&fields=${encodeURIComponent(checked.bad.join(","))}`);

  const supabase = await createClient();
  const now = new Date().toISOString();
  const rows = [{ key: EVALUATION_SETTINGS_KEY, value: checked.prices, updated_at: now }];
  if (checked.expected) rows.push({ key: EVALUATION_INTERNAL_KEY, value: { expected_qar: checked.expected } as never, updated_at: now });
  const { error } = await supabase.from("store_settings").upsert(rows as never);
  if (error) {
    console.error("[report] saving the report prices failed:", error.message);
    return back("prices=failed");
  }
  revalidateStorefront();
  revalidatePath(`/${locale}/dashboard/payments`);
  return back("prices=saved");
}
