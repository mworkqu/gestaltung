import { getTranslations } from "next-intl/server";

import { confirmEstimateAction } from "@/app/[locale]/dashboard/payments/report-actions";
import { ESTIMATE_KINDS, corrections, isEstimateKind, type EstimateKind, type EstimatePair } from "@/lib/evaluation/learn";
import { formatQar } from "@/lib/format/money";
import type { Locale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";

type Row = { id: string; kind: string; label: string; project_id: string | null; estimate_qar: number | string; confirmed_qar: number | string | null; created_at: string };

/**
 * The estimate engine on the payments page (0117): every price the site marked
 * "estimate", a box for the price the engineer really charged, and per kind how
 * close the estimates have been and the correction now applied to new ones
 * (lib/evaluation/learn.ts). Renders nothing before migration 0117 or while
 * there is no estimate yet.
 */
export async function EstimatesPanel({ locale }: { locale: Locale }) {
  let rows: Row[] = [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("price_estimates" as never)
      .select("id, kind, label, project_id, estimate_qar, confirmed_qar, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error || !data) return null;
    rows = data as unknown as Row[];
  } catch {
    return null;
  }
  if (rows.length === 0) return null;

  const t = await getTranslations({ locale, namespace: "AdminPayments" });
  const qar = (n: number | string) => formatQar(Number(n), locale);
  const pairs: EstimatePair[] = rows.flatMap((r) =>
    r.confirmed_qar !== null && isEstimateKind(r.kind) ? [{ kind: r.kind, estimate: Number(r.estimate_qar), confirmed: Number(r.confirmed_qar) }] : [],
  );
  const learned = corrections(pairs);
  const kinds = ESTIMATE_KINDS.filter((k) => rows.some((r) => r.kind === k));
  const kindName = (k: string) => (isEstimateKind(k) ? t(`estKind_${k as EstimateKind}`) : k);
  const open = rows.filter((r) => r.confirmed_qar === null);

  return (
    <section id="estimates" className="neu card-pad space-y-5" data-testid="estimates-panel">
      <div className="space-y-1">
        <h2 className="text-base font-bold text-heading">{t("estTitle")}</h2>
        <p className="text-sm text-mutedtext">{t("estIntro")}</p>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2">
        {kinds.map((k) => {
          const c = learned[k];
          return (
            <li key={k} className="tile space-y-1 p-4 text-sm" data-testid={`est-kind-${k}`}>
              <p className="font-semibold text-heading">{kindName(k)}</p>
              <p className="text-body">{c.accuracyPct === null ? t("estNoData") : t("estAccuracy", { pct: c.accuracyPct, count: c.samples })}</p>
              <p className="text-mutedtext">{c.applied ? t("estFactor", { factor: c.factor.toFixed(2) }) : t("estNoFactor")}</p>
            </li>
          );
        })}
      </ul>

      {open.length === 0 ? (
        <p className="text-sm text-mutedtext">{t("estNoneOpen")}</p>
      ) : (
        <ul className="divide-y divide-borderstrong/30">
          {open.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="min-w-0 text-heading">
                <span className="font-semibold">{kindName(r.kind)}</span>
                <span className="text-mutedtext"> · {r.label} · </span>
                <span className="tabular-nums" dir="ltr">
                  {qar(r.estimate_qar)}
                </span>
              </span>
              <form action={confirmEstimateAction} className="flex items-center gap-2">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="locale" value={locale} />
                <label className="sr-only" htmlFor={`est-${r.id}`}>
                  {t("estConfirmLabel")}
                </label>
                <input
                  id={`est-${r.id}`}
                  name="qar"
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  inputMode="decimal"
                  placeholder={t("estConfirmLabel")}
                  className="min-h-11 w-36 rounded-xl bg-panel px-3 text-sm text-heading shadow-neu-inset"
                  dir="ltr"
                />
                <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-cobalt px-4 text-sm font-semibold text-white hover:bg-cobalt-hover active:scale-[0.98]">
                  {t("estConfirm")}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
