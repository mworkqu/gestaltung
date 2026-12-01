import { getTranslations } from "next-intl/server";

import { saveReportPricesAction } from "@/app/[locale]/dashboard/payments/report-actions";
import { EVALUATION_INTERNAL_KEY, EVALUATION_SETTINGS_KEY, MIN_REPORT_QAR, SIZE_IDS, readEvaluationSettings } from "@/lib/evaluation/settings";
import type { Locale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";

const input = "min-h-11 w-full rounded-xl bg-panel px-3 text-sm tabular-nums text-heading shadow-neu-inset";

/**
 * The owner's prices for the project report, on the payments page: the report
 * per project size, the circuit-only report, the engineer's hour and the days
 * an order may follow a report. The expected totals per size are shown only
 * once their hidden row exists (migration 0117) — before that they would be
 * readable by anyone, so they stay in code.
 */
export async function ReportPricesForm({ locale, status, badFields }: { locale: Locale; status: string | null; badFields: string[] }) {
  const supabase = await createClient();
  const { data } = await supabase.from("store_settings").select("key, value").in("key", [EVALUATION_SETTINGS_KEY, EVALUATION_INTERNAL_KEY]);
  const rows = new Map(((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  const hasInternal = rows.has(EVALUATION_INTERNAL_KEY);
  const s = readEvaluationSettings(rows.get(EVALUATION_SETTINGS_KEY), rows.get(EVALUATION_INTERNAL_KEY));
  const t = await getTranslations({ locale, namespace: "AdminPayments" });
  const tSize = await getTranslations({ locale, namespace: "IdeaSummary" });
  const cls = (name: string) => `${input} ${badFields.includes(name) ? "ring-2 ring-[#b91c1c]" : ""}`;

  const field = (name: string, label: string, value: number | string, min = 0) => (
    <label key={name} className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium text-heading">{label}</span>
      <input name={name} type="number" inputMode="numeric" step="1" min={min} dir="ltr" defaultValue={value} aria-invalid={badFields.includes(name)} className={cls(name)} />
    </label>
  );

  return (
    <section id="report-prices" className="neu card-pad space-y-5" data-testid="report-prices-form">
      <div className="space-y-1">
        <h2 className="text-base font-bold text-heading">{t("pricesTitle")}</h2>
        <p className="text-sm text-mutedtext">{t("pricesIntro", { min: MIN_REPORT_QAR })}</p>
      </div>
      <form action={saveReportPricesAction} className="space-y-5" noValidate>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="with_expected" value={hasInternal ? "1" : "0"} />

        <fieldset className="space-y-2">
          <legend className="kicker text-mutedtext">{t("pricesReport")}</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SIZE_IDS.map((id) => field(`report_${id}`, tSize(`size_${id}`), s.report_qar[id], MIN_REPORT_QAR))}
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {field("circuit_report", t("pricesCircuit"), s.circuit_report_qar, MIN_REPORT_QAR)}
          {field("engineer_hour", t("pricesEngineer"), s.engineer_hour_qar, 1)}
          {field("credit_days", t("pricesDays"), s.order_credit_days)}
          {field("cnc_start", t("pricesCnc"), s.cnc_start_qar, 1)}
          {field("laser_start", t("pricesLaser"), s.laser_start_qar, 1)}
        </div>

        {hasInternal ? (
          <fieldset className="space-y-2">
            <legend className="kicker text-mutedtext">{t("pricesExpected")}</legend>
            <p className="text-xs text-mutedtext">{t("pricesExpectedHint")}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SIZE_IDS.map((id) => (
                <div key={id} className="tile grid grid-cols-2 gap-3 p-3">
                  {field(`exp_${id}_min`, t("pricesFrom", { size: tSize(`size_${id}`) }), s.expected_qar[id].min)}
                  {field(`exp_${id}_max`, t("pricesTo"), s.expected_qar[id].max ?? "")}
                </div>
              ))}
            </div>
          </fieldset>
        ) : (
          <p className="text-xs text-mutedtext">{t("pricesExpectedLater")}</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-cobalt px-6 text-sm font-semibold text-white hover:bg-cobalt-hover active:scale-[0.98]">
            {t("pricesSave")}
          </button>
          {status === "saved" ? <p role="status" className="text-sm font-semibold text-heading">{t("pricesSaved")}</p> : null}
          {status === "bad" ? <p role="alert" className="text-sm font-semibold text-[#b91c1c]">{t("pricesBad", { min: MIN_REPORT_QAR })}</p> : null}
          {status === "failed" ? <p role="alert" className="text-sm font-semibold text-[#b91c1c]">{t("pricesFailed")}</p> : null}
        </div>
      </form>
    </section>
  );
}
