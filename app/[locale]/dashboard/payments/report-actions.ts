"use server";

import { revalidatePath } from "next/cache";

import { requireSuperAdmin } from "@/lib/auth/guards";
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
